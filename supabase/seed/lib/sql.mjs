// Genera el script SQL de la carga a partir del plan. Una sola transacción: todo o nada. Se escribe directo en las
// tablas (no por RPC) porque las RPC autorizan con auth.uid() y la carga corre sin sesión de usuario; por eso este
// archivo replica lo que hacen neumatico_montar, stock_cubierta_agregar y neumatico_cambiar (docs/20, «Qué replica»).
import { MARCA_CARGA, MARCA_SYNC, MOTIVO_DESCARTE } from './carga-inicial.mjs';

const q = (v) => (v === null || v === undefined ? 'null' : `'${String(v).replace(/\0/g, '').replace(/'/g, "''")}'`);
const n = (v) => (v === null || v === undefined ? 'null' : String(Number(v)));
const b = (v) => (v ? 'true' : 'false');
const lotes = (arr, tam = 400) => Array.from({ length: Math.ceil(arr.length / tam) }, (_, i) => arr.slice(i * tam, (i + 1) * tam));

/** Consulta de solo lectura que devuelve (como un JSON) lo ya existente del cliente: para no duplicar y detectar choques. */
export function sqlPreflight({ clienteId, sucursalId, nombreCliente }) {
  return `select json_build_object(
  'cliente', (select c.nombre from public.clientes c where c.id = ${n(clienteId)}),
  'sucursal_ok', exists (select 1 from public.sucursales s where s.id = ${n(sucursalId)} and s.cliente_id = ${n(clienteId)}),
  'nombre_ok', exists (select 1 from public.clientes c where c.id = ${n(clienteId)} and c.nombre = ${q(nombreCliente)}),
  'vehiculos', coalesce((select json_agg(json_build_object('id', v.id, 'numero', v.numero, 'patente_norm', v.patente_norm, 'notas', v.notas))
                          from public.vehiculos v where v.cliente_id = ${n(clienteId)} and (to_jsonb(v) ->> 'deleted_at') is null), '[]'::json),
  'neumaticos', coalesce((select json_agg(json_build_object('idneumatico', x.idneumatico))
                           from public.neumaticos x where x.cliente_id = ${n(clienteId)} and x.idneumatico like ${q(`CI-${clienteId}-%`)}), '[]'::json),
  'baja_sin_vehiculo', (select pg_get_constraintdef(c.oid) like '%''baja''%' from pg_constraint c
                         where c.conname = 'neumaticos_stock_ck' and c.conrelid = 'public.neumaticos'::regclass)
)::text;`;
}

/**
 * Sincronización: lleva a lo que dice el listado a los neumáticos que YA existían (la carga solo inserta los que faltan).
 * El listado manda (es lo que muestra Emenube hoy). Solo mueve montados y almacenados; no revive bajas ni toca reparación.
 * Mismo efecto que neumatico_desmontar / neumatico_cambiar / neumatico_montar, sin sesión de usuario ni número de quema.
 * Orden: primero todo lo que sale de un vehículo (libera posiciones), después las bajas desde stock, al final los montajes.
 * Una posición ocupada por un neumático ajeno al listado aborta la transacción entera (nada queda a medias).
 */
function sqlSincronizar({ cli, suc, fechaCarga }) {
  return { antes: sqlSincronizarSalidas({ cli, suc, fechaCarga }), despues: sqlSincronizarMontajes({ cli, suc, fechaCarga }) };
}

function sqlSincronizarSalidas({ cli, suc, fechaCarga }) {
  const sync = q(`${MARCA_SYNC} ${fechaCarga}`);
  const dest = `case when m.est_nuevo = 'baja' then 'baja' else 'almacenado' end`;
  return `-- Sincronización: el listado manda sobre lo ya cargado.
create temp table _ci_mov on commit drop as
select x.id, x.idneumatico, x.vehiculo_id as veh_ant, x.posicion as pos_ant, x.estado as est_ant,
       t.estado as est_nuevo, v.id as veh_nuevo, t.posicion as pos_nueva, t.auxilio as aux_nuevo, t.fecha_baja, t.motivo_baja
  from _ci_neu t
  join public.neumaticos x on x.idneumatico = t.idneumatico and x.cliente_id = ${cli}
  left join public.vehiculos v on v.cliente_id = ${cli} and v.numero = t.veh_numero and v.notas like ${q(MARCA_CARGA)} || '%'
                              and (to_jsonb(v) ->> 'deleted_at') is null
 where x.estado in ('montado', 'almacenado')
   and (x.estado, x.vehiculo_id, x.posicion) is distinct from (t.estado, v.id, t.posicion)
   and (t.veh_numero is null or v.id is not null);

insert into public.eventos_neumatico (cliente_id, vehiculo_id, neumatico_id, idneumatico, tipo, posicion_origen, sucursal_destino_id, notas)
select ${cli}, m.veh_ant, m.id, m.idneumatico, case when m.est_nuevo = 'baja' then 'baja' else 'desmontaje' end, m.pos_ant,
       case when m.est_nuevo = 'almacenado' then ${suc} end,
       ${sync} || case m.est_nuevo when 'baja' then ': baja por descarte' when 'almacenado' then ': pasa a stock' else ': se mueve a otro lugar' end
  from _ci_mov m where m.est_ant = 'montado';

update public.neumaticos x
   set vehiculo_id = null, posicion = null, auxilio = false, estado = ${dest},
       sucursal_id = case when m.est_nuevo = 'baja' then null else ${suc} end,
       fecha_baja = case when m.est_nuevo = 'baja' then m.fecha_baja else x.fecha_baja end,
       motivo_baja = case when m.est_nuevo = 'baja' then m.motivo_baja else x.motivo_baja end
  from _ci_mov m where m.id = x.id and m.est_ant = 'montado';

insert into public.eventos_neumatico (cliente_id, neumatico_id, idneumatico, tipo, notas)
select ${cli}, m.id, m.idneumatico, 'baja', ${sync} || ': baja por descarte'
  from _ci_mov m where m.est_ant = 'almacenado' and m.est_nuevo = 'baja';

update public.neumaticos x
   set estado = 'baja', sucursal_id = null, fecha_baja = m.fecha_baja, motivo_baja = coalesce(m.motivo_baja, ${q(MOTIVO_DESCARTE)})
  from _ci_mov m where m.id = x.id and m.est_ant = 'almacenado' and m.est_nuevo = 'baja';`;
}

