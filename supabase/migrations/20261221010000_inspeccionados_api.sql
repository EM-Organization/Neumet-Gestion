-- =============================================================================
-- NEUMET · Vehículos inspeccionados en el mes (web y API) y búsqueda por matrícula o número de coche
-- =============================================================================
-- Requiere 20261122000000 (api_obtener_montaje), 20261126020000 (api_guardar_montaje) y 20261221000000.
-- Sin begin/commit; idempotente.
--
-- 1. La app escribe en «patente» lo que tipea el operario, aunque sea un número de coche, y en la web el dato
--    obligatorio es el número. Antes solo se buscaba por matrícula: un coche cargado por número no se asociaba y el
--    guardado creaba un duplicado. Ahora se busca por matrícula y, si no hay, por número (api_guardar_montaje y
--    api_obtener_montaje, que además devuelve tipo_ruedas; el resto es igual al de las migraciones citadas).
-- 2. vehiculos_inspeccionados: un coche por fila en el mes (hora de Montevideo). Una inspección = un día con
--    mediciones no invalidadas; mm_minimo = huella mínima de la última inspección. SECURITY INVOKER: la web pasa por
--    RLS; la API la llama con service_role y el cliente sale del perfil de la cuenta, nunca del pedido.
-- =============================================================================

create or replace function public.api_vehiculo_por_identificador(p_cliente_id bigint, p_texto text)
returns bigint
language sql
stable
set search_path = ''
as $$
  select v.id from public.vehiculos v
   where v.cliente_id = p_cliente_id and v.deleted_at is null
     and (v.patente_norm = public.normalizar_patente(p_texto)
          or public.normalizar_patente(v.numero) = public.normalizar_patente(p_texto))
   order by (v.patente_norm = public.normalizar_patente(p_texto)) desc nulls last, v.id
   limit 1
$$;
revoke all on function public.api_vehiculo_por_identificador(bigint, text) from public, anon, authenticated;
grant execute on function public.api_vehiculo_por_identificador(bigint, text) to service_role;

create or replace function public.vehiculos_inspeccionados(
  p_cliente_id  bigint,
  p_mes         text    default null,
  p_pagina      integer default 1,
  p_por_pagina  integer default 50,
  p_sucursal_id bigint  default null
)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  with m as (
    select coalesce(p_mes, to_char(now() at time zone 'America/Montevideo', 'YYYY-MM')) as mes
  ),
  rango as (
    select mes, (mes || '-01')::date::timestamp at time zone 'America/Montevideo' as desde,
           ((mes || '-01')::date + interval '1 month') at time zone 'America/Montevideo' as hasta
      from m
  ),
  med as (
    select x.vehiculo_id, x.posicion, x.created_at, least(x.mm1, x.mm2, x.mm3) as mm,
           (x.created_at at time zone 'America/Montevideo')::date as dia
      from public.mediciones x, rango r
     where x.cliente_id = p_cliente_id and x.vehiculo_id is not null and x.calidad <> 'invalidada'
       and x.created_at >= r.desde and x.created_at < r.hasta
  ),
  res as (
    select med.vehiculo_id, max(med.created_at) as ultima, count(distinct med.dia) as cantidad, max(med.dia) as ultimo_dia
      from med group by med.vehiculo_id
  ),
  f as (
    select v.id, v.numero, v.patente, v.distribucion, s.nombre as sucursal, res.ultima, res.cantidad, res.ultimo_dia
      from res
      join public.vehiculos v on v.id = res.vehiculo_id and v.cliente_id = p_cliente_id and v.deleted_at is null
      left join public.sucursales s on s.id = v.sucursal_id
     where p_sucursal_id is null or v.sucursal_id = p_sucursal_id
  ),
  pag as (
    select * from f order by ultima desc, id
     limit least(greatest(coalesce(p_por_pagina, 50), 1), 200)
    offset (greatest(coalesce(p_pagina, 1), 1) - 1)::bigint * least(greatest(coalesce(p_por_pagina, 50), 1), 200)
  )
  select jsonb_build_object(
    'mes', (select mes from m),
    'total_vehiculos', (select count(*) from f),
    'pagina', greatest(coalesce(p_pagina, 1), 1),
    'por_pagina', least(greatest(coalesce(p_por_pagina, 50), 1), 200),
    'vehiculos', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', pag.id::text,
               'numero_coche', pag.numero,
               'matricula', pag.patente,
               'configuracion', pag.distribucion,
               'sucursal', pag.sucursal,
               'ultima_inspeccion',
                 to_char(pag.ultima at time zone 'America/Montevideo', 'YYYY-MM-DD"T"HH24:MI:SS')
                 || to_char((pag.ultima at time zone 'America/Montevideo') - (pag.ultima at time zone 'UTC'), 'HH24:MI'),
               'cantidad_inspecciones', pag.cantidad,
               'mm_minimo', (select min(u.mm) from (
                   select distinct on (med.posicion) med.mm from med
                    where med.vehiculo_id = pag.id and med.dia = pag.ultimo_dia
                    order by med.posicion, med.created_at desc) u))
             order by pag.ultima desc, pag.id)
        from pag), '[]'::jsonb))
