-- =============================================================================
-- NEUMET · Asistente de reportes: consultas, informes y memoria por empresa (issue #169, docs/24)
-- =============================================================================
-- Requiere 20261126100000_compra_lote_vida.sql y 20261126090000_asistente_uso.sql (y sus antecesoras).
-- Sin begin/commit: la herramienta que aplica la migración ya la envuelve. Idempotente. No modifica datos existentes.
--
-- Qué agrega:
--   1. Cuota diaria de 60 preguntas por usuario (antes 30).
--   2. asistente_consultar: consulta estructurada sobre un catálogo cerrado (tema, campos, filtros, grupos,
--      métricas, orden y página), con totales exactos aunque la salida se recorte. Sin SQL libre: toda expresión
--      sale de asistente_catalogo y todo valor viaja citado.
--   3. cobertura_flota, plan_de_trabajo, proyeccion_retiros, rendimiento_descartadas y calidad_de_datos.
--   4. Reportes de período (RN-22 a RN-24, RN-27): precio de referencia de la cubierta nueva y reporte_periodo.
--   5. Memoria por empresa del asistente, con historial y restauración.
--
-- Seguridad: las funciones de lectura son SECURITY INVOKER (aplican la RLS y los privilegios por columna de quien
-- consulta). Son SECURITY DEFINER solo las que leen costos agregados (reporte_periodo) y las que escriben (precio de
-- referencia y memoria); todas autorizan dentro y usan search_path vacío.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Cuota: 60 preguntas por usuario y día
-- -----------------------------------------------------------------------------
create or replace function public.asistente_reservar(p_cliente_id bigint default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid           uuid := auth.uid();
  v_rol_perfil    text;
  v_perfil_cli    bigint;
  v_perfil_suc    bigint;
  v_cliente_id    bigint;
  v_cliente_nom   text;
  v_moneda        text;
  v_deleted       timestamptz;
  v_rol           text;
  v_suc_id        bigint;
  v_suc_nom       text;
  v_dia           date := (now() at time zone 'America/Montevideo')::date;
  v_usadas        integer;
  v_id            bigint;
  c_limite constant integer := 60;
begin
  if v_uid is null then
    raise exception 'sin sesión' using errcode = '42501';
  end if;

  select p.rol, p.cliente_id, p.sucursal_id
    into v_rol_perfil, v_perfil_cli, v_perfil_suc
    from public.perfiles p where p.user_id = v_uid;
  if not found or v_rol_perfil = 'api' then
    raise exception 'permiso denegado' using errcode = '42501';
  end if;

  if v_rol_perfil = 'admin' then
    if p_cliente_id is null then
      raise exception 'cliente_requerido' using errcode = '22023';
    end if;
    select c.id, c.nombre, c.moneda_default, c.deleted_at
      into v_cliente_id, v_cliente_nom, v_moneda, v_deleted
      from public.clientes c where c.id = p_cliente_id;
    if not found or v_deleted is not null then
      raise exception 'cliente_requerido' using errcode = '22023';
    end if;
    v_rol := 'admin';
  else
    -- rol 'cliente': el cliente y la sucursal salen del perfil, nunca de p_cliente_id
    select c.id, c.nombre, c.moneda_default, c.deleted_at
      into v_cliente_id, v_cliente_nom, v_moneda, v_deleted
      from public.clientes c where c.id = v_perfil_cli;
    if not found or v_deleted is not null then
      raise exception 'permiso denegado' using errcode = '42501';
    end if;
    if v_perfil_suc is null then
      v_rol := 'global';
    else
      select s.id, s.nombre into v_suc_id, v_suc_nom
        from public.sucursales s
        where s.id = v_perfil_suc and s.cliente_id = v_cliente_id;
      if not found then
        raise exception 'permiso denegado' using errcode = '42501';
      end if;
      v_rol := 'sucursal';
    end if;
  end if;

  -- Serializa las preguntas de un mismo usuario hasta el fin de la transacción (usuarios distintos no se bloquean).
  perform pg_advisory_xact_lock(hashtextextended('asistente_uso:' || v_uid::text, 0));

  select count(*) into v_usadas
    from public.asistente_uso u
    where u.user_id = v_uid and u.dia = v_dia and u.resultado <> 'cuota';

  if v_usadas >= c_limite then
    insert into public.asistente_uso (user_id, cliente_id, dia, resultado)
      values (v_uid, v_cliente_id, v_dia, 'cuota')
      on conflict (user_id, dia) where resultado = 'cuota' do nothing;
    return jsonb_build_object('permitido', false, 'usadas', v_usadas, 'limite', c_limite);
  end if;

  insert into public.asistente_uso (user_id, cliente_id, dia, resultado)
    values (v_uid, v_cliente_id, v_dia, 'en_curso')
    returning id into v_id;

  return jsonb_build_object(
    'permitido', true,
    'id', v_id,
    'usadas', v_usadas + 1,
    'limite', c_limite,
    'rol', v_rol,
    'cliente_id', v_cliente_id,
    'cliente_nombre', v_cliente_nom,
    'sucursal_id', v_suc_id,
    'sucursal_nombre', v_suc_nom,
    'costos_visibles', public.precios_visibles(),
    'moneda_default', v_moneda
  );
end
$$;
revoke all on function public.asistente_reservar(bigint) from public, anon;
grant execute on function public.asistente_reservar(bigint) to authenticated;

-- -----------------------------------------------------------------------------
-- 2. Catálogo de consultas
-- -----------------------------------------------------------------------------
-- Cada tema declara su origen (alias x, filtrado siempre por x.cliente_id), sus campos con tipo y sus métricas.
-- {c} se reemplaza por el cliente. costos = true exige precios_visibles(). obligatorios = campos que siempre agrupan
-- (la moneda nunca se suma entre monedas distintas, RN-28).
create or replace function public.asistente_catalogo()
returns jsonb
language sql
immutable
set search_path = ''
as $catalogo$
select $json${
 "posiciones": {
  "descripcion": "Cubiertas montadas (y posiciones medidas sin cubierta registrada) con su estado actual. Una fila por posición.",
  "desde": "(select e.*, v.sucursal_id, s.nombre as sucursal_nombre, v.numero as vehiculo_numero from public.v_estado_neumaticos e join public.vehiculos v on v.id = e.vehiculo_id left join public.sucursales s on s.id = v.sucursal_id where e.cliente_id = {c}) x",
  "campos": {
   "vehiculo_id": ["x.vehiculo_id", "entero"], "vehiculo": ["x.vehiculo_nombre", "texto"], "patente": ["x.patente", "texto"],
   "numero_interno": ["x.vehiculo_numero", "texto"], "sucursal_id": ["x.sucursal_id", "entero"], "sucursal": ["x.sucursal_nombre", "texto"],
   "distribucion": ["x.distribucion", "texto"], "servicio": ["x.servicio", "texto"], "posicion": ["x.posicion", "entero"],
   "rol_eje": ["x.rol_eje", "texto"], "con_cubierta": ["(x.neumatico_id is not null)", "booleano"], "cubierta": ["x.idneumatico", "texto"],
   "marca": ["x.marca", "texto"], "modelo": ["x.modelo", "texto"], "vida": ["x.vida", "entero"], "estado": ["x.estado", "texto"],
   "huella_minima_mm": ["x.minimo", "numero"], "promedio_mm": ["x.promedio", "numero"], "ultima_medicion": ["x.ultima_medicion_at", "fecha"],
   "dias_sin_medir": ["x.dias_desde_medicion", "entero"], "sin_medir": ["x.sin_medir", "booleano"],
   "nunca_medida": ["(x.neumatico_id is not null and x.ultima_medicion_at is null)", "booleano"],
   "tasa_mm_semana": ["x.tasa_mm_semana", "numero"], "semanas_hasta_retiro": ["x.semanas_hasta_retiro", "numero"],
   "estado_direccion": ["x.estado_direccion", "texto"], "desgaste_irregular": ["x.desgaste_irregular", "booleano"],
   "desgaste_lateral": ["x.desgaste_lateral", "booleano"]
  },
  "metricas": {
   "filas": "count(*)", "vehiculos": "count(distinct x.vehiculo_id)", "cubiertas": "count(x.neumatico_id)",
   "sin_medir": "count(*) filter (where x.sin_medir)",
   "huella_minima_menor": "min(x.minimo)", "huella_minima_promedio": "round(avg(x.minimo), 2)",
   "tasa_promedio_mm_semana": "round(avg(x.tasa_mm_semana), 3)", "con_tasa": "count(x.tasa_mm_semana)"
  },
  "orden": ["vehiculo", "posicion"]
 },
 "vehiculos": {
  "descripcion": "Vehículos del cliente. Una fila por vehículo.",
  "desde": "(select v.*, s.nombre as sucursal_nombre, public.distribucion_ruedas(v.distribucion) as ruedas, (select count(*) from public.neumaticos n where n.vehiculo_id = v.id and n.estado = 'montado') as montadas from public.vehiculos v left join public.sucursales s on s.id = v.sucursal_id where v.cliente_id = {c} and v.deleted_at is null) x",
  "campos": {
   "vehiculo_id": ["x.id", "entero"], "vehiculo": ["x.nombre", "texto"], "patente": ["x.patente", "texto"],
   "numero_interno": ["x.numero", "texto"], "sucursal_id": ["x.sucursal_id", "entero"], "sucursal": ["x.sucursal_nombre", "texto"],
   "distribucion": ["x.distribucion", "texto"], "servicio": ["x.servicio", "texto"], "tipo_ruedas": ["x.tipo_ruedas", "entero"],
   "ruedas_esperadas": ["x.ruedas", "entero"], "cubiertas_montadas": ["x.montadas", "entero"], "activo": ["x.activo", "booleano"],
   "odometro_km": ["x.odometro_km", "entero"], "odometro_actualizado": ["x.odometro_actualizado_at", "fecha"],
   "alta": ["x.created_at", "fecha"]
  },
  "metricas": {"filas": "count(*)", "vehiculos": "count(*)", "cubiertas_montadas": "sum(x.montadas)", "odometro_promedio_km": "round(avg(x.odometro_km))"},
  "orden": ["vehiculo"]
 },
 "mediciones": {
  "descripcion": "Mediciones no invalidadas. Una fila por medición.",
  "desde": "(select m.*, v.nombre as vehiculo_nombre, v.patente, v.sucursal_id, s.nombre as sucursal_nombre, least(m.mm1, m.mm2, m.mm3) as minimo from public.mediciones m left join public.vehiculos v on v.id = m.vehiculo_id left join public.sucursales s on s.id = v.sucursal_id where m.cliente_id = {c} and m.calidad <> 'invalidada') x",
  "campos": {
   "fecha": ["x.created_at", "fecha"], "mes": ["to_char(x.created_at at time zone 'America/Montevideo', 'YYYY-MM')", "texto"],
   "vehiculo_id": ["x.vehiculo_id", "entero"], "vehiculo": ["x.vehiculo_nombre", "texto"], "patente": ["x.patente", "texto"],
   "sucursal_id": ["x.sucursal_id", "entero"], "sucursal": ["x.sucursal_nombre", "texto"], "posicion": ["x.posicion", "entero"],
   "cubierta": ["x.idneumatico", "texto"], "mm1": ["x.mm1", "numero"], "mm2": ["x.mm2", "numero"], "mm3": ["x.mm3", "numero"],
   "huella_minima_mm": ["x.minimo", "numero"], "promedio_mm": ["x.promedio", "numero"], "odometro_km": ["x.odometro_km", "entero"],
   "calidad": ["x.calidad", "texto"], "dispositivo": ["x.device_id", "texto"]
  },
  "metricas": {
   "filas": "count(*)", "vehiculos": "count(distinct x.vehiculo_id)",
   "huella_minima_menor": "min(x.minimo)", "huella_minima_promedio": "round(avg(x.minimo), 2)",
   "primera": "min(x.created_at)", "ultima": "max(x.created_at)"
  },
  "orden": ["fecha:desc"]
 },
 "alertas": {
  "descripcion": "Alertas no resueltas. Una fila por alerta.",
  "desde": "(select a.*, v.sucursal_id, s.nombre as sucursal_nombre from public.v_alertas a join public.vehiculos v on v.id = a.vehiculo_id left join public.sucursales s on s.id = v.sucursal_id where a.cliente_id = {c}) x",
  "campos": {
   "vehiculo_id": ["x.vehiculo_id", "entero"], "vehiculo": ["x.vehiculo_nombre", "texto"], "patente": ["x.patente", "texto"],
   "sucursal_id": ["x.sucursal_id", "entero"], "sucursal": ["x.sucursal_nombre", "texto"], "posicion": ["x.posicion", "entero"],
   "cubierta": ["x.idneumatico", "texto"], "tipo": ["x.tipo", "texto"], "severidad": ["x.severidad", "entero"], "color": ["x.color", "texto"],
   "mensaje": ["x.mensaje", "texto"], "estado": ["x.estado", "texto"], "abierta": ["x.abierta_at", "fecha"],
   "ultima_medicion": ["x.ultima_medicion_at", "fecha"]
  },
  "metricas": {"filas": "count(*)", "vehiculos": "count(distinct x.vehiculo_id)", "rojas": "count(*) filter (where x.color = 'rojo')", "mas_antigua": "min(x.abierta_at)"},
  "orden": ["severidad:desc", "vehiculo"]
 },
 "cubiertas": {
  "descripcion": "Todas las cubiertas: montadas, en stock, en reparación y dadas de baja, con sus km. Una fila por cubierta.",
  "desde": "(select n.id, n.numero_quema, n.idneumatico, n.marca, n.modelo, n.medida, n.dot, n.vida, n.estado, n.condicion, n.posicion, n.vehiculo_id, n.km_previos, n.fecha_compra, n.fecha_baja, n.motivo_baja, n.profundidad_inicial_mm, n.proveedor, n.created_at, v.nombre as vehiculo_nombre, v.patente, coalesce(v.sucursal_id, n.sucursal_id) as suc, s.nombre as sucursal_nombre, k.km_totales, k.km_confiable from public.neumaticos n left join public.vehiculos v on v.id = n.vehiculo_id left join public.sucursales s on s.id = coalesce(v.sucursal_id, n.sucursal_id) left join public.v_km_cubierta k on k.neumatico_id = n.id where n.cliente_id = {c}) x",
  "campos": {
   "quema": ["x.numero_quema", "texto"], "cubierta": ["x.idneumatico", "texto"], "marca": ["x.marca", "texto"], "modelo": ["x.modelo", "texto"],
   "medida": ["x.medida", "texto"], "dot": ["x.dot", "texto"], "vida": ["x.vida", "entero"], "estado": ["x.estado", "texto"],
   "condicion": ["x.condicion", "texto"], "vehiculo_id": ["x.vehiculo_id", "entero"], "vehiculo": ["x.vehiculo_nombre", "texto"],
   "patente": ["x.patente", "texto"], "posicion": ["x.posicion", "entero"], "sucursal_id": ["x.suc", "entero"],
   "sucursal": ["x.sucursal_nombre", "texto"], "km_totales": ["x.km_totales", "entero"], "km_confiable": ["x.km_confiable", "booleano"],
   "fecha_compra": ["x.fecha_compra", "fecha"], "fecha_baja": ["x.fecha_baja", "fecha"], "motivo_baja": ["x.motivo_baja", "texto"],
   "profundidad_inicial_mm": ["x.profundidad_inicial_mm", "numero"], "proveedor": ["x.proveedor", "texto"], "alta": ["x.created_at", "fecha"]
  },
  "metricas": {
   "filas": "count(*)", "cubiertas": "count(*)", "con_km": "count(*) filter (where x.km_confiable and x.km_totales > 0)",
   "km_promedio": "round(avg(x.km_totales) filter (where x.km_confiable and x.km_totales > 0))",
   "km_maximo": "max(x.km_totales) filter (where x.km_confiable)", "vida_promedio": "round(avg(x.vida), 2)"
  },
  "orden": ["quema"]
 },
 "movimientos": {
  "descripcion": "Eventos de las cubiertas: montaje, desmontaje, rotación, reparación, recauchutado, baja, inspección y alineación.",
  "desde": "(select e.id, e.created_at, e.tipo, e.vehiculo_id, e.neumatico_id, e.idneumatico, e.posicion_origen, e.posicion_destino, e.odometro_km, e.motivo_codigo, e.motivo_texto, n.numero_quema, n.marca, n.modelo, v.nombre as vehiculo_nombre, v.patente, v.sucursal_id, s.nombre as sucursal_nombre, (select mm.etiqueta from public.motivos_movimiento mm where mm.codigo = e.motivo_codigo and (mm.cliente_id is null or mm.cliente_id = e.cliente_id) order by mm.cliente_id nulls last limit 1) as motivo from public.eventos_neumatico e left join public.neumaticos n on n.id = e.neumatico_id left join public.vehiculos v on v.id = e.vehiculo_id left join public.sucursales s on s.id = v.sucursal_id where e.cliente_id = {c}) x",
  "campos": {
   "fecha": ["x.created_at", "fecha"], "mes": ["to_char(x.created_at at time zone 'America/Montevideo', 'YYYY-MM')", "texto"],
   "tipo": ["x.tipo", "texto"], "vehiculo_id": ["x.vehiculo_id", "entero"], "vehiculo": ["x.vehiculo_nombre", "texto"],
   "patente": ["x.patente", "texto"], "sucursal_id": ["x.sucursal_id", "entero"], "sucursal": ["x.sucursal_nombre", "texto"],
   "quema": ["x.numero_quema", "texto"], "cubierta": ["x.idneumatico", "texto"], "marca": ["x.marca", "texto"], "modelo": ["x.modelo", "texto"],
   "posicion_origen": ["x.posicion_origen", "entero"], "posicion_destino": ["x.posicion_destino", "entero"],
   "odometro_km": ["x.odometro_km", "entero"], "motivo": ["coalesce(x.motivo, x.motivo_codigo)", "texto"], "motivo_texto": ["x.motivo_texto", "texto"]
  },
  "metricas": {"filas": "count(*)", "vehiculos": "count(distinct x.vehiculo_id)", "cubiertas": "count(distinct x.neumatico_id)", "primero": "min(x.created_at)", "ultimo": "max(x.created_at)"},
  "orden": ["fecha:desc"]
 },
 "recauchutados": {
  "descripcion": "Envíos a recauchutado y su estado (enviado, apto, recibido o rechazado). Solo perfiles sin sucursal.",
  "desde": "(select r.* from public.recauchutados r where r.cliente_id = {c}) x",
  "campos": {
   "quema": ["x.numero_quema", "texto"], "cubierta": ["x.idneumatico", "texto"], "marca": ["x.marca", "texto"], "modelo": ["x.modelo", "texto"],
   "proveedor": ["x.proveedor", "texto"], "estado": ["x.estado", "texto"], "vida_origen": ["x.vida_origen", "entero"],
   "vida_nueva": ["x.vida_nueva", "entero"], "fecha_envio": ["x.fecha_envio", "fecha"], "fecha_dictamen": ["x.fecha_dictamen", "fecha"],
   "fecha_cierre": ["x.fecha_cierre", "fecha"], "motivo": ["x.motivo", "texto"]
  },
  "metricas": {"filas": "count(*)", "cubiertas": "count(distinct x.neumatico_id)", "dias_promedio_en_proceso": "round(avg(x.fecha_cierre - x.fecha_envio))"},
  "orden": ["fecha_envio:desc"]
 },
 "dispositivos": {
  "descripcion": "Medidores del cliente y su actividad: activo, sin_actividad, caido o nunca.",
  "desde": "(select d.* from public.v_salud_dispositivos d where d.cliente_id = {c}) x",
  "campos": {
   "nombre": ["x.nombre", "texto"], "mac": ["x.mac_address", "texto"], "habilitado": ["x.activo", "booleano"], "estado": ["x.estado", "texto"],
   "ultima_actividad": ["x.ultima_actividad_at", "fecha"], "dias_sin_actividad": ["x.dias_sin_actividad", "entero"], "mediciones": ["x.total_mediciones", "entero"]
  },
  "metricas": {"filas": "count(*)", "mediciones": "sum(x.total_mediciones)"},
  "orden": ["nombre"]
 },
 "costos": {
  "descripcion": "Costo total y CPK por cubierta. Siempre separado por moneda. Solo para quien ve costos.",
  "costos": true,
  "obligatorios": ["moneda"],
  "desde": "(select c.*, s.nombre as sucursal_nombre from public.v_costo_cubierta c left join public.sucursales s on s.id = c.sucursal_id where c.cliente_id = {c} and c.tiene_costo and c.costo_total is not null) x",
  "campos": {
   "quema": ["x.numero_quema", "texto"], "cubierta": ["x.idneumatico", "texto"], "marca": ["x.marca", "texto"], "modelo": ["x.modelo", "texto"],
   "vida": ["x.vida", "entero"], "condicion": ["x.condicion", "texto"], "estado": ["x.estado", "texto"], "vehiculo_id": ["x.vehiculo_id", "entero"],
   "sucursal_id": ["x.sucursal_id", "entero"], "sucursal": ["x.sucursal_nombre", "texto"], "fecha_alta": ["x.fecha_alta", "fecha"],
   "moneda": ["x.moneda", "texto"], "costo_total": ["x.costo_total", "numero"], "km_recorridos": ["x.km_recorridos", "entero"],
   "km_confiable": ["x.km_confiable", "booleano"], "cpk": ["x.cpk", "numero"]
  },
  "metricas": {
   "filas": "count(*)", "cubiertas": "count(*)", "costo": "sum(x.costo_total)",
   "cubiertas_con_cpk": "count(x.cpk)",
   "km_con_cpk": "sum(x.km_recorridos) filter (where x.cpk is not null)",
   "cpk_ponderado": "round(sum(x.costo_total) filter (where x.cpk is not null) / nullif(sum(x.km_recorridos) filter (where x.cpk is not null), 0), 6)"
  },
  "orden": ["moneda", "quema"]
 }
}$json$::jsonb
$catalogo$;
revoke all on function public.asistente_catalogo() from public, anon;
grant execute on function public.asistente_catalogo() to authenticated;

-- -----------------------------------------------------------------------------
-- 3. asistente_consultar
-- -----------------------------------------------------------------------------
-- p_consulta: {tema, campos?, filtros?: [{campo, op, valor?}], agrupar?: [campo], metricas?: [nombre],
--              orden?: [{campo, dir?}], limite?, pagina?}
-- Devuelve {tema, total_filas, total_vehiculos, total_grupos, pagina, limite, hay_mas, filas}. total_filas y
-- total_vehiculos cuentan todo lo que cumple los filtros, no solo la página.
-- Los errores 22023 llevan un mensaje accionable (campos y valores permitidos) que la Edge Function pasa al modelo.
create or replace function public.asistente_consultar(p_cliente_id bigint, p_consulta jsonb)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_cat       jsonb := public.asistente_catalogo();
  v_tema      text := p_consulta ->> 'tema';
  v_t         jsonb;
  v_campos    jsonb;
  v_metricas  jsonb;
  v_desde     text;
  v_where     text[] := '{}';
  v_sel       text[] := '{}';
  v_grupo     text[] := '{}';
  v_orden     text[] := '{}';
  v_salida    text[] := '{}';
  v_agrupar   text[];
  v_pide      text[];
  v_metr      text[];
  v_f         jsonb;
  v_c         text;
  v_op        text;
  v_expr      text;
  v_tipo      text;
  v_cast      text;
  v_val       jsonb;
  v_lista     text[];
  v_limite    integer;
  v_pagina    integer;
  v_agregada  boolean;
  v_total     bigint;
  v_vehiculos bigint;
  v_grupos    bigint;
  v_filas     jsonb;
  v_sql       text;
  v_base      text;
  v_k         text;
  i           integer;
begin
  if p_cliente_id is null or jsonb_typeof(p_consulta) is distinct from 'object' then
    raise exception 'consulta inválida' using errcode = '22023';
  end if;
  for v_k in select jsonb_object_keys(p_consulta) loop
    if v_k not in ('tema', 'campos', 'filtros', 'agrupar', 'metricas', 'orden', 'limite', 'pagina') then
      raise exception 'clave no permitida: %', left(v_k, 40) using errcode = '22023';
    end if;
  end loop;
  v_t := v_cat -> coalesce(v_tema, '');
  if v_t is null then
    raise exception 'tema no permitido; temas: %', (select string_agg(k, ', ' order by k) from jsonb_object_keys(v_cat) k)
      using errcode = '22023';
  end if;
  if coalesce((v_t ->> 'costos')::boolean, false) and not public.precios_visibles() then
    raise exception 'permiso denegado' using errcode = '42501';
  end if;
  v_campos := v_t -> 'campos';
  v_metricas := v_t -> 'metricas';
  v_desde := replace(v_t ->> 'desde', '{c}', p_cliente_id::text);

  foreach v_k in array array['campos', 'filtros', 'agrupar', 'metricas', 'orden'] loop
    if p_consulta ? v_k and jsonb_typeof(p_consulta -> v_k) <> 'array' then
      raise exception '% debe ser una lista', v_k using errcode = '22023';
    end if;
  end loop;
  if jsonb_array_length(coalesce(p_consulta -> 'filtros', '[]')) > 12
     or jsonb_array_length(coalesce(p_consulta -> 'campos', '[]')) > 14
     or jsonb_array_length(coalesce(p_consulta -> 'agrupar', '[]')) > 3
     or jsonb_array_length(coalesce(p_consulta -> 'metricas', '[]')) > 8
     or jsonb_array_length(coalesce(p_consulta -> 'orden', '[]')) > 3 then
    raise exception 'consulta demasiado grande: hasta 12 filtros, 14 campos, 3 grupos, 8 métricas y 3 criterios de orden'
      using errcode = '22023';
  end if;

  begin
    v_limite := coalesce((p_consulta ->> 'limite')::integer, 100);
    v_pagina := coalesce((p_consulta ->> 'pagina')::integer, 1);
  exception when others then
    raise exception 'limite y pagina deben ser enteros' using errcode = '22023';
  end;
  if v_limite < 1 or v_limite > 400 or v_pagina < 1 or v_pagina > 1000 then
    raise exception 'limite de 1 a 400 y pagina de 1 a 1000' using errcode = '22023';
  end if;

  -- Filtros: la expresión sale del catálogo; el valor viaja citado con %L y convertido al tipo del campo.
  for v_f in select * from jsonb_array_elements(coalesce(p_consulta -> 'filtros', '[]')) loop
    v_c := v_f ->> 'campo';
    v_op := coalesce(v_f ->> 'op', 'igual');
    v_val := v_f -> 'valor';
    if not (v_campos ? coalesce(v_c, '')) then
      raise exception 'campo no permitido: %; campos de %: %', left(coalesce(v_c, ''), 40), v_tema,
        (select string_agg(k, ', ' order by k) from jsonb_object_keys(v_campos) k) using errcode = '22023';
    end if;
    v_expr := v_campos -> v_c ->> 0;
    v_tipo := v_campos -> v_c ->> 1;
    -- Las fechas se comparan por día de Montevideo.
    if v_tipo = 'fecha' then
      v_expr := format('((%s)::timestamptz at time zone ''America/Montevideo'')::date', v_expr);
    end if;
    v_cast := case v_tipo when 'entero' then 'bigint' when 'numero' then 'numeric' when 'booleano' then 'boolean'
                          when 'fecha' then 'date' else 'text' end;
    if v_op in ('vacio', 'no_vacio') then
      v_where := v_where || format('(%s) is %s null', v_expr, case v_op when 'vacio' then '' else 'not' end);
      continue;
    end if;
    if v_val is null or v_val = 'null'::jsonb then
      raise exception 'falta el valor del filtro %', v_c using errcode = '22023';
    end if;
    if v_op = 'en' then
      if jsonb_typeof(v_val) <> 'array' or jsonb_array_length(v_val) not between 1 and 50 then
        raise exception 'el operador en exige una lista de 1 a 50 valores' using errcode = '22023';
      end if;
      select array_agg(e) into v_lista from jsonb_array_elements_text(v_val) e;
    elsif jsonb_typeof(v_val) not in ('string', 'number', 'boolean') or length(v_val #>> '{}') > 120 then
      raise exception 'valor inválido en el filtro %', v_c using errcode = '22023';
    end if;
    -- Conversión anticipada: un valor de tipo equivocado da un error claro en vez de uno de la consulta.
    begin
      if v_op = 'en' then
        execute format('select %L::text[]::%s[]', v_lista, v_cast);
      elsif v_op <> 'contiene' then
        execute format('select %L::%s', v_val #>> '{}', v_cast);
      end if;
    exception when others then
      raise exception 'el campo % es de tipo %', v_c, v_tipo using errcode = '22023';
    end;
    if v_op = 'contiene' then
      if v_tipo <> 'texto' then
        raise exception 'contiene solo vale para campos de texto' using errcode = '22023';
      end if;
      v_where := v_where || format('strpos(lower((%s)::text), lower(%L)) > 0', v_expr, v_val #>> '{}');
    elsif v_op = 'en' then
      if v_tipo = 'texto' then
        v_where := v_where || format('lower((%s)::text) = any (select lower(e) from unnest(%L::text[]) e)', v_expr, v_lista);
      else
        v_where := v_where || format('(%s)::%s = any (%L::text[]::%s[])', v_expr, v_cast, v_lista, v_cast);
      end if;
    elsif v_op in ('igual', 'distinto') then
      if v_tipo = 'texto' then
        v_where := v_where || format('lower((%s)::text) %s lower(%L)', v_expr,
          case v_op when 'igual' then '=' else 'is distinct from' end, v_val #>> '{}');
      else
        v_where := v_where || format('(%s)::%s %s %L::%s', v_expr, v_cast,
          case v_op when 'igual' then '=' else 'is distinct from' end, v_val #>> '{}', v_cast);
      end if;
    elsif v_op in ('mayor', 'menor', 'mayor_igual', 'menor_igual') and v_tipo in ('entero', 'numero', 'fecha') then
      v_where := v_where || format('(%s)::%s %s %L::%s', v_expr, v_cast,
        case v_op when 'mayor' then '>' when 'menor' then '<' when 'mayor_igual' then '>=' else '<=' end,
        v_val #>> '{}', v_cast);
    else
      raise exception 'operador no permitido para %: igual, distinto, mayor, menor, mayor_igual, menor_igual, contiene, en, vacio, no_vacio', v_c
        using errcode = '22023';
    end if;
  end loop;

  v_base := format('from %s %s', v_desde,
    case when cardinality(v_where) > 0 then 'where ' || array_to_string(v_where, ' and ') else '' end);

  select coalesce(array_agg(e), '{}') into v_agrupar from jsonb_array_elements_text(coalesce(p_consulta -> 'agrupar', '[]')) e;
  select coalesce(array_agg(e), '{}') into v_metr from jsonb_array_elements_text(coalesce(p_consulta -> 'metricas', '[]')) e;
  select coalesce(array_agg(e), '{}') into v_pide from jsonb_array_elements_text(coalesce(p_consulta -> 'campos', '[]')) e;
  v_agregada := cardinality(v_agrupar) > 0 or cardinality(v_metr) > 0;

  foreach v_c in array v_agrupar || v_pide loop
    if not (v_campos ? coalesce(v_c, '')) then
      raise exception 'campo no permitido: %; campos de %: %', left(coalesce(v_c, ''), 40), v_tema,
        (select string_agg(k, ', ' order by k) from jsonb_object_keys(v_campos) k) using errcode = '22023';
    end if;
  end loop;
  foreach v_c in array v_metr loop
    if not (v_metricas ? coalesce(v_c, '')) then
      raise exception 'métrica no permitida: %; métricas de %: %', left(coalesce(v_c, ''), 40), v_tema,
        (select string_agg(k, ', ' order by k) from jsonb_object_keys(v_metricas) k) using errcode = '22023';
    end if;
  end loop;

  if v_agregada then
    if cardinality(v_pide) > 0 then
      raise exception 'campos no se combina con agrupar ni metricas' using errcode = '22023';
    end if;
    -- La moneda (y cualquier campo obligatorio) siempre agrupa.
    for v_c in select e from jsonb_array_elements_text(coalesce(v_t -> 'obligatorios', '[]')) e loop
      if not v_c = any (v_agrupar) then v_agrupar := v_agrupar || v_c; end if;
    end loop;
    if cardinality(v_metr) = 0 then v_metr := array['filas']; end if;
    foreach v_c in array v_agrupar loop
      v_sel := v_sel || format('%s as %I', v_campos -> v_c ->> 0, v_c);
      v_grupo := v_grupo || (v_campos -> v_c ->> 0);
      v_salida := v_salida || v_c;
    end loop;
    foreach v_c in array v_metr loop
      if v_c = any (v_salida) then
        v_sel := v_sel || format('%s as %I', v_metricas ->> v_c, v_c || '_total');
        v_salida := v_salida || (v_c || '_total');
      else
        v_sel := v_sel || format('%s as %I', v_metricas ->> v_c, v_c);
        v_salida := v_salida || v_c;
      end if;
    end loop;
  else
    if cardinality(v_pide) = 0 then
      select array_agg(k order by o) into v_pide
        from jsonb_object_keys(v_campos) with ordinality as t(k, o) where o <= 14;
    end if;
    for v_c in select e from jsonb_array_elements_text(coalesce(v_t -> 'obligatorios', '[]')) e loop
      if not v_c = any (v_pide) then v_pide := v_pide || v_c; end if;
    end loop;
    -- El id del vehículo acompaña al detalle: con él el panel enlaza la ficha.
    if v_campos ? 'vehiculo_id' and not 'vehiculo_id' = any (v_pide) then
      v_pide := array['vehiculo_id'] || v_pide;
    end if;
    foreach v_c in array v_pide loop
      v_sel := v_sel || format('%s as %I', v_campos -> v_c ->> 0, v_c);
      v_salida := v_salida || v_c;
    end loop;
  end if;

  for v_f in select * from jsonb_array_elements(coalesce(p_consulta -> 'orden', '[]')) loop
    v_c := v_f ->> 'campo';
    if v_agregada then
      if not coalesce(v_c, '') = any (v_salida) then
        raise exception 'orden por % no disponible; se puede ordenar por: %', left(coalesce(v_c, ''), 40),
          array_to_string(v_salida, ', ') using errcode = '22023';
      end if;
      v_expr := format('%I', v_c);
    else
      if not (v_campos ? coalesce(v_c, '')) then
        raise exception 'orden por campo no permitido: %', left(coalesce(v_c, ''), 40) using errcode = '22023';
      end if;
      v_expr := v_campos -> v_c ->> 0;
    end if;
    v_orden := v_orden || format('%s %s nulls last', v_expr,
      case when v_f ->> 'dir' = 'desc' then 'desc' else 'asc' end);
  end loop;
  if cardinality(v_orden) = 0 then
    if v_agregada then
      for i in 1 .. cardinality(v_agrupar) loop
        v_orden := v_orden || format('%I asc nulls last', v_agrupar[i]);
      end loop;
    else
      for v_c in select e from jsonb_array_elements_text(v_t -> 'orden') e loop
        v_orden := v_orden || format('%s %s nulls last', v_campos -> split_part(v_c, ':', 1) ->> 0,
          case when split_part(v_c, ':', 2) = 'desc' then 'desc' else 'asc' end);
      end loop;
    end if;
  end if;

  execute format('select count(*), %s %s',
    case when v_campos ? 'vehiculo_id'
         then format('count(distinct %s)', v_campos -> 'vehiculo_id' ->> 0) else 'null::bigint' end, v_base)
    into v_total, v_vehiculos;

  v_sql := format('select %s %s %s', array_to_string(v_sel, ', '), v_base,
    case when cardinality(v_grupo) > 0 then 'group by ' || array_to_string(v_grupo, ', ') else '' end);
  if v_agregada then
    execute format('select count(*) from (%s) q', v_sql) into v_grupos;
  end if;
  execute format('select coalesce(jsonb_agg(to_jsonb(p)), ''[]''::jsonb) from (%s %s limit %s offset %s) p',
    v_sql, case when cardinality(v_orden) > 0 then 'order by ' || array_to_string(v_orden, ', ') else '' end,
    v_limite, (v_pagina - 1) * v_limite) into v_filas;

  return jsonb_build_object(
    'tema', v_tema, 'columnas', to_jsonb(v_salida), 'total_filas', v_total, 'total_vehiculos', v_vehiculos,
    'total_grupos', v_grupos, 'pagina', v_pagina, 'limite', v_limite,
    'hay_mas', coalesce(v_grupos, v_total) > v_pagina * v_limite, 'filas', v_filas);
end
$$;
revoke all on function public.asistente_consultar(bigint, jsonb) from public, anon;
grant execute on function public.asistente_consultar(bigint, jsonb) to authenticated;

-- -----------------------------------------------------------------------------
-- 4. cobertura_flota: faltantes por vehículo
-- -----------------------------------------------------------------------------
-- Una entrada por vehículo activo con distribución: ruedas esperadas (sin auxilio), posiciones sin cubierta
-- registrada (con la aclaración de cuáles tienen mediciones), cubiertas montadas nunca medidas o con la medición
-- vencida, y el auxilio aparte. Los vehículos sin distribución van en su propia lista: sin ella no se sabe cuántas
-- ruedas esperar. Los totales son de todos los vehículos que cumplen los filtros, no de la página.
create or replace function public.cobertura_flota(
  p_cliente_id     bigint,
  p_solo_faltantes boolean default false,
  p_sucursal_id    bigint default null,
  p_vehiculo_id    bigint default null,
  p_limite         integer default 100,
  p_pagina         integer default 1
)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
with veh as (
  select v.id, v.nombre, v.patente, v.distribucion, v.sucursal_id, s.nombre as sucursal,
         public.distribucion_ruedas(v.distribucion) as ruedas
    from public.vehiculos v
    left join public.sucursales s on s.id = v.sucursal_id
   where v.cliente_id = p_cliente_id and v.activo and v.deleted_at is null
     and (p_sucursal_id is null or v.sucursal_id = p_sucursal_id)
     and (p_vehiculo_id is null or v.id = p_vehiculo_id)
),
e as (
  select x.vehiculo_id, x.posicion::integer as posicion, x.neumatico_id, x.ultima_medicion_at, x.sin_medir
    from public.v_estado_neumaticos x
   where x.cliente_id = p_cliente_id and x.vehiculo_id in (select id from veh)
),
montadas as (
  select n.vehiculo_id, n.posicion::integer as posicion
    from public.neumaticos n
   where n.estado = 'montado' and n.vehiculo_id in (select id from veh)
),
r as (
  select veh.*,
    array(select g from generate_series(1, veh.ruedas) g
           where not exists (select 1 from montadas m where m.vehiculo_id = veh.id and m.posicion = g)
           order by g) as vacias,
    array(select e.posicion from e where e.vehiculo_id = veh.id and e.neumatico_id is null
           and e.posicion <> 99 order by 1) as vacias_con_medicion,
    array(select e.posicion from e where e.vehiculo_id = veh.id and e.neumatico_id is not null
           and e.posicion <> 99 and e.ultima_medicion_at is null order by 1) as nunca_medidas,
    array(select e.posicion from e where e.vehiculo_id = veh.id and e.neumatico_id is not null
           and e.posicion <> 99 and e.ultima_medicion_at is not null and e.sin_medir order by 1) as vencidas,
    array(select m.posicion from montadas m where m.vehiculo_id = veh.id and m.posicion <> 99
           and veh.ruedas is not null and m.posicion > veh.ruedas order by 1) as fuera_de_distribucion,
    (select count(*) from montadas m where m.vehiculo_id = veh.id and m.posicion <> 99) as n_montadas,
    case when not exists (select 1 from montadas m where m.vehiculo_id = veh.id and m.posicion = 99) then 'no_registrado'
         when exists (select 1 from e where e.vehiculo_id = veh.id and e.posicion = 99 and e.ultima_medicion_at is not null)
           then 'registrado_medido'
         else 'registrado_sin_medir' end as auxilio,
    (select max(e.ultima_medicion_at) from e where e.vehiculo_id = veh.id) as ultima_medicion
  from veh
),
f as (
  select r.*,
    (cardinality(r.vacias) > 0 or cardinality(r.nunca_medidas) > 0 or cardinality(r.vencidas) > 0) as con_faltantes
  from r
),
lista as (
  select * from f where ruedas is not null and (not p_solo_faltantes or con_faltantes)
)
select jsonb_build_object(
  'totales', (select jsonb_build_object(
      'vehiculos_activos', count(*),
      'vehiculos_sin_distribucion', count(*) filter (where ruedas is null),
      'vehiculos_con_faltantes', count(*) filter (where ruedas is not null and con_faltantes),
      'vehiculos_con_posiciones_vacias', count(*) filter (where ruedas is not null and cardinality(vacias) > 0),
      'vehiculos_con_cubiertas_sin_medir', count(*) filter (where ruedas is not null
          and (cardinality(nunca_medidas) > 0 or cardinality(vencidas) > 0)),
      'ruedas_esperadas', coalesce(sum(ruedas), 0),
      'posiciones_sin_cubierta', coalesce(sum(cardinality(vacias)) filter (where ruedas is not null), 0),
      'posiciones_sin_cubierta_con_mediciones', coalesce(sum(cardinality(vacias_con_medicion)) filter (where ruedas is not null), 0),
      'cubiertas_nunca_medidas', coalesce(sum(cardinality(nunca_medidas)), 0),
      'cubiertas_con_medicion_vencida', coalesce(sum(cardinality(vencidas)), 0),
      'auxilios_registrados', count(*) filter (where auxilio <> 'no_registrado'),
      'auxilios_sin_medir', count(*) filter (where auxilio = 'registrado_sin_medir'),
      'vehiculos_sin_auxilio_registrado', count(*) filter (where auxilio = 'no_registrado'))
    from f),
  'total_vehiculos_lista', (select count(*) from lista),
  'pagina', greatest(p_pagina, 1),
  'hay_mas', (select count(*) from lista) > greatest(p_pagina, 1) * least(greatest(p_limite, 1), 400),
  'vehiculos', coalesce((select jsonb_agg(to_jsonb(q)) from (
      select id as vehiculo_id, nombre as vehiculo, patente, sucursal, distribucion, ruedas as ruedas_esperadas,
             n_montadas as cubiertas_montadas, vacias as posiciones_sin_cubierta,
             vacias_con_medicion as sin_cubierta_con_mediciones, nunca_medidas as posiciones_nunca_medidas,
             vencidas as posiciones_medicion_vencida, fuera_de_distribucion, auxilio, ultima_medicion
        from lista order by nombre, id
       limit least(greatest(p_limite, 1), 400)
      offset (greatest(p_pagina, 1) - 1) * least(greatest(p_limite, 1), 400)) q), '[]'::jsonb),
  'sin_distribucion', coalesce((select jsonb_agg(to_jsonb(q)) from (
      select id as vehiculo_id, nombre as vehiculo, patente, sucursal, n_montadas as cubiertas_montadas,
             nunca_medidas as posiciones_nunca_medidas, vencidas as posiciones_medicion_vencida, auxilio
        from f where ruedas is null order by nombre, id limit 100) q), '[]'::jsonb)
)
$$;
revoke all on function public.cobertura_flota(bigint, boolean, bigint, bigint, integer, integer) from public, anon;
grant execute on function public.cobertura_flota(bigint, boolean, bigint, bigint, integer, integer) to authenticated;

-- -----------------------------------------------------------------------------
-- 5. plan_de_trabajo (RN-18, solo cálculo)
-- -----------------------------------------------------------------------------
-- Acciones sugeridas por cubierta montada, sin el auxilio, priorizadas: 1 retirar (rojo); 2 pasar atrás ya;
-- 3 alinear; 4 revisar desgaste irregular o pasar atrás; 5 primera rotación; 6 medir. Un vehículo se ordena por su
-- acción más urgente y por la cantidad de acciones.
create or replace function public.plan_de_trabajo(
  p_cliente_id  bigint,
  p_sucursal_id bigint default null,
  p_vehiculo_id bigint default null,
  p_limite      integer default 50,
  p_pagina      integer default 1
)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
with e as (
  select x.*, s.nombre as sucursal
    from public.v_estado_neumaticos x
    join public.vehiculos v on v.id = x.vehiculo_id
    left join public.sucursales s on s.id = v.sucursal_id
   where x.cliente_id = p_cliente_id and x.posicion <> 99 and x.neumatico_id is not null and v.activo
     and (p_sucursal_id is null or v.sucursal_id = p_sucursal_id)
     and (p_vehiculo_id is null or v.id = p_vehiculo_id)
),
a as (
  select e.vehiculo_id, e.posicion, 1 as prioridad, 'retirar' as accion, e.minimo as valor_mm from e
   where e.minimo < e.umbral_retiro_mm
  union all
  select e.vehiculo_id, e.posicion, 2, 'pasar_atras_ya', e.minimo from e where e.estado_direccion = 'direccion_limite'
  union all
  select e.vehiculo_id, e.posicion, 3, 'alinear', e.asimetria_lateral_mm from e where e.desgaste_lateral
  union all
  select e.vehiculo_id, e.posicion, 4, 'revisar_desgaste_irregular', e.diferencia_huellas_mm from e
   where e.desgaste_irregular and not coalesce(e.desgaste_lateral, false)
  union all
  select e.vehiculo_id, e.posicion, 4, 'pasar_atras', e.minimo from e where e.estado_direccion = 'direccion_aviso'
  union all
  select al.vehiculo_id, al.posicion, 5, 'primera_rotacion', null from public.v_alertas al
   where al.cliente_id = p_cliente_id and al.tipo = 'swap'
     and al.vehiculo_id in (select vehiculo_id from e)
  union all
  select e.vehiculo_id, e.posicion, 6, 'medir', null from e where e.sin_medir
),
g as (
  select a.vehiculo_id, min(a.prioridad) as prioridad, count(*) as n,
         jsonb_agg(jsonb_build_object('posicion', a.posicion, 'accion', a.accion, 'valor_mm', a.valor_mm)
                   order by a.prioridad, a.posicion) as acciones
    from a group by a.vehiculo_id
),
l as (
  select g.*, (select e.vehiculo_nombre from e where e.vehiculo_id = g.vehiculo_id limit 1) as vehiculo,
         (select e.patente from e where e.vehiculo_id = g.vehiculo_id limit 1) as patente,
         (select e.sucursal from e where e.vehiculo_id = g.vehiculo_id limit 1) as sucursal
    from g
)
select jsonb_build_object(
  'totales', jsonb_build_object(
    'vehiculos_con_acciones', (select count(*) from l),
    'acciones', (select count(*) from a),
    'por_accion', coalesce((select jsonb_object_agg(accion, n) from (select accion, count(*) n from a group by accion) q), '{}'::jsonb)),
  'pagina', greatest(p_pagina, 1),
  'hay_mas', (select count(*) from l) > greatest(p_pagina, 1) * least(greatest(p_limite, 1), 200),
  'vehiculos', coalesce((select jsonb_agg(to_jsonb(q)) from (
      select vehiculo_id, vehiculo, patente, sucursal, prioridad, n as cantidad_acciones, acciones
        from l order by prioridad, n desc, vehiculo, vehiculo_id
       limit least(greatest(p_limite, 1), 200)
      offset (greatest(p_pagina, 1) - 1) * least(greatest(p_limite, 1), 200)) q), '[]'::jsonb))
$$;
revoke all on function public.plan_de_trabajo(bigint, bigint, bigint, integer, integer) from public, anon;
grant execute on function public.plan_de_trabajo(bigint, bigint, bigint, integer, integer) to authenticated;

-- -----------------------------------------------------------------------------
-- 6. proyeccion_retiros (RN-04, solo cálculo)
-- -----------------------------------------------------------------------------
-- Por semanas: la proyección de v_estado_neumaticos. Por km: tasa en mm por 1.000 km de la huella mínima contra el
-- odómetro, con las mediciones válidas posteriores al último montaje de la cubierta; exige 2 lecturas separadas por
-- 1.000 km o más y desgaste positivo. Sin datos suficientes no se estima: se cuenta como «sin proyección».
create or replace function public.proyeccion_retiros(
  p_cliente_id  bigint,
  p_semanas     integer default null,
  p_km          integer default null,
  p_sucursal_id bigint default null,
  p_limite      integer default 100
)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
with e as (
  select x.vehiculo_id, x.vehiculo_nombre, x.patente, x.posicion, x.neumatico_id, x.idneumatico, x.marca, x.modelo,
         x.minimo, x.umbral_retiro_mm, x.semanas_hasta_retiro, n.medida, s.nombre as sucursal
    from public.v_estado_neumaticos x
    join public.vehiculos v on v.id = x.vehiculo_id
    join public.neumaticos n on n.id = x.neumatico_id
    left join public.sucursales s on s.id = v.sucursal_id
   where x.cliente_id = p_cliente_id and x.posicion <> 99 and v.activo
     and (p_sucursal_id is null or v.sucursal_id = p_sucursal_id)
),
t as (
  select e.*, q.tasa
    from e
    left join lateral (
      select case when count(*) >= 2 and max(m.odometro_km) - min(m.odometro_km) >= 1000
                   and regr_slope(least(m.mm1, m.mm2, m.mm3)::float8, m.odometro_km::float8) < 0
                  then (-regr_slope(least(m.mm1, m.mm2, m.mm3)::float8, m.odometro_km::float8) * 1000)::numeric end as tasa
        from public.mediciones m
       where m.vehiculo_id = e.vehiculo_id and m.posicion = e.posicion and m.calidad <> 'invalidada'
         and m.odometro_km is not null
         and m.created_at >= coalesce((select max(ev.created_at) from public.eventos_neumatico ev
               where ev.neumatico_id = e.neumatico_id
                 and ev.tipo in ('montaje', 'rotacion', 'reencauche', 'reparacion')), '-infinity'::timestamptz)
    ) q on true
),
p as (
  select t.*,
         case when t.tasa > 0 and t.minimo is not null
              then round(greatest(t.minimo - t.umbral_retiro_mm, 0) / t.tasa * 1000) end as km_hasta_retiro
    from t
),
sel as (
  select p.* from p
   where p.minimo < p.umbral_retiro_mm
      or p.semanas_hasta_retiro <= coalesce(p_semanas, case when p_km is null then 8 end)
      or p.km_hasta_retiro <= p_km
)
select jsonb_build_object(
  'criterio', jsonb_build_object('semanas', coalesce(p_semanas, case when p_km is null then 8 end), 'km', p_km),
  'totales', jsonb_build_object(
    'cubiertas_analizadas', (select count(*) from p),
    'cubiertas_a_retirar', (select count(*) from sel),
    'ya_bajo_el_limite', (select count(*) from sel where minimo < umbral_retiro_mm),
    'sin_proyeccion_por_semanas', (select count(*) from p where semanas_hasta_retiro is null),
    'sin_proyeccion_por_km', (select count(*) from p where km_hasta_retiro is null)),
  'por_medida_y_sucursal', coalesce((select jsonb_agg(to_jsonb(q)) from (
      select coalesce(medida, 'Sin medida') as medida, coalesce(sucursal, 'Sin sucursal') as sucursal, count(*) as cubiertas
        from sel group by 1, 2 order by 3 desc, 1, 2) q), '[]'::jsonb),
  'hay_mas', (select count(*) from sel) > least(greatest(p_limite, 1), 400),
  'cubiertas', coalesce((select jsonb_agg(to_jsonb(q)) from (
      select vehiculo_id, vehiculo_nombre as vehiculo, patente, posicion, idneumatico as cubierta, marca, modelo, medida,
             sucursal, minimo as huella_minima_mm, semanas_hasta_retiro, km_hasta_retiro,
             round(tasa, 3) as tasa_mm_1000km
        from sel order by minimo < umbral_retiro_mm desc, semanas_hasta_retiro nulls last, km_hasta_retiro nulls last,
             vehiculo_nombre, posicion
       limit least(greatest(p_limite, 1), 400)) q), '[]'::jsonb))
$$;
revoke all on function public.proyeccion_retiros(bigint, integer, integer, bigint, integer) from public, anon;
grant execute on function public.proyeccion_retiros(bigint, integer, integer, bigint, integer) to authenticated;

-- -----------------------------------------------------------------------------
-- 7. rendimiento_descartadas (RN-27)
-- -----------------------------------------------------------------------------
-- Sobre las cubiertas dadas de baja en el período. km por vida: km totales / (vida + 1), solo con km confiables.
-- km por mm: km totales de la vida de fábrica / (profundidad inicial - última huella mínima), solo en vida 0 con
-- ambos datos y desgaste positivo. Cada promedio informa su muestra. Un perfil de sucursal no ve las bajas (RLS).
create or replace function public.rendimiento_descartadas(
  p_cliente_id bigint,
  p_desde      date default null,
  p_hasta      date default null,
  p_grupo      text default 'marca'
)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_res jsonb;
begin
  if p_grupo is null or p_grupo not in ('marca', 'modelo', 'motivo', 'vida') then
    raise exception 'grupo inválido: marca, modelo, motivo o vida' using errcode = '22023';
  end if;
  if p_desde is not null and p_hasta is not null and p_desde > p_hasta then
    raise exception 'rango de fechas inválido' using errcode = '22023';
  end if;

  with b as (
    select n.id, n.vida,
           case p_grupo
             when 'marca'  then coalesce(nullif(btrim(n.marca), ''), 'Sin marca')
             when 'modelo' then coalesce(nullif(btrim(coalesce(n.marca, '') || ' ' || coalesce(n.modelo, '')), ''), 'Sin modelo')
             when 'vida'   then 'Vida ' || n.vida
             else coalesce(nullif(btrim(n.motivo_baja), ''), 'Sin motivo') end as clave,
           case when k.km_confiable and k.km_totales > 0 then k.km_totales end as km,
           n.profundidad_inicial_mm as inicial,
           (select least(m.mm1, m.mm2, m.mm3) from public.mediciones m
             where m.cliente_id = p_cliente_id and m.idneumatico = n.idneumatico and m.calidad <> 'invalidada'
             order by m.created_at desc, m.id desc limit 1) as final
      from public.neumaticos n
      left join public.v_km_cubierta k on k.neumatico_id = n.id
     where n.cliente_id = p_cliente_id and n.estado = 'baja'
       and (p_desde is null or n.fecha_baja >= p_desde)
       and (p_hasta is null or n.fecha_baja <= p_hasta)
  ),
  c as (
    select b.*, case when b.vida = 0 and b.km is not null and b.inicial - b.final > 0 then b.inicial - b.final end as mm
      from b
  )
  select jsonb_build_object(
    'grupo', p_grupo,
    'total_bajas', (select count(*) from c),
    'filas', coalesce((select jsonb_agg(to_jsonb(q)) from (
        select clave, count(*) as bajas,
               count(km) as con_km, round(avg(km)) as km_totales_promedio,
               round(avg(km / (vida + 1.0))) as km_por_vida_promedio,
               count(mm) as con_km_por_mm,
               round(sum(km) filter (where mm is not null) / nullif(sum(mm), 0)) as km_por_mm,
               round(avg(vida), 2) as vida_promedio
          from c group by clave order by count(*) desc, clave limit 100) q), '[]'::jsonb))
    into v_res;
  return v_res;
end
$$;
revoke all on function public.rendimiento_descartadas(bigint, date, date, text) from public, anon;
grant execute on function public.rendimiento_descartadas(bigint, date, date, text) to authenticated;

-- -----------------------------------------------------------------------------
-- 8. calidad_de_datos
-- -----------------------------------------------------------------------------
create or replace function public.calidad_de_datos(p_cliente_id bigint, p_dias integer default 90)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
with m as (
  select x.*, v.nombre as vehiculo, v.patente
    from public.mediciones x
    left join public.vehiculos v on v.id = x.vehiculo_id
   where x.cliente_id = p_cliente_id
     and x.created_at >= now() - make_interval(days => least(greatest(coalesce(p_dias, 90), 1), 730))
),
o as (
  select k.vehiculo_id, v.nombre as vehiculo, v.patente, k.idneumatico as cubierta, k.numero_quema as quema
    from public.v_km_cubierta k
    join public.vehiculos v on v.id = k.vehiculo_id
   where k.cliente_id = p_cliente_id and k.odometro_anomalo
),
s as (
  select e.vehiculo_id, e.vehiculo_nombre as vehiculo, e.patente, e.posicion, e.ultima_medicion_at as ultima_medicion
    from public.v_estado_neumaticos e where e.cliente_id = p_cliente_id and e.neumatico_id is null and e.posicion <> 99
),
d as (
  select x.nombre, x.mac_address as mac, x.estado, x.dias_sin_actividad
    from public.v_salud_dispositivos x where x.cliente_id = p_cliente_id and x.activo and x.estado <> 'activo'
)
select jsonb_build_object(
  'dias', least(greatest(coalesce(p_dias, 90), 1), 730),
  'totales', jsonb_build_object(
    'mediciones_del_periodo', (select count(*) from m),
    'mediciones_sospechosas', (select count(*) from m where calidad = 'sospechosa'),
    'mediciones_invalidadas', (select count(*) from m where calidad = 'invalidada'),
    'mediciones_sin_vehiculo', (select count(*) from m where vehiculo_id is null),
    'mediciones_sin_odometro', (select count(*) from m where odometro_km is null and calidad <> 'invalidada'),
    'cubiertas_con_odometro_anomalo', (select count(*) from o),
    'posiciones_medidas_sin_cubierta', (select count(*) from s),
    'dispositivos_sin_reportar', (select count(*) from d)),
  'sospechosas', coalesce((select jsonb_agg(to_jsonb(q)) from (
      select created_at as fecha, vehiculo_id, vehiculo, patente, posicion, mm1, mm2, mm3, calidad_motivo as motivo
        from m where calidad = 'sospechosa' order by created_at desc limit 50) q), '[]'::jsonb),
  'odometro_anomalo', coalesce((select jsonb_agg(to_jsonb(q)) from (select * from o order by vehiculo limit 50) q), '[]'::jsonb),
  'posiciones_sin_cubierta', coalesce((select jsonb_agg(to_jsonb(q)) from (select * from s order by vehiculo, posicion limit 50) q), '[]'::jsonb),
  'dispositivos', coalesce((select jsonb_agg(to_jsonb(q)) from (select * from d order by nombre limit 50) q), '[]'::jsonb))
$$;
revoke all on function public.calidad_de_datos(bigint, integer) from public, anon;
grant execute on function public.calidad_de_datos(bigint, integer) to authenticated;

-- -----------------------------------------------------------------------------
-- 9. Precio de referencia de la cubierta nueva (RN-24, P-09)
-- -----------------------------------------------------------------------------
-- Tabla aparte (no columna de clientes): es un dato de costos y así la RLS basta para ocultarlo a sucursal.
create table if not exists public.precios_referencia (
  cliente_id bigint primary key references public.clientes (id) on delete cascade,
  monto      numeric(12,2) not null check (monto > 0),
  moneda     text not null check (moneda ~ '^[A-Z]{3}$'),
  updated_by uuid default auth.uid(),
  updated_at timestamptz not null default now()
);
alter table public.precios_referencia enable row level security;
revoke all on table public.precios_referencia from public, anon, authenticated;
grant select on public.precios_referencia to authenticated;
drop policy if exists precios_referencia_admin_select on public.precios_referencia;
create policy precios_referencia_admin_select on public.precios_referencia for select to authenticated
  using ((select public.is_admin()));
drop policy if exists precios_referencia_cliente_select on public.precios_referencia;
create policy precios_referencia_cliente_select on public.precios_referencia for select to authenticated
  using (cliente_id = (select public.current_cliente_id()) and (select public.current_sucursal_id()) is null);

-- audit_row toma el id de la fila; esta tabla se identifica por cliente.
create or replace function public.precio_referencia_auditar()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end;
  v_new jsonb := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end;
begin
  insert into public.audit_log (actor_id, actor_rol, accion, entidad, entidad_id, antes, despues)
  values (auth.uid(),
    coalesce((select case when p.rol = 'cliente' then 'admin_empresa' else p.rol end
                from public.perfiles p where p.user_id = auth.uid()), 'sistema'),
    tg_op, tg_table_name, coalesce(v_new ->> 'cliente_id', v_old ->> 'cliente_id'), v_old, v_new);
  return null;
end
$$;
revoke all on function public.precio_referencia_auditar() from public, anon, authenticated;
drop trigger if exists trg_audit_precios_referencia on public.precios_referencia;
create trigger trg_audit_precios_referencia after insert or update or delete on public.precios_referencia
  for each row execute function public.precio_referencia_auditar();

-- p_monto null borra el precio (el ahorro deja de calcularse). Solo el perfil global del cliente: las escrituras del
-- equipo Neumet sobre datos del cliente están cerradas (20261120500000).
create or replace function public.precio_referencia_fijar(p_cliente_id bigint, p_monto numeric, p_moneda text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_aut    record;
  v_moneda text;
begin
  select * into v_aut from public.sucursal_autorizar_gestion(p_cliente_id);
  if not exists (select 1 from public.clientes c where c.id = p_cliente_id and c.deleted_at is null) then
    raise exception 'cliente inexistente' using errcode = 'P0002';
  end if;
  if p_monto is null then
    delete from public.precios_referencia r where r.cliente_id = p_cliente_id;
    return jsonb_build_object('cliente_id', p_cliente_id, 'monto', null, 'moneda', null);
  end if;
  if p_monto = 'NaN'::numeric or p_monto <= 0 or p_monto > 9999999999 then
    raise exception 'monto inválido: debe ser mayor que 0' using errcode = '23514';
  end if;
  v_moneda := upper(btrim(coalesce(p_moneda, (select c.moneda_default from public.clientes c where c.id = p_cliente_id))));
  if v_moneda !~ '^[A-Z]{3}$' then
    raise exception 'moneda inválida: código de 3 letras' using errcode = '23514';
  end if;
  insert into public.precios_referencia (cliente_id, monto, moneda, updated_by, updated_at)
  values (p_cliente_id, round(p_monto, 2), v_moneda, auth.uid(), now())
  on conflict (cliente_id) do update
    set monto = excluded.monto, moneda = excluded.moneda, updated_by = excluded.updated_by, updated_at = excluded.updated_at;
  return jsonb_build_object('cliente_id', p_cliente_id, 'monto', round(p_monto, 2), 'moneda', v_moneda);
end
$$;
revoke all on function public.precio_referencia_fijar(bigint, numeric, text) from public, anon;
grant execute on function public.precio_referencia_fijar(bigint, numeric, text) to authenticated;

-- -----------------------------------------------------------------------------
-- 10. reporte_periodo (RN-22, RN-23, RN-24)
-- -----------------------------------------------------------------------------
-- Definiciones (docs/08, apéndice AI):
--   km por mm      suma de km / suma de mm gastados entre la primera y la última medición con odómetro de cada
--                  cubierta en la misma posición y vehículo dentro del período (km > 0 y mm > 0).
--   costos         lo gastado con fecha en el período, por moneda y concepto: compras de cubiertas, entradas de costo
--                  y eventos con costo (el montaje repite la compra y no se suma).
--   cpk y costo/mm sobre las cubiertas dadas de baja en el período con costo en una sola moneda y km confiables
--                  (costo por mm además exige profundidad inicial, vida 0 y última huella).
--   renovadas      recauchutados recibidos en el período. % renovación = renovadas / (renovadas + nuevas ingresadas).
--   ahorro         por cada renovada con costo en la moneda del precio de referencia: precio - costo del recauchutado.
create or replace function public.reporte_periodo_datos(p_cliente_id bigint, p_desde date, p_hasta date)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
with veh as (
  select v.id from public.vehiculos v where v.cliente_id = p_cliente_id and v.deleted_at is null
),
tramos as (
  select m.idneumatico, m.vehiculo_id, m.posicion,
         (array_agg(m.odometro_km order by m.created_at desc, m.id desc))[1]
           - (array_agg(m.odometro_km order by m.created_at, m.id))[1] as km,
         (array_agg(least(m.mm1, m.mm2, m.mm3) order by m.created_at, m.id))[1]
           - (array_agg(least(m.mm1, m.mm2, m.mm3) order by m.created_at desc, m.id desc))[1] as mm
    from public.mediciones m
   where m.vehiculo_id in (select id from veh) and m.calidad <> 'invalidada' and m.odometro_km is not null
     and m.posicion <> 99 and m.idneumatico is not null
     and (m.created_at at time zone 'America/Montevideo')::date between p_desde and p_hasta
   group by m.idneumatico, m.vehiculo_id, m.posicion
),
utiles as (
  select t.km, t.mm, n.marca, n.modelo
    from tramos t
    left join lateral (select x.marca, x.modelo from public.neumaticos x
                        where x.cliente_id = p_cliente_id and x.idneumatico = t.idneumatico limit 1) n on true
   where t.km > 0 and t.mm > 0
),
gastos as (
  select c.moneda, c.concepto, c.monto from public.costos_neumatico c
   where c.cliente_id = p_cliente_id and c.fecha between p_desde and p_hasta
  union all
  select 'UYU', case e.tipo when 'reparacion' then 'reparacion' when 'reencauche' then 'recauchutado' else 'otro' end, e.costo
    from public.eventos_neumatico e
   where e.cliente_id = p_cliente_id and e.costo is not null and e.tipo <> 'montaje'
     and (e.created_at at time zone 'America/Montevideo')::date between p_desde and p_hasta
  union all
  select 'UYU', 'compra', n.precio_unidad from public.neumaticos n
   where n.cliente_id = p_cliente_id and n.precio_unidad is not null
     and coalesce(n.fecha_compra, (n.created_at at time zone 'America/Montevideo')::date) between p_desde and p_hasta
     and not exists (select 1 from public.costos_neumatico c where c.neumatico_id = n.id and c.concepto = 'compra')
),
bajas as (
  select n.id, n.vida, n.profundidad_inicial_mm as inicial,
         (select least(m.mm1, m.mm2, m.mm3) from public.mediciones m
           where m.cliente_id = p_cliente_id and m.idneumatico = n.idneumatico and m.calidad <> 'invalidada'
           order by m.created_at desc, m.id desc limit 1) as final,
         k.moneda, k.n_monedas, k.total,
         (select case when t.cerrados = t.cerrados_con_dato and t.cerrados_con_dato > 0 and not t.decreciente
                      then t.km_cerrados end
            from public.km_tramos_cubierta(n.id) t) as km
    from public.neumaticos n
    left join lateral public.costo_cubierta_items(n.id) k on true
   where n.cliente_id = p_cliente_id and n.estado = 'baja' and n.fecha_baja between p_desde and p_hasta
),
cpk as (
  select moneda, count(*) as cubiertas, sum(total) as costo, sum(km) as km,
         round(sum(total) / nullif(sum(km), 0), 6) as cpk,
         count(*) filter (where vida = 0 and inicial - final > 0) as cubiertas_costo_mm,
         round(sum(total) filter (where vida = 0 and inicial - final > 0)
               / nullif(sum(inicial - final) filter (where vida = 0 and inicial - final > 0), 0), 2) as costo_por_mm
    from bajas where n_monedas = 1 and km > 0 group by moneda
),
renov as (
  select r.neumatico_id, r.vida_nueva from public.recauchutados r
   where r.cliente_id = p_cliente_id and r.estado = 'recibido' and r.fecha_cierre between p_desde and p_hasta
),
ref as (
  select p.monto, p.moneda from public.precios_referencia p where p.cliente_id = p_cliente_id
),
ahorro as (
  select r.neumatico_id,
         (select sum(c.monto) from public.costos_neumatico c, ref
           where c.neumatico_id = r.neumatico_id and c.concepto = 'recauchutado' and c.moneda = ref.moneda
             and c.vida is not distinct from r.vida_nueva) as costo
    from renov r
),
nuevas as (
  select count(*) as n from public.neumaticos n
   where n.cliente_id = p_cliente_id and n.condicion = 'nuevo'
     and coalesce(n.fecha_compra, (n.created_at at time zone 'America/Montevideo')::date) between p_desde and p_hasta
)
select jsonb_build_object(
  'desde', p_desde, 'hasta', p_hasta,
  'km_por_mm', (select jsonb_build_object('valor', round(sum(km) / nullif(sum(mm), 0)), 'cubiertas', count(*)) from utiles),
  'costos', coalesce((select jsonb_agg(to_jsonb(q)) from (
      select moneda, concepto, sum(monto) as monto, count(*) as items from gastos group by 1, 2 order by 1, 2) q), '[]'::jsonb),
  'cpk', coalesce((select jsonb_agg(to_jsonb(cpk) order by moneda) from cpk), '[]'::jsonb),
  'bajas', (select count(*) from bajas),
  'renovadas', (select count(*) from renov),
  'nuevas_ingresadas', (select n from nuevas),
  'renovacion_porcentaje', (select round(100.0 * (select count(*) from renov)
        / nullif((select count(*) from renov) + (select n from nuevas), 0), 1)),
  'ahorro', case when not exists (select 1 from ref) then
      jsonb_build_object('valor', null, 'motivo', 'sin_precio_referencia')
    else (select jsonb_build_object(
        'valor', sum((select monto from ref) - costo) filter (where costo is not null),
        'moneda', (select moneda from ref), 'precio_referencia', (select monto from ref),
        'renovadas_con_costo', count(costo), 'renovadas_sin_costo', count(*) - count(costo)) from ahorro) end,
  'top_marca_modelo', coalesce((select jsonb_agg(to_jsonb(q)) from (
      select coalesce(nullif(btrim(coalesce(marca, '') || ' ' || coalesce(modelo, '')), ''), 'Sin marca') as marca_modelo,
             round(sum(km) / nullif(sum(mm), 0)) as km_por_mm, count(*) as cubiertas
        from utiles group by 1 order by 2 desc, 1 limit 5) q), '[]'::jsonb))
$$;
-- Interna: solo la llama reporte_periodo, que autoriza.
revoke all on function public.reporte_periodo_datos(bigint, date, date) from public, anon, authenticated;

create or replace function public.reporte_periodo(p_cliente_id bigint, p_tipo text, p_periodo text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_desde date;
  v_paso  interval;
begin
  -- Lectura de costos: admin, o el perfil global de ese cliente.
  if not (public.is_admin() or exists (select 1 from public.perfiles p
            where p.user_id = auth.uid() and p.rol = 'cliente' and p.sucursal_id is null and p.cliente_id = p_cliente_id)) then
    raise exception 'permiso denegado' using errcode = '42501';
  end if;
  if p_tipo = 'mensual' and p_periodo ~ '^20[0-9]{2}-(0[1-9]|1[0-2])$' then
    v_desde := (p_periodo || '-01')::date;
    v_paso := interval '1 month';
  elsif p_tipo = 'trimestral' and p_periodo ~ '^20[0-9]{2}-T[1-4]$' then
    v_desde := make_date(left(p_periodo, 4)::integer, (right(p_periodo, 1)::integer - 1) * 3 + 1, 1);
    v_paso := interval '3 months';
  else
    raise exception 'período inválido: mensual usa AAAA-MM y trimestral usa AAAA-T1 a AAAA-T4' using errcode = '22023';
  end if;
  return jsonb_build_object(
    'tipo', p_tipo, 'periodo', p_periodo,
    'actual', public.reporte_periodo_datos(p_cliente_id, v_desde, (v_desde + v_paso)::date - 1),
    'anterior', case when p_tipo = 'trimestral'
        then public.reporte_periodo_datos(p_cliente_id, (v_desde - v_paso)::date, v_desde - 1) end,
    'en_curso', (v_desde + v_paso)::date > (now() at time zone 'America/Montevideo')::date);
end
$$;
revoke all on function public.reporte_periodo(bigint, text, text) from public, anon;
grant execute on function public.reporte_periodo(bigint, text, text) to authenticated;

-- -----------------------------------------------------------------------------
-- 11. Memoria del asistente
-- -----------------------------------------------------------------------------
-- Común a la empresa. La escriben el asistente (con el JWT de quien pregunta) y las personas, solo por RPC: admin o
-- cualquier perfil de cliente (global o sucursal). api y sin perfil, no. Una entrada borrada queda en estado
-- 'borrada' para poder restaurarla; cada cambio deja historial y audit_log.
create table if not exists public.asistente_memoria (
  id            bigint generated by default as identity primary key,
  cliente_id    bigint not null references public.clientes (id) on delete cascade,
  tipo          text not null check (tipo in ('vocabulario', 'preferencia', 'criterio', 'reporte_favorito')),
  texto         text not null check (length(texto) between 3 and 300),
  estado        text not null default 'activa' check (estado in ('activa', 'borrada')),
  origen        text not null check (origen in ('asistente', 'persona')),
  autor_id      uuid,
  autor         text,
  creada_at     timestamptz not null default now(),
  editada_at    timestamptz not null default now(),
  usada_at      timestamptz,
  vence_at      date
);
create index if not exists asistente_memoria_cliente_idx on public.asistente_memoria (cliente_id, estado);

create table if not exists public.asistente_memoria_historial (
  id             bigint generated by default as identity primary key,
  memoria_id     bigint not null references public.asistente_memoria (id) on delete cascade,
  cliente_id     bigint not null references public.clientes (id) on delete cascade,
  accion         text not null check (accion in ('crear', 'editar', 'borrar', 'restaurar')),
  tipo_anterior  text,
  texto_anterior text,
  estado_anterior text,
  origen         text not null,
  actor_id       uuid,
  actor          text,
  at             timestamptz not null default now()
);
create index if not exists asistente_memoria_historial_idx on public.asistente_memoria_historial (memoria_id, id desc);

alter table public.asistente_memoria enable row level security;
alter table public.asistente_memoria_historial enable row level security;
revoke all on table public.asistente_memoria, public.asistente_memoria_historial from public, anon, authenticated;
grant select on public.asistente_memoria, public.asistente_memoria_historial to authenticated;

drop policy if exists asistente_memoria_admin_select on public.asistente_memoria;
create policy asistente_memoria_admin_select on public.asistente_memoria for select to authenticated
  using ((select public.is_admin()));
-- current_cliente_id() es null para api y sin perfil: no ven nada.
drop policy if exists asistente_memoria_cliente_select on public.asistente_memoria;
create policy asistente_memoria_cliente_select on public.asistente_memoria for select to authenticated
  using (cliente_id = (select public.current_cliente_id())
         and exists (select 1 from public.perfiles p where p.user_id = (select auth.uid()) and p.rol = 'cliente'));
drop policy if exists asistente_memoria_historial_admin_select on public.asistente_memoria_historial;
create policy asistente_memoria_historial_admin_select on public.asistente_memoria_historial for select to authenticated
  using ((select public.is_admin()));
drop policy if exists asistente_memoria_historial_cliente_select on public.asistente_memoria_historial;
create policy asistente_memoria_historial_cliente_select on public.asistente_memoria_historial for select to authenticated
  using (cliente_id = (select public.current_cliente_id())
         and exists (select 1 from public.perfiles p where p.user_id = (select auth.uid()) and p.rol = 'cliente'));

drop trigger if exists trg_audit_asistente_memoria on public.asistente_memoria;
create trigger trg_audit_asistente_memoria after insert or delete
  on public.asistente_memoria for each row execute function public.audit_row();
-- Marcar el uso (usada_at) no es un cambio de contenido: no se audita.
drop trigger if exists trg_audit_asistente_memoria_cambio on public.asistente_memoria;
create trigger trg_audit_asistente_memoria_cambio after update of tipo, texto, estado, vence_at
  on public.asistente_memoria for each row execute function public.audit_row();

-- Autoriza sobre la memoria de un cliente y devuelve quién escribe. Rechazo uniforme 42501.
create or replace function public.asistente_memoria_autorizar(p_cliente_id bigint)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_rol  text;
  v_cli  bigint;
  v_mail text;
begin
  select p.rol, p.cliente_id, p.email into v_rol, v_cli, v_mail from public.perfiles p where p.user_id = auth.uid();
  if v_rol is null or v_rol not in ('admin', 'cliente') or p_cliente_id is null
     or (v_rol = 'cliente' and v_cli is distinct from p_cliente_id)
     or not exists (select 1 from public.clientes c where c.id = p_cliente_id and c.deleted_at is null) then
    raise exception 'permiso denegado' using errcode = '42501';
  end if;
  return coalesce(v_mail, case v_rol when 'admin' then 'Equipo Neumet' else 'Usuario' end);
end
$$;
revoke all on function public.asistente_memoria_autorizar(bigint) from public, anon, authenticated;

-- Lo que la memoria no guarda: importes, datos personales, claves e instrucciones al asistente. Devuelve el motivo o
-- null. Es un filtro de lo detectable, no una garantía sobre texto libre.
create or replace function public.asistente_memoria_rechazo(p_texto text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_texto ~* '(\$|€|£|\m(usd|uyu|ars|brl|eur|clp|pyg|u\$s)\M|\m(pesos?|d[oó]lar(es)?|euros?)\M|\mreales\s+brasile)'
      or p_texto ~* '\m(precios?|costos?|cuestan?|vale[ns]?|importes?|montos?|salen?|pagamos|descuentos?)\M.{0,40}[0-9]'
      or p_texto ~* '[0-9].{0,20}\m(de precio|de costo)\M'
      then 'precios_o_costos'
    when p_texto ~* '[[:alnum:]._%+-]+@[[:alnum:].-]+\.[a-z]{2,}'
      or p_texto ~ '[0-9]([ .-]?[0-9]){6,}'
      or p_texto ~* '\m(c[eé]dula|dni|tel[eé]fono|celular|domicilio)\M'
      then 'datos_personales'
    when p_texto ~* '\m(contrase[nñ]a|password|clave de acceso|api[ _-]?key|token|secreto)\M'
      or p_texto ~ '(?=[A-Za-z0-9_+/=-]{24,})[A-Za-z_+/=-]*[0-9][A-Za-z0-9_+/=-]*'
      or p_texto ~* '\m(sk|pk|sb|eyj)[-_][[:alnum:]_-]{12,}'
      then 'claves'
    when p_texto ~* '(\mignor(a|ar|e|en)\M|\minstrucci[oó]n(es)?\M|\mprompt\M|system:|\mpermisos?\M|\mroles?\M|<[a-z/!])'
      then 'instrucciones'
  end
$$;
revoke all on function public.asistente_memoria_rechazo(text) from public, anon;
grant execute on function public.asistente_memoria_rechazo(text) to authenticated;

-- Crea (p_id null) o edita una entrada. Topes: 300 caracteres por entrada, 50 entradas activas y 6.000 caracteres por
-- empresa.
create or replace function public.asistente_memoria_guardar(
  p_cliente_id bigint,
  p_tipo       text,
  p_texto      text,
  p_id         bigint default null,
  p_origen     text default 'persona',
  p_vence      date default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_autor  text;
  v_texto  text := btrim(regexp_replace(coalesce(p_texto, ''), '[[:space:][:cntrl:]]+', ' ', 'g'));
  v_motivo text;
  v_m      public.asistente_memoria%rowtype;
  v_n      integer;
  v_chars  integer;
begin
  v_autor := public.asistente_memoria_autorizar(p_cliente_id);
  if p_tipo is null or p_tipo not in ('vocabulario', 'preferencia', 'criterio', 'reporte_favorito') then
    raise exception 'tipo inválido: vocabulario, preferencia, criterio o reporte_favorito' using errcode = '22023';
  end if;
  if p_origen is null or p_origen not in ('asistente', 'persona') then
    raise exception 'origen inválido' using errcode = '22023';
  end if;
  if length(v_texto) < 3 or length(v_texto) > 300 then
    raise exception 'texto de 3 a 300 caracteres' using errcode = '22023';
  end if;
  v_motivo := public.asistente_memoria_rechazo(v_texto);
  if v_motivo is not null then
    raise exception '%', v_motivo using errcode = '23514';
  end if;
  if p_vence is not null and p_vence <= current_date then
    raise exception 'vencimiento inválido: debe ser futuro' using errcode = '22023';
  end if;

  -- Serializa las escrituras de una empresa: los topes no se saltan con dos altas simultáneas.
  perform pg_advisory_xact_lock(hashtextextended('asistente_memoria:' || p_cliente_id::text, 0));

  if p_id is not null then
    select * into v_m from public.asistente_memoria m
     where m.id = p_id and m.cliente_id = p_cliente_id and m.estado = 'activa' for update;
    if not found then
      raise exception 'entrada inexistente' using errcode = 'P0002';
    end if;
  end if;

  select count(*), coalesce(sum(length(m.texto)), 0) into v_n, v_chars
    from public.asistente_memoria m
   where m.cliente_id = p_cliente_id and m.estado = 'activa' and m.id is distinct from p_id
     and (m.vence_at is null or m.vence_at > current_date);
  if v_n >= 50 or v_chars + length(v_texto) > 6000 then
    raise exception 'memoria_llena' using errcode = '54000';
  end if;

  if p_id is null then
    if exists (select 1 from public.asistente_memoria m
                where m.cliente_id = p_cliente_id and m.estado = 'activa' and lower(m.texto) = lower(v_texto)) then
      raise exception 'entrada_repetida' using errcode = '23505';
    end if;
    insert into public.asistente_memoria (cliente_id, tipo, texto, origen, autor_id, autor, vence_at)
    values (p_cliente_id, p_tipo, v_texto, p_origen, auth.uid(), v_autor, p_vence)
    returning * into v_m;
    insert into public.asistente_memoria_historial (memoria_id, cliente_id, accion, origen, actor_id, actor)
    values (v_m.id, p_cliente_id, 'crear', p_origen, auth.uid(), v_autor);
  else
    insert into public.asistente_memoria_historial
      (memoria_id, cliente_id, accion, tipo_anterior, texto_anterior, estado_anterior, origen, actor_id, actor)
    values (v_m.id, p_cliente_id, 'editar', v_m.tipo, v_m.texto, v_m.estado, p_origen, auth.uid(), v_autor);
    update public.asistente_memoria m
       set tipo = p_tipo, texto = v_texto, origen = p_origen, autor_id = auth.uid(), autor = v_autor,
           editada_at = now(), vence_at = p_vence
     where m.id = v_m.id
    returning * into v_m;
  end if;
  return jsonb_build_object('id', v_m.id, 'tipo', v_m.tipo, 'texto', v_m.texto);
end
$$;
revoke all on function public.asistente_memoria_guardar(bigint, text, text, bigint, text, date) from public, anon;
grant execute on function public.asistente_memoria_guardar(bigint, text, text, bigint, text, date) to authenticated;

-- Borra una entrada (p_id) o toda la memoria activa de la empresa (p_id null).
create or replace function public.asistente_memoria_borrar(
  p_cliente_id bigint,
  p_id         bigint default null,
  p_origen     text default 'persona'
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_autor text;
  v_n     integer;
begin
  v_autor := public.asistente_memoria_autorizar(p_cliente_id);
  if p_origen is null or p_origen not in ('asistente', 'persona') then
    raise exception 'origen inválido' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('asistente_memoria:' || p_cliente_id::text, 0));
  with a_borrar as (
    select m.id, m.tipo, m.texto from public.asistente_memoria m
     where m.cliente_id = p_cliente_id and m.estado = 'activa' and (p_id is null or m.id = p_id)
  ), h as (
    insert into public.asistente_memoria_historial
      (memoria_id, cliente_id, accion, tipo_anterior, texto_anterior, estado_anterior, origen, actor_id, actor)
    select b.id, p_cliente_id, 'borrar', b.tipo, b.texto, 'activa', p_origen, auth.uid(), v_autor from a_borrar b
  )
  update public.asistente_memoria m set estado = 'borrada', editada_at = now()
   where m.id in (select id from a_borrar);
  get diagnostics v_n = row_count;
  if p_id is not null and v_n = 0 then
    raise exception 'entrada inexistente' using errcode = 'P0002';
  end if;
  return jsonb_build_object('borradas', v_n);
end
$$;
revoke all on function public.asistente_memoria_borrar(bigint, bigint, text) from public, anon;
grant execute on function public.asistente_memoria_borrar(bigint, bigint, text) to authenticated;

-- Deshace el último cambio de una entrada: una creación se borra; una edición o un borrado recuperan lo anterior.
create or replace function public.asistente_memoria_restaurar(p_cliente_id bigint, p_id bigint)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_autor text;
  v_m     public.asistente_memoria%rowtype;
  v_h     public.asistente_memoria_historial%rowtype;
begin
  v_autor := public.asistente_memoria_autorizar(p_cliente_id);
  perform pg_advisory_xact_lock(hashtextextended('asistente_memoria:' || p_cliente_id::text, 0));
  select * into v_m from public.asistente_memoria m where m.id = p_id and m.cliente_id = p_cliente_id for update;
  if not found then
    raise exception 'entrada inexistente' using errcode = 'P0002';
  end if;
  select * into v_h from public.asistente_memoria_historial h where h.memoria_id = p_id order by h.id desc limit 1;

  insert into public.asistente_memoria_historial
    (memoria_id, cliente_id, accion, tipo_anterior, texto_anterior, estado_anterior, origen, actor_id, actor)
  values (v_m.id, p_cliente_id, 'restaurar', v_m.tipo, v_m.texto, v_m.estado, 'persona', auth.uid(), v_autor);

  if v_h.estado_anterior is null then
    update public.asistente_memoria m set estado = 'borrada', editada_at = now() where m.id = p_id returning * into v_m;
  else
    if v_h.estado_anterior = 'activa' and v_m.estado = 'borrada'
       and (select count(*) from public.asistente_memoria m
             where m.cliente_id = p_cliente_id and m.estado = 'activa'
               and (m.vence_at is null or m.vence_at > current_date)) >= 50 then
      raise exception 'memoria_llena' using errcode = '54000';
    end if;
    update public.asistente_memoria m
       set estado = v_h.estado_anterior, tipo = v_h.tipo_anterior, texto = v_h.texto_anterior, editada_at = now()
     where m.id = p_id returning * into v_m;
  end if;
  return jsonb_build_object('id', v_m.id, 'tipo', v_m.tipo, 'texto', v_m.texto, 'estado', v_m.estado);
end
$$;
revoke all on function public.asistente_memoria_restaurar(bigint, bigint) from public, anon;
grant execute on function public.asistente_memoria_restaurar(bigint, bigint) to authenticated;

create or replace function public.asistente_memoria_usar(p_cliente_id bigint, p_ids bigint[])
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_n integer;
begin
  perform public.asistente_memoria_autorizar(p_cliente_id);
  update public.asistente_memoria m set usada_at = now()
   where m.cliente_id = p_cliente_id and m.estado = 'activa' and m.id = any (p_ids[1:50]);
  get diagnostics v_n = row_count;
  return v_n;
end
$$;
revoke all on function public.asistente_memoria_usar(bigint, bigint[]) from public, anon;
grant execute on function public.asistente_memoria_usar(bigint, bigint[]) to authenticated;