function sqlSincronizarMontajes({ cli, fechaCarga }) {
  const sync = q(`${MARCA_SYNC} ${fechaCarga}`);
  return `insert into public.eventos_neumatico (cliente_id, vehiculo_id, neumatico_id, idneumatico, tipo, posicion_destino, notas)
select ${cli}, m.veh_nuevo, m.id, m.idneumatico, 'montaje', m.pos_nueva, ${sync} || ': montaje'
  from _ci_mov m where m.est_nuevo = 'montado';

update public.neumaticos x
   set vehiculo_id = m.veh_nuevo, posicion = m.pos_nueva, auxilio = m.aux_nuevo, estado = 'montado', sucursal_id = null,
       condicion = case when x.condicion = 'nuevo' then 'usado' else x.condicion end
  from _ci_mov m where m.id = x.id and m.est_nuevo = 'montado';

select 'sincronizados' as paso,
       count(*) filter (where est_ant = 'montado') as retirados,
       count(*) filter (where est_nuevo = 'montado') as montados,
       count(*) filter (where est_nuevo = 'baja') as bajas
  from _ci_mov;`;
}

/**
 * Script de escritura (BEGIN..COMMIT). Idempotente: reejecutarlo no duplica vehículos, neumáticos ni eventos.
 * `sincronizar` agrega la reconciliación de lo ya cargado; `simular` termina en ROLLBACK (muestra el efecto sin escribir).
 */