$$;
revoke all on function public.vehiculos_inspeccionados(bigint, text, integer, integer, bigint) from public, anon;
grant execute on function public.vehiculos_inspeccionados(bigint, text, integer, integer, bigint) to authenticated, service_role;

create or replace function public.api_obtener_montaje(
  p_cliente_id bigint, p_matricula text, p_numero text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_veh public.vehiculos%rowtype;
  v_mat text := public.normalizar_patente(p_matricula);
  v_num text := nullif(btrim(coalesce(p_numero, '')), '');
  v_data jsonb;
begin
  -- El cliente sale SIEMPRE del parámetro (perfil), nunca del cuerpo.
  select * into v_veh
    from public.vehiculos v
   where v.cliente_id = p_cliente_id
     and v.id = case when v_mat is not null then public.api_vehiculo_por_identificador(p_cliente_id, v_mat)
                     else (select n.id from public.vehiculos n
                            where n.cliente_id = p_cliente_id and n.numero = v_num limit 1) end;

  if not found then
    return jsonb_build_object('encontrado', false, 'matricula', '', 'numero', '', 'data', '[]'::jsonb);
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'idneumatico', n.idneumatico, 'codigo', coalesce(n.codigo, ''),
           'posicion', n.posicion, 'auxilio', n.auxilio,
           'mm1', m.mm1, 'mm2', m.mm2, 'mm3', m.mm3) order by n.posicion), '[]'::jsonb)
    into v_data
    from public.neumaticos n
    left join lateral (
      select h.mm1, h.mm2, h.mm3
        from public.v_mediciones_neumatico h
       where h.neumatico_id = n.id and h.cliente_id = p_cliente_id
       order by h.created_at desc, h.medicion_id desc
       limit 1
    ) m on true
   where n.vehiculo_id = v_veh.id and n.idneumatico is not null and n.estado = 'montado';

  return jsonb_build_object('encontrado', true, 'vehiculo_id', v_veh.id,
    'matricula', coalesce(v_veh.patente_norm, ''), 'numero', coalesce(v_veh.numero, ''),
    'distribucion', coalesce(v_veh.distribucion, ''),
    'tipo_ruedas', v_veh.tipo_ruedas,
    'data', v_data);
end
$$;

revoke all on function public.api_obtener_montaje(bigint, text, text) from public, anon, authenticated;
grant execute on function public.api_obtener_montaje(bigint, text, text) to service_role;