export function sqlCarga(plan, { clienteId, sucursalId, nombreCliente, fechaCarga, sincronizar = false, simular = false }) {
  const cli = n(clienteId); const suc = n(sucursalId);
  const marca = q(MARCA_CARGA);
  const salida = [];
  const p = (s) => salida.push(s);

  p('-- Carga inicial del listado de un cliente. Generado por supabase/seed/importar-carga-inicial.mjs; no editar a mano.');
  p('\\set ON_ERROR_STOP on');
  p('begin;');
  p("set local lock_timeout = '10s';");
  p("set local statement_timeout = '10min';");
  // Salvaguarda: no escribir si los ids no son la empresa y la sucursal esperadas.
  p(`do $chk$ begin
  if not exists (select 1 from public.clientes c join public.sucursales s on s.cliente_id = c.id
                  where c.id = ${cli} and s.id = ${suc} and c.nombre = ${q(nombreCliente)}) then
    raise exception 'El cliente % o la sucursal % no coinciden con "%"', ${cli}, ${suc}, ${q(nombreCliente)};
  end if;
end $chk$;`);

  p('create temp table _ci_veh (numero text, patente text, nombre text, tipo_ruedas smallint, notas text) on commit drop;');
  for (const l of lotes(plan.vehiculos)) {
    p(`insert into _ci_veh values\n${l.map((v) => `  (${q(v.numero)}, ${q(v.patente)}, ${q(v.nombre)}, ${n(v.tipo_ruedas)}, ${q(v.notas)})`).join(',\n')};`);
  }
  p(`create temp table _ci_neu (idneumatico text, veh_numero text, posicion smallint, auxilio boolean, estado text, marca text,
  modelo text, codigo text, vida smallint, condicion text, km_previos integer, notas text, sucursal_id bigint,
  fecha_baja date, motivo_baja text, fecha_montaje date) on commit drop;`);
  for (const l of lotes(plan.neumaticos)) {
    p(`insert into _ci_neu values\n${l.map((x) => `  (${q(x.idneumatico)}, ${q(x.veh_numero)}, ${n(x.posicion)}, ${b(x.auxilio)}, ${q(x.estado)}, ${q(x.marca)}, ${q(x.modelo)}, ${q(x.codigo)}, ${n(x.vida)}, ${q(x.condicion)}, ${n(x.km_previos)}, ${q(x.notas)}, ${n(x.sucursal_id)}, ${q(x.fecha_baja ?? null)}, ${q(x.motivo_baja ?? null)}, ${q(x.fecha_montaje)})`).join(',\n')};`);
  }

  // Vehículos. `deleted_at` se lee con to_jsonb para no depender de que la migración de eliminar vehículo esté aplicada.
  p(`insert into public.vehiculos (cliente_id, nombre, patente, numero, tipo_ruedas, sucursal_id, notas)
select ${cli}, t.nombre, t.patente, t.numero, t.tipo_ruedas, ${suc}, t.notas
  from _ci_veh t
 where not exists (select 1 from public.vehiculos v
                    where v.cliente_id = ${cli} and (to_jsonb(v) ->> 'deleted_at') is null
                      and (v.numero = t.numero or (t.patente is not null and v.patente_norm = public.normalizar_patente(t.patente))));`);
  p(`do $chk$ begin
  if (select count(*) from _ci_veh t join public.vehiculos v on v.cliente_id = ${cli} and v.numero = t.numero
                   and v.notas like ${marca} || '%' and (to_jsonb(v) ->> 'deleted_at') is null) <> (select count(*) from _ci_veh) then
    raise exception 'Algún vehículo no quedó creado por esta carga (choque con un vehículo existente)';
  end if;
end $chk$;`);

  // Sincronización: los retiros van ANTES de insertar los neumáticos nuevos, que pueden ocupar posiciones que recién se liberan.
  const sinc = sincronizar ? sqlSincronizar({ cli, suc, fechaCarga }) : null;
  if (sincronizar) p(sinc.antes);

  // Neumáticos: la clave estable es idneumatico (único). Las columnas son las que escriben neumatico_montar (montado),
  // stock_cubierta_agregar (almacenado) y neumatico_cambiar (baja); el trigger de condición ya recibe «usado» al montar.
  p(`insert into public.neumaticos (vehiculo_id, cliente_id, posicion, marca, modelo, idneumatico, codigo, auxilio, vida,
                              estado, condicion, km_previos, sucursal_id, notas, fecha_baja, motivo_baja)
select v.id, ${cli}, t.posicion, t.marca, t.modelo, t.idneumatico, t.codigo, t.auxilio, t.vida,
       t.estado, t.condicion, t.km_previos, t.sucursal_id, t.notas, t.fecha_baja, t.motivo_baja
  from _ci_neu t
  left join public.vehiculos v on v.cliente_id = ${cli} and v.numero = t.veh_numero and v.notas like ${marca} || '%'
                              and (to_jsonb(v) ->> 'deleted_at') is null
 where t.veh_numero is null or v.id is not null
on conflict (idneumatico) do nothing;`);
  p(`do $chk$ begin
  if (select count(*) from _ci_neu t join public.neumaticos x on x.idneumatico = t.idneumatico and x.cliente_id = ${cli})
     <> (select count(*) from _ci_neu) then
    raise exception 'Algún neumático no quedó cargado (vehículo no encontrado o idneumatico ajeno)';
  end if;
end $chk$;`);

  // Eventos de historial: uno por cubierta y solo si aún no tiene el de la carga (idempotente). Sin odómetro: no se conoce.
  p(`insert into public.eventos_neumatico (cliente_id, vehiculo_id, neumatico_id, idneumatico, tipo, posicion_origen, posicion_destino,
                                    sucursal_destino_id, notas, created_at)
select ${cli}, x.vehiculo_id,  x.id, x.idneumatico,
       case t.estado when 'montado' then 'montaje' when 'almacenado' then 'alta_stock' else 'baja' end,
       null,
       case when t.estado = 'montado' then x.posicion end,
       case when t.estado = 'almacenado' then ${suc} end,
       ${marca} || case t.estado when 'montado' then ': montaje registrado'
                                 when 'almacenado' then ': alta en stock' else ': baja por descarte' end,
       case when t.estado = 'montado' and t.fecha_montaje is not null then (t.fecha_montaje::timestamp + interval '12 hours') at time zone 'UTC' else now() end
  from _ci_neu t
  join public.neumaticos x on x.idneumatico = t.idneumatico and x.cliente_id = ${cli}
 where not exists (select 1 from public.eventos_neumatico e where e.neumatico_id = x.id and e.notas like ${marca} || '%');`);

  if (sincronizar) p(sinc.despues);
  p(`select 'cargados' as paso,
       (select count(*) from _ci_veh) as vehiculos,
       (select count(*) from _ci_neu where estado = 'montado') as montados,
       (select count(*) from _ci_neu where estado = 'almacenado') as stock,
       (select count(*) from _ci_neu where estado = 'baja') as bajas;`);
  p(`-- fecha de la carga: ${fechaCarga}`);
  p(simular ? 'rollback;' : 'commit;');
  return `${salida.join('\n')}\n`;
}