create or replace function public.api_guardar_montaje(
  p_cliente_id bigint, p_cuenta uuid, p_patente text, p_montajes jsonb,
  p_sesion uuid, p_clave text, p_hash text, p_distribucion text default null,
  p_odometro_km integer default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_prev   public.api_idempotencia%rowtype;
  v_veh_id bigint;
  v_item   jsonb;
  v_n      public.neumaticos%rowtype;
  v_res    jsonb := '[]'::jsonb;
  v_pos    smallint;
  v_ok     boolean;
  v_motivo text;
  v_tiene  boolean;
  v_out    jsonb;
  v_alta   boolean := false;   -- esta request crea el vehículo
  v_ncre   integer := 0;       -- neumáticos creados por esta request
  v_tipo   smallint;
  v_pat    text := public.normalizar_patente(p_patente);
  v_nvalid integer;
  v_dist     text := nullif(btrim(coalesce(p_distribucion, '')), '');
  v_ruedas   smallint := public.distribucion_ruedas(nullif(btrim(coalesce(p_distribucion, '')), ''));
  v_max      smallint;          -- posición máxima que admite un vehículo nuevo
  v_veh_tipo smallint;
  v_veh_dist text;
  v_conf     boolean := false;  -- la distribución informada no es compatible con la del vehículo
begin
  if jsonb_typeof(p_montajes) is distinct from 'array' then
    raise exception 'p_montajes debe ser un array';
  end if;
  -- El handler ya valida contra el catálogo; esto cubre una llamada directa con un código ajeno.
  if v_dist is not null and v_ruedas is null then
    raise exception 'distribución inválida' using errcode = '22023';
  end if;
  v_max := coalesce(v_ruedas, 16);   -- sin distribución, el rango de siempre (1..16)

  delete from public.api_idempotencia where created_at < now() - interval '24 hours';

  -- Serializa reintentos concurrentes de la misma clave.
  perform pg_advisory_xact_lock(hashtextextended(p_cuenta::text || '|' || p_clave, 0));

  select * into v_prev from public.api_idempotencia where cuenta = p_cuenta and clave = p_clave;
  if found then
    if left(p_clave, 2) = 'h:' and v_prev.created_at < now() - interval '10 minutes' then
      delete from public.api_idempotencia where cuenta = p_cuenta and clave = p_clave;
    elsif v_prev.respuesta->>'hash' is distinct from p_hash then
      return jsonb_build_object('estado', 'conflicto', 'replay', false, 'resultados', '[]'::jsonb);
    else
      return (v_prev.respuesta->'resp') || jsonb_build_object('replay', true);
    end if;
  end if;

  -- Odómetro obligatorio por cliente (RN-12): se valida antes de tocar nada; el handler lo prevalida (422 'odometro').
  if p_odometro_km is not null and p_odometro_km < 0 then
    raise exception 'odómetro negativo' using errcode = '23514';
  end if;
  perform public.odometro_obligatorio_api_validar(p_cliente_id, p_odometro_km);

  select v.id, v.tipo_ruedas, v.distribucion into v_veh_id, v_veh_tipo, v_veh_dist
    from public.vehiculos v
   where v.id = public.api_vehiculo_por_identificador(p_cliente_id, v_pat)
   for update;   -- serializa la adopción: dos requests con claves distintas no se pisan la distribución

  if v_veh_id is not null and v_dist is not null then
    -- Vehículo existente: la distribución informada debe ser la suya; si no tiene, solo se adopta una compatible con su tipo.
    if v_veh_dist is not null then
      v_conf := v_veh_dist is distinct from v_dist;
    else
      v_conf := (case when v_ruedas <= 10 then 10 else 16 end) is distinct from v_veh_tipo;
      if not v_conf then
        update public.vehiculos set distribucion = v_dist where id = v_veh_id;
      end if;
    end if;
  end if;

  if v_veh_id is null and v_pat is not null then
    -- Posiciones que justifican crear el coche: 1..max (16 sin distribución) o 99, sin rechazo previo y con las tres lecturas.
    select count(*) into v_nvalid
      from jsonb_array_elements(p_montajes) e
     where not (e ? 'rechazar' and e->>'rechazar' is not null)
       and ((e->>'posicion')::int between 1 and v_max or (e->>'posicion')::int = 99)
       and (e->>'mm1') is not null and (e->>'mm2') is not null and (e->>'mm3') is not null;
    if v_nvalid > 0 then
      -- Serializa altas simultáneas de la misma patente; el orden de locks (clave, patente) es fijo.
      perform pg_advisory_xact_lock(hashtextextended('alta|' || p_cliente_id::text || '|' || v_pat, 0));
      v_veh_id := public.api_vehiculo_por_identificador(p_cliente_id, v_pat);
      if v_veh_id is null then
        -- Con distribución el tipo se deriva de ella; sin ella, de las posiciones recibidas.
        select case when v_ruedas is not null then (case when v_ruedas <= 10 then 10 else 16 end)
                    when exists (select 1 from jsonb_array_elements(p_montajes) e
                                  where (e->>'posicion')::int between 11 and 16) then 16
                    else 10 end
          into v_tipo;
        insert into public.vehiculos (cliente_id, nombre, patente, tipo_ruedas, distribucion)
        values (p_cliente_id, v_pat, v_pat, v_tipo, v_dist)
        on conflict (cliente_id, patente_norm) where patente_norm is not null do nothing
        returning id into v_veh_id;
        v_alta := v_veh_id is not null;
        if v_veh_id is null then   -- defensa: otro commit ganó la carrera pese al lock
          select v.id into v_veh_id from public.vehiculos v
           where v.cliente_id = p_cliente_id and v.patente_norm = v_pat;
        end if;
      end if;
    end if;
  end if;

  if v_veh_id is null then
    -- Mismo resultado para "inexistente" y "de otro cliente" (y para nada válido que crear).
    for v_item in select * from jsonb_array_elements(p_montajes) loop
      v_res := v_res || jsonb_build_object('posicion', (v_item->>'posicion')::int,
                                           'guardado', false, 'motivo', 'vehiculo');
    end loop;
    return jsonb_build_object('estado', 'no_encontrado', 'replay', false, 'resultados', v_res);
  end if;

  -- Mismo montaje visible que api_obtener_montaje: montados con idneumatico.
  select exists (select 1 from public.neumaticos n
                  where n.vehiculo_id = v_veh_id and n.cliente_id = p_cliente_id
                    and n.idneumatico is not null and n.estado = 'montado')
    into v_tiene;
  if v_alta then v_tiene := true; end if;

  for v_item in select * from jsonb_array_elements(p_montajes) loop
    v_pos := (v_item->>'posicion')::smallint;
    v_ok := false; v_motivo := null;
    begin   -- subtransacción (savepoint) por posición
      if v_conf then
        v_motivo := 'distribucion';     -- la numeración informada no es la del vehículo: no se guarda nada
      elsif not v_tiene then
        v_motivo := 'sin_neumaticos';   -- el coche no tiene neumáticos cargados: nada que guardar
      elsif v_item ? 'rechazar' and v_item->>'rechazar' is not null then
        v_motivo := v_item->>'rechazar';
      elsif v_alta then
        -- Coche recién creado: el neumático se crea junto con su medición (mismo savepoint).
        if (v_item->>'mm1') is null and (v_item->>'mm2') is null and (v_item->>'mm3') is null then
          if v_pos = 99 then v_ok := true; else v_motivo := 'sin_medicion'; end if;   -- auxilio sin medir: ni se crea
        elsif (v_item->>'mm1') is null or (v_item->>'mm2') is null or (v_item->>'mm3') is null then
          v_motivo := 'incompleta';
        elsif not (v_pos between 1 and v_max or v_pos = 99) then
          v_motivo := 'posicion';
        else
          insert into public.neumaticos (vehiculo_id, cliente_id, posicion, idneumatico, auxilio)
          values (v_veh_id, p_cliente_id, v_pos, 'API-' || v_veh_id::text || '-P' || v_pos::text, v_pos = 99)
          returning * into v_n;
          insert into public.mediciones
            (vehiculo_id, cliente_id, device_id, patente_raw, numero_raw, posicion,
             mm1, mm2, mm3, promedio, idneumatico, sesion_id, odometro_km)
          values
            (v_veh_id, p_cliente_id, 'api:' || p_cuenta::text, p_patente, '', v_pos,
             (v_item->>'mm1')::numeric, (v_item->>'mm2')::numeric, (v_item->>'mm3')::numeric,
             0, v_n.idneumatico, p_sesion, p_odometro_km);
          v_ok := true;
          v_ncre := v_ncre + 1;
        end if;
      else
        select * into v_n from public.neumaticos
         where vehiculo_id = v_veh_id and cliente_id = p_cliente_id and posicion = v_pos
           and idneumatico is not null and estado = 'montado';   -- mismo montaje visible que api_obtener_montaje
        if not found then
          v_motivo := 'posicion';
        elsif (v_item->>'mm1') is null and (v_item->>'mm2') is null and (v_item->>'mm3') is null then
          if v_n.auxilio then
            v_ok := true;            -- auxilio sin medir: nada que persistir, no es error ni cero
          else
            v_motivo := 'sin_medicion';
          end if;
        elsif (v_item->>'mm1') is null or (v_item->>'mm2') is null or (v_item->>'mm3') is null then
          v_motivo := 'incompleta';
        else
          insert into public.mediciones
            (vehiculo_id, cliente_id, device_id, patente_raw, numero_raw, posicion,
             mm1, mm2, mm3, promedio, idneumatico, sesion_id, odometro_km)
          values
            (v_veh_id, p_cliente_id, 'api:' || p_cuenta::text, p_patente, '', v_pos,
             (v_item->>'mm1')::numeric, (v_item->>'mm2')::numeric, (v_item->>'mm3')::numeric,
             0, v_n.idneumatico, p_sesion, p_odometro_km);   -- promedio lo recalcula el trigger
          v_ok := true;
        end if;
      end if;
    exception when others then
      v_ok := false; v_motivo := 'error';
    end;
    v_res := v_res || jsonb_build_object('posicion', v_pos, 'guardado', v_ok, 'motivo', v_motivo);
  end loop;

  if v_alta and v_ncre = 0 then
    -- Ninguna posición llegó a guardarse (fallo inesperado en todas): no queda un coche vacío.
    delete from public.vehiculos where id = v_veh_id;
    v_res := '[]'::jsonb;
    for v_item in select * from jsonb_array_elements(p_montajes) loop
      v_res := v_res || jsonb_build_object('posicion', (v_item->>'posicion')::int,
                                           'guardado', false, 'motivo', 'vehiculo');
    end loop;
    return jsonb_build_object('estado', 'no_encontrado', 'replay', false, 'resultados', v_res);
  end if;

  -- Odómetro del vehículo: solo sube. No se toca si la distribución no era la del vehículo (no se guardó nada).
  if p_odometro_km is not null and not v_conf then
    update public.vehiculos set odometro_km = p_odometro_km, odometro_actualizado_at = now()
     where id = v_veh_id and (odometro_km is null or odometro_km < p_odometro_km);
  end if;

  v_out := jsonb_build_object('estado', 'ok', 'replay', false, 'vehiculo_id', v_veh_id, 'resultados', v_res)
           || case when v_alta then jsonb_build_object('creado', true, 'neumaticos_creados', v_ncre) else '{}'::jsonb end;
  insert into public.api_idempotencia (cuenta, clave, respuesta)
  values (p_cuenta, p_clave, jsonb_build_object('hash', p_hash, 'resp', v_out));
  return v_out;
end
$$;

revoke all on function public.api_guardar_montaje(bigint, uuid, text, jsonb, uuid, text, text, text, integer)
  from public, anon, authenticated;
grant execute on function public.api_guardar_montaje(bigint, uuid, text, jsonb, uuid, text, text, text, integer) to service_role;
