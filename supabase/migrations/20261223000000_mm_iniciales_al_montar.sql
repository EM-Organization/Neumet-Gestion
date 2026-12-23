-- Profundidad inicial al montar o cambiar por un neumático nuevo ingresado a mano: clave opcional
-- 'profundidad_inicial_mm' en p_nuevo de neumatico_montar y neumatico_cambiar. Sin ella no hay proyección de vida.
-- Mismos cuerpos que 20261126100000 más esa clave; firmas y permisos no cambian. No modifica datos.
-- Compatible con el panel anterior (no envía la clave). Aplicar antes de fusionar el front que la envía.

create or replace function public.neumatico_montar(
  p_vehiculo_id  bigint,
  p_posicion     smallint,
  p_cubierta_id  bigint  default null,
  p_nuevo        jsonb   default null,
  p_odometro_km  integer default null,
  p_notas        text    default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_aut     record;
  v_veh     public.vehiculos%rowtype;
  v_cub     public.neumaticos%rowtype;
  v_notas   text := nullif(btrim(coalesce(p_notas, '')), '');
  v_max     smallint;
  v_marca   text;
  v_modelo  text;
  v_codigo  text;
  v_quema   text;
  v_km_prev integer := 0;
  v_fecha_c date;
  v_precio  numeric(12,2);
  v_vida    smallint := 0;
  v_mm      numeric(4,1);
  v_idn     text;
  v_id      bigint;
  v_cond    text;
  v_suc_org text;
  v_ev      bigint;
  v_odo_veh integer;
  v_aux     boolean := (p_posicion = 99);
  v_txt     text;
  v_k       text;
begin
  select * into v_aut from public.neumatico_autorizar_vehiculo(p_vehiculo_id);
  -- Odómetro obligatorio por cliente (RN-12): la base decide, no solo el handler de la API.
  perform public.odometro_obligatorio_validar(v_aut.cliente_id, p_odometro_km);

  if p_posicion is null then
    raise exception 'parámetros obligatorios' using errcode = '22004';
  end if;
  if p_posicion not between 1 and 99 then
    raise exception 'posición fuera de rango (1-99)' using errcode = '23514';
  end if;
  if (p_cubierta_id is not null)::int + (p_nuevo is not null)::int <> 1 then
    raise exception 'indicar el neumático a montar: cubierta del stock o ingresado (uno solo)' using errcode = '22023';
  end if;
  if v_notas is not null and length(v_notas) > 200 then
    raise exception 'notas demasiado largas (máx. 200)' using errcode = '22023';
  end if;
  if p_odometro_km is not null and p_odometro_km < 0 then
    raise exception 'odómetro negativo' using errcode = '23514';
  end if;

  -- El vehículo ya está bloqueado: la lectura de su odómetro y de sus neumáticos es estable.
  select * into v_veh from public.vehiculos v where v.id = p_vehiculo_id;
  if p_odometro_km is not null and v_veh.odometro_km is not null and p_odometro_km < v_veh.odometro_km then
    raise exception 'el odómetro del vehículo no puede ser menor al actual (% km)', v_veh.odometro_km
      using errcode = '23514';
  end if;

  -- Posición esperada: igual que el diagrama del panel (tipo 10 pasa a 16 si hay un neumático montado en 11..98).
  if p_posicion < 99 then
    v_max := case when v_veh.tipo_ruedas = 16 or exists (
                       select 1 from public.neumaticos n
                        where n.vehiculo_id = p_vehiculo_id and n.estado = 'montado' and n.posicion between 11 and 98)
                  then 16 else 10 end;
    if p_posicion > v_max then
      raise exception 'la posición % no existe en un vehículo de % ruedas (posiciones 1-% y auxilio 99)',
        p_posicion, v_max, v_max using errcode = '23514';
    end if;
  end if;

  -- Posición libre (cualquier fila ocupa la posición: unique vehiculo_id+posicion).
  if exists (select 1 from public.neumaticos n where n.vehiculo_id = p_vehiculo_id and n.posicion = p_posicion) then
    raise exception 'la posición % ya tiene un neumático', p_posicion using errcode = '55000';
  end if;
  if v_aux and exists (select 1 from public.neumaticos n where n.vehiculo_id = p_vehiculo_id and n.auxilio) then
    raise exception 'el vehículo ya tiene un neumático de auxilio' using errcode = '55000';
  end if;

  if p_cubierta_id is not null then
    -- Cubierta individual del stock: solo admin o perfil global, y del MISMO cliente que el vehículo.
    if not v_aut.es_global then
      raise exception 'el stock lo gestiona el perfil global: ingresar el neumático a mano' using errcode = '42501';
    end if;
    select * into v_cub from public.neumaticos n
     where n.id = p_cubierta_id and n.cliente_id = v_aut.cliente_id
       and n.vehiculo_id is null and n.estado = 'almacenado' for update;
    if not found then
      -- Inexistente, de otro cliente o ya montada: el mismo mensaje.
      raise exception 'cubierta del stock inexistente o ya montada' using errcode = 'P0002';
    end if;
    v_marca := v_cub.marca; v_modelo := v_cub.modelo; v_quema := v_cub.numero_quema;
    v_km_prev := v_cub.km_previos; v_precio := v_cub.precio_unidad; v_idn := v_cub.idneumatico;
    v_id := v_cub.id;
    if v_cub.sucursal_id is not null then
      select s.nombre into v_suc_org from public.sucursales s where s.id = v_cub.sucursal_id;
    end if;
  else
    if jsonb_typeof(p_nuevo) <> 'object' then
      raise exception 'datos del neumático inválidos' using errcode = '22023';
    end if;
    for v_k in select jsonb_object_keys(p_nuevo) loop
      if v_k not in ('marca', 'modelo', 'codigo', 'numero_quema', 'km_previos', 'fecha_compra', 'precio', 'vida',
                     'profundidad_inicial_mm') then
        raise exception 'campo desconocido: %', v_k using errcode = '22023';
      end if;
    end loop;
    v_marca  := nullif(btrim(coalesce(p_nuevo ->> 'marca', '')), '');
    v_modelo := nullif(btrim(coalesce(p_nuevo ->> 'modelo', '')), '');
    v_codigo := nullif(btrim(coalesce(p_nuevo ->> 'codigo', '')), '');
    v_quema  := nullif(btrim(coalesce(p_nuevo ->> 'numero_quema', '')), '');
    if v_marca is null then
      raise exception 'indicar la marca del neumático' using errcode = '22023';
    end if;
    if length(v_marca) > 60 or length(coalesce(v_modelo, '')) > 60 or length(coalesce(v_codigo, '')) > 60 then
      raise exception 'marca, modelo o código demasiado largos (máx. 60)' using errcode = '22023';
    end if;
    if v_quema is not null and length(v_quema) > 40 then
      raise exception 'número de quema demasiado largo (máx. 40)' using errcode = '22023';
    end if;
    if v_quema is not null and exists (
         select 1 from public.neumaticos n
          where n.cliente_id = v_aut.cliente_id and lower(n.numero_quema) = lower(v_quema)) then
      raise exception 'el número de quema ya está registrado en otro neumático' using errcode = '23505';
    end if;
    if p_nuevo ? 'km_previos' and jsonb_typeof(p_nuevo -> 'km_previos') not in ('number', 'null') then
      raise exception 'km previos inválidos' using errcode = '22023';
    end if;
    if jsonb_typeof(p_nuevo -> 'km_previos') = 'number' then
      v_txt := p_nuevo ->> 'km_previos';
      if v_txt::numeric < 0 or v_txt::numeric > 999999999 or v_txt::numeric <> trunc(v_txt::numeric) then
        raise exception 'km previos fuera de rango (0 a 999999999)' using errcode = '23514';
      end if;
      v_km_prev := v_txt::integer;
    end if;
    if p_nuevo ? 'fecha_compra' and jsonb_typeof(p_nuevo -> 'fecha_compra') not in ('string', 'null') then
      raise exception 'fecha de compra inválida' using errcode = '22023';
    end if;
    v_fecha_c := nullif(btrim(coalesce(p_nuevo ->> 'fecha_compra', '')), '')::date;
    if v_fecha_c > current_date + 1 then
      raise exception 'la fecha de compra no puede ser futura' using errcode = '23514';
    end if;
    if p_nuevo ? 'precio' and jsonb_typeof(p_nuevo -> 'precio') not in ('number', 'null') then
      raise exception 'precio inválido' using errcode = '22023';
    end if;
    if jsonb_typeof(p_nuevo -> 'precio') = 'number' then
      v_txt := p_nuevo ->> 'precio';
      if v_txt::numeric < 0 or v_txt::numeric >= 10000000000 then
        raise exception 'precio fuera de rango' using errcode = '23514';
      end if;
      v_precio := round(v_txt::numeric, 2);
    end if;
    if p_nuevo ? 'vida' and jsonb_typeof(p_nuevo -> 'vida') not in ('number', 'null') then
      raise exception 'vida inválida' using errcode = '22023';
    end if;
    if jsonb_typeof(p_nuevo -> 'vida') = 'number' then
      v_txt := p_nuevo ->> 'vida';
      if v_txt::numeric < 0 or v_txt::numeric <> trunc(v_txt::numeric) then
        raise exception 'vida inválida: entero no negativo' using errcode = '23514';
      end if;
      v_vida := v_txt::smallint;
    end if;
    -- Profundidad inicial: mismas reglas que la compra (0,1 a 30 mm).
    if p_nuevo ? 'profundidad_inicial_mm' and jsonb_typeof(p_nuevo -> 'profundidad_inicial_mm') not in ('number', 'null') then
      raise exception 'mm iniciales inválidos' using errcode = '22023';
    end if;
    perform public.stock_compra_validar(jsonb_build_object('profundidad_inicial_mm', p_nuevo -> 'profundidad_inicial_mm'));
    v_mm := round((p_nuevo ->> 'profundidad_inicial_mm')::numeric, 1);
  end if;

  -- Monta
  if p_cubierta_id is not null then
    update public.neumaticos
       set vehiculo_id = p_vehiculo_id, posicion = p_posicion, sucursal_id = null,
           estado = 'montado', auxilio = v_aux
     where id = v_cub.id
    returning condicion into v_cond;                 -- el trigger pasó «nuevo» a «usado»
  else
    loop
      v_idn := 'CN-' || p_vehiculo_id || '-' || p_posicion || '-'
               || substr(md5(clock_timestamp()::text || random()::text), 1, 8);
      exit when not exists (select 1 from public.neumaticos n where n.idneumatico = v_idn);
    end loop;
    insert into public.neumaticos
      (vehiculo_id, cliente_id, posicion, marca, modelo, fecha_compra, precio_unidad,
       idneumatico, codigo, auxilio, vida, estado, numero_quema, km_previos, condicion,
       profundidad_inicial_mm)
    values
      (p_vehiculo_id, v_aut.cliente_id, p_posicion, v_marca, v_modelo, v_fecha_c, v_precio,
       v_idn, v_codigo, v_aux, v_vida, 'montado', v_quema, v_km_prev,
       case when v_vida > 0 then 'recauchutado' else 'usado' end, v_mm)
    returning id, condicion into v_id, v_cond;
  end if;

  insert into public.eventos_neumatico
    (cliente_id, vehiculo_id, neumatico_id, idneumatico, tipo, posicion_destino, odometro_km, costo,
     sucursal_origen_id, notas, created_by)
  values (v_aut.cliente_id, p_vehiculo_id, v_id, v_idn, 'montaje', p_posicion, p_odometro_km,
          -- El costo de compra se imputa una sola vez: al ingresarlo o en el primer montaje de la cubierta («nuevo»).
          case when p_cubierta_id is null or v_cub.condicion = 'nuevo' then v_precio end,
          case when p_cubierta_id is not null then v_cub.sucursal_id end,
          'Montaje en posición libre'
            || coalesce(' · quema ' || v_quema, '')
            || case when v_km_prev > 0 then ' · ' || v_km_prev || ' km previos' else '' end
            || case when p_cubierta_id is not null
                    then ' · cubierta del stock (' || coalesce(v_suc_org, 'sin sucursal') || ')' else '' end
            || coalesce(': ' || v_notas, ''),
          auth.uid())
  returning id into v_ev;

  -- Odómetro del vehículo: solo sube
  if p_odometro_km is not null then
    update public.vehiculos
       set odometro_km = p_odometro_km, odometro_actualizado_at = now()
     where id = p_vehiculo_id and (odometro_km is null or odometro_km < p_odometro_km);
  end if;
  select odometro_km into v_odo_veh from public.vehiculos where id = p_vehiculo_id;

  return jsonb_build_object(
    'vehiculo_id', p_vehiculo_id,
    'posicion', p_posicion,
    'auxilio', v_aux,
    'neumatico_id', v_id,
    'idneumatico', v_idn,
    'numero_quema', v_quema,
    'km_previos', v_km_prev,
    'condicion', v_cond,
    'cubierta_id', p_cubierta_id,
    'odometro_km', v_odo_veh,
    'evento_id', v_ev);
end
$$;

create or replace function public.neumatico_cambiar(
  p_vehiculo_id    bigint,
  p_posicion       smallint,
  p_destino_viejo  text,
  p_motivo         text,
  p_odometro_km    integer default null,
  p_stock_id       bigint default null,
  p_nuevo          jsonb default null,
  p_numero_quema   text default null,
  p_km_previos     integer default 0,
  p_cubierta_id    bigint default null,
  p_devolver_stock boolean default false,
  p_sucursal_stock bigint default null,
  p_quema_viejo    text default null,
  p_motivo_codigo  text default null,
  p_motivo_texto   text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_aut      record;
  v_viejo    public.neumaticos%rowtype;
  v_stock    public.stock_neumaticos%rowtype;
  v_cub      public.neumaticos%rowtype;
  v_motivo   text;   -- etiqueta o texto del catálogo (historial y reporte de bajas)
  v_mcod     text := nullif(btrim(coalesce(p_motivo_codigo, '')), '');
  v_mtxt     text := nullif(btrim(coalesce(p_motivo_texto, '')), '');
  v_quema    text := nullif(btrim(coalesce(p_numero_quema, '')), '');
  v_quema_v  text;
  v_km_prev  integer := coalesce(p_km_previos, 0);
  v_marca    text;
  v_modelo   text;
  v_codigo   text;
  v_precio   numeric(12,2);
  v_vida_n   smallint := 0;
  v_mm       numeric(4,1);
  v_fecha_c  date;
  v_park     smallint;
  v_idn      text;
  v_nuevo_id bigint;
  v_estado_v text;
  v_ev_ids   bigint[] := '{}';
  v_ev       bigint;
  v_odo_act  integer;
  v_odo_veh  integer;
  v_txt      text;
  v_suc_dest text;
  v_suc_orig text;
  v_a_stock  boolean := coalesce(p_devolver_stock, false);
  v_cond_nv  text;
begin
  select * into v_aut from public.neumatico_autorizar_vehiculo(p_vehiculo_id);

  if p_posicion is null or p_destino_viejo is null then
    raise exception 'parámetros obligatorios' using errcode = '22004';
  end if;
  if p_posicion not between 1 and 99 then
    raise exception 'posición fuera de rango (1-99)' using errcode = '23514';
  end if;
  if p_destino_viejo not in ('baja', 'reencauche', 'reparacion', 'almacenado') then
    raise exception 'destino del neumático viejo inválido' using errcode = '22023';
  end if;
  -- Motivo obligatorio (RN-14, CA-14): la baja usa el catálogo de baja; el resto, solo «otro» (sin taxonomía confirmada).
  v_motivo := public.motivo_movimiento_validar(v_aut.cliente_id,
    case when p_destino_viejo = 'baja' then 'baja' else 'cambio' end, v_mcod, v_mtxt);
  if p_odometro_km is not null and p_odometro_km < 0 then
    raise exception 'odómetro negativo' using errcode = '23514';
  end if;
  -- Odómetro obligatorio por cliente (RN-12): la base decide, no solo el handler.
  perform public.odometro_obligatorio_validar(v_aut.cliente_id, p_odometro_km);
  -- El odómetro del vehículo: si se informa, no puede bajar.
  -- El vehículo ya quedó bloqueado por neumatico_autorizar_vehiculo.
  if p_odometro_km is not null then
    select v.odometro_km into v_odo_act from public.vehiculos v where v.id = p_vehiculo_id;
    if v_odo_act is not null and p_odometro_km < v_odo_act then
      raise exception 'el odómetro del vehículo no puede ser menor al actual (% km)', v_odo_act
        using errcode = '23514';
    end if;
  end if;
  if v_km_prev < 0 or v_km_prev > 999999999 then
    raise exception 'km previos fuera de rango (0 a 999999999)' using errcode = '23514';
  end if;
  if v_quema is not null and length(v_quema) > 40 then
    raise exception 'número de quema demasiado largo (máx. 40)' using errcode = '22023';
  end if;
  if (p_stock_id is not null)::int + (p_nuevo is not null)::int + (p_cubierta_id is not null)::int <> 1 then
    raise exception 'indicar el neumático nuevo: cubierta del stock, lote del stock o ingresado (uno solo)'
      using errcode = '22023';
  end if;
  if v_a_stock and p_destino_viejo <> 'almacenado' then
    raise exception 'solo un neumático almacenado puede volver al stock' using errcode = '22023';
  end if;

  -- Neumático actual de la posición (bloqueado)
  select * into v_viejo from public.neumaticos n
   where n.vehiculo_id = p_vehiculo_id and n.posicion = p_posicion for update;
  if not found then
    raise exception 'no hay neumático en la posición % del vehículo', p_posicion using errcode = 'P0002';
  end if;
  if v_viejo.estado = 'baja' then
    raise exception 'el neumático de la posición % está dado de baja', p_posicion using errcode = '23514';
  end if;

  -- Número de quema del nuevo: único por cliente, sin distinguir mayúsculas (el índice único lo respalda).
  if p_cubierta_id is null and v_quema is not null and exists (
       select 1 from public.neumaticos n
        where n.cliente_id = v_aut.cliente_id and lower(n.numero_quema) = lower(v_quema)) then
    raise exception 'el número de quema ya está registrado en otro neumático' using errcode = '23505';
  end if;

  -- Destino del viejo = volver al stock: quema y sucursal
  if v_a_stock then
    if not v_aut.es_global then
      raise exception 'el stock lo gestiona el perfil global: dejar el neumático retirado en el vehículo'
        using errcode = '42501';
    end if;
    v_quema_v := coalesce(v_viejo.numero_quema, nullif(btrim(coalesce(p_quema_viejo, '')), ''));
    if v_quema_v is null then
      raise exception 'el neumático retirado necesita número de quema para volver al stock' using errcode = '22023';
    end if;
    if length(v_quema_v) > 40 then
      raise exception 'número de quema demasiado largo (máx. 40)' using errcode = '22023';
    end if;
    if v_viejo.numero_quema is null and exists (
         select 1 from public.neumaticos n
          where n.cliente_id = v_aut.cliente_id and lower(n.numero_quema) = lower(v_quema_v)) then
      raise exception 'el número de quema ya está registrado en otro neumático' using errcode = '23505';
    end if;
    v_suc_dest := public.stock_cubierta_sucursal(v_aut.cliente_id, p_sucursal_stock);
  end if;

  -- Neumático nuevo: cubierta individual, lote del MISMO cliente o ingresado a mano
  if p_cubierta_id is not null then
    if not v_aut.es_global then
      raise exception 'el stock lo gestiona el perfil global: ingresar el neumático nuevo a mano'
        using errcode = '42501';
    end if;
    if v_quema is not null or v_km_prev <> 0 then
      raise exception 'la cubierta del stock ya tiene quema y km propios' using errcode = '22023';
    end if;
    select * into v_cub from public.neumaticos n
     where n.id = p_cubierta_id and n.cliente_id = v_aut.cliente_id
       and n.vehiculo_id is null and n.estado = 'almacenado' for update;
    if not found then
      raise exception 'cubierta del stock inexistente o ya montada' using errcode = 'P0002';
    end if;
    v_marca := v_cub.marca; v_modelo := v_cub.modelo; v_codigo := v_cub.codigo;
    v_precio := v_cub.precio_unidad; v_fecha_c := v_cub.fecha_compra;
    v_vida_n := v_cub.vida; v_quema := v_cub.numero_quema; v_km_prev := v_cub.km_previos;
    v_idn := v_cub.idneumatico;
    if v_cub.sucursal_id is not null then
      select s.nombre into v_suc_orig from public.sucursales s where s.id = v_cub.sucursal_id;
    end if;
  elsif p_stock_id is not null then
    if not v_aut.es_global then
      raise exception 'el stock lo gestiona el perfil global: ingresar el neumático nuevo a mano'
        using errcode = '42501';
    end if;
    select * into v_stock from public.stock_neumaticos s
     where s.id = p_stock_id and s.cliente_id = v_aut.cliente_id for update;
    if not found then
      raise exception 'stock inexistente' using errcode = 'P0002';
    end if;
    if v_stock.cantidad <= 0 then
      raise exception 'sin unidades en el stock seleccionado' using errcode = '55000';
    end if;
    v_marca := v_stock.marca; v_modelo := v_stock.modelo;
    v_precio := v_stock.precio_unidad; v_fecha_c := v_stock.fecha_compra;
  else
    if jsonb_typeof(p_nuevo) <> 'object' then
      raise exception 'datos del neumático nuevo inválidos' using errcode = '22023';
    end if;
    -- marca / modelo / codigo: texto; precio: número >= 0; vida: 0..3
    v_marca := nullif(btrim(coalesce(p_nuevo ->> 'marca', '')), '');
    v_modelo := nullif(btrim(coalesce(p_nuevo ->> 'modelo', '')), '');
    v_codigo := nullif(btrim(coalesce(p_nuevo ->> 'codigo', '')), '');
    if v_marca is null then
      raise exception 'indicar la marca del neumático nuevo' using errcode = '22023';
    end if;
    if length(v_marca) > 60 or length(coalesce(v_modelo, '')) > 60 or length(coalesce(v_codigo, '')) > 60 then
      raise exception 'marca, modelo o código demasiado largos (máx. 60)' using errcode = '22023';
    end if;
    if p_nuevo ? 'precio' and jsonb_typeof(p_nuevo -> 'precio') not in ('number', 'null') then
      raise exception 'precio inválido' using errcode = '22023';
    end if;
    if jsonb_typeof(p_nuevo -> 'precio') = 'number' then
      v_txt := p_nuevo ->> 'precio';
      if (v_txt)::numeric < 0 or (v_txt)::numeric >= 10000000000 then
        raise exception 'precio fuera de rango' using errcode = '23514';
      end if;
      v_precio := round((v_txt)::numeric, 2);
    end if;
    if p_nuevo ? 'vida' and jsonb_typeof(p_nuevo -> 'vida') not in ('number', 'null') then
      raise exception 'vida inválida' using errcode = '22023';
    end if;
    if jsonb_typeof(p_nuevo -> 'vida') = 'number' then
      v_txt := p_nuevo ->> 'vida';
      if (v_txt)::numeric < 0 or (v_txt)::numeric <> trunc((v_txt)::numeric) then
        raise exception 'vida inválida: entero no negativo' using errcode = '23514';
      end if;
      v_vida_n := (v_txt)::smallint;
    end if;
    -- Profundidad inicial: mismas reglas que la compra (0,1 a 30 mm).
    if p_nuevo ? 'profundidad_inicial_mm' and jsonb_typeof(p_nuevo -> 'profundidad_inicial_mm') not in ('number', 'null') then
      raise exception 'mm iniciales inválidos' using errcode = '22023';
    end if;
    perform public.stock_compra_validar(jsonb_build_object('profundidad_inicial_mm', p_nuevo -> 'profundidad_inicial_mm'));
    v_mm := round((p_nuevo ->> 'profundidad_inicial_mm')::numeric, 1);
  end if;

  -- 1) El viejo sale de la posición
  v_estado_v := case p_destino_viejo
                  when 'baja' then 'baja'
                  when 'reparacion' then 'reparacion'
                  else 'almacenado' end;
  if v_a_stock then
    -- Vuelve al stock: misma fila (conserva quema, mediciones y eventos), sin vehículo ni posición.
    update public.neumaticos
       set vehiculo_id  = null,
           posicion     = null,
           auxilio      = false,
           estado       = 'almacenado',
           sucursal_id  = p_sucursal_stock,
           numero_quema = v_quema_v
     where id = v_viejo.id;
  else
    -- El viejo no puede quedar en la posición (unique vehiculo_id+posicion): se "aparca" en una posición libre
    -- (de 98 hacia abajo; 99 solo si no queda otra) con su nuevo estado.
    select g into v_park
      from generate_series(99, 1, -1) g
     where g <> p_posicion
       and not exists (select 1 from public.neumaticos n
                        where n.vehiculo_id = p_vehiculo_id and n.posicion = g)
     order by (g = 99), g desc
     limit 1;
    if v_park is null then
      raise exception 'no hay posición libre para guardar el neumático retirado' using errcode = '53400';
    end if;
    update public.neumaticos
       set posicion    = v_park,
           auxilio     = false,
           estado      = v_estado_v,
           vida        = case when p_destino_viejo = 'reencauche' then vida + 1 else vida end,
           condicion   = case p_destino_viejo when 'reencauche' then 'recauchutado'
                                              when 'reparacion' then 'reparado' else condicion end,
           fecha_baja  = case when p_destino_viejo = 'baja' then current_date else fecha_baja end,
           motivo_baja = case when p_destino_viejo = 'baja' then v_motivo else motivo_baja end
     where id = v_viejo.id;
  end if;

  -- 2) El nuevo entra
  if p_cubierta_id is not null then
    update public.neumaticos
       set vehiculo_id = p_vehiculo_id,
           posicion    = p_posicion,
           sucursal_id = null,
           estado      = 'montado',
           auxilio     = v_viejo.auxilio
     where id = v_cub.id
    returning id, condicion into v_nuevo_id, v_cond_nv;   -- el trigger pasó «nuevo» a «usado»
  else
    loop
      v_idn := 'CN-' || p_vehiculo_id || '-' || p_posicion || '-'
               || substr(md5(clock_timestamp()::text || random()::text), 1, 8);
      exit when not exists (select 1 from public.neumaticos n where n.idneumatico = v_idn);
    end loop;
    insert into public.neumaticos
      (vehiculo_id, cliente_id, posicion, stock_id, marca, modelo, fecha_compra, precio_unidad,
       idneumatico, codigo, auxilio, vida, estado, numero_quema, km_previos, condicion,
       profundidad_inicial_mm)
    values
      (p_vehiculo_id, v_aut.cliente_id, p_posicion, p_stock_id, v_marca, v_modelo, v_fecha_c, v_precio,
       v_idn, v_codigo, v_viejo.auxilio, v_vida_n, 'montado', v_quema, v_km_prev,
       case when v_vida_n > 0 then 'recauchutado' else 'usado' end, v_mm)
    returning id, condicion into v_nuevo_id, v_cond_nv;

    if p_stock_id is not null then
      update public.stock_neumaticos set cantidad = cantidad - 1 where id = p_stock_id;
    end if;
  end if;

  -- 3) Eventos
  if p_destino_viejo = 'baja' then
    insert into public.eventos_neumatico
      (cliente_id, vehiculo_id, neumatico_id, idneumatico, tipo, posicion_origen, odometro_km, notas, created_by, motivo_codigo, motivo_texto)
    values (v_aut.cliente_id, p_vehiculo_id, v_viejo.id, v_viejo.idneumatico, 'baja', p_posicion,
            p_odometro_km, 'Cambio de neumático: ' || v_motivo, auth.uid(), v_mcod, v_mtxt)
    returning id into v_ev;
    v_ev_ids := v_ev_ids || v_ev;
  else
    insert into public.eventos_neumatico
      (cliente_id, vehiculo_id, neumatico_id, idneumatico, tipo, posicion_origen, odometro_km,
       sucursal_destino_id, notas, created_by, motivo_codigo, motivo_texto)
    values (v_aut.cliente_id, p_vehiculo_id, v_viejo.id, v_viejo.idneumatico, 'desmontaje', p_posicion,
            p_odometro_km, case when v_a_stock then p_sucursal_stock end,
            'Cambio de neumático (' || p_destino_viejo || ')' || coalesce(': ' || v_motivo, '')
              || case when v_a_stock then ' · vuelve al stock: ' || coalesce(v_suc_dest, 'sin sucursal') else '' end,
            auth.uid(), v_mcod, v_mtxt)
    returning id into v_ev;
    v_ev_ids := v_ev_ids || v_ev;
    if p_destino_viejo = 'reencauche' then
      insert into public.eventos_neumatico
        (cliente_id, vehiculo_id, neumatico_id, idneumatico, tipo, posicion_origen, odometro_km, notas, created_by, motivo_codigo, motivo_texto)
      values (v_aut.cliente_id, p_vehiculo_id, v_viejo.id, v_viejo.idneumatico, 'reencauche', p_posicion,
              p_odometro_km, 'Reencauche nº ' || (v_viejo.vida + 1), auth.uid(), v_mcod, v_mtxt)
      returning id into v_ev;
      v_ev_ids := v_ev_ids || v_ev;
    end if;
  end if;
  insert into public.eventos_neumatico
    (cliente_id, vehiculo_id, neumatico_id, idneumatico, tipo, posicion_destino, odometro_km, costo,
     sucursal_origen_id, notas, created_by, motivo_codigo, motivo_texto)
  values (v_aut.cliente_id, p_vehiculo_id, v_nuevo_id, v_idn, 'montaje', p_posicion,
          p_odometro_km,
          -- El costo de compra se imputa una sola vez: en el primer montaje de la cubierta («nuevo»).
          case when p_cubierta_id is null or v_cub.condicion = 'nuevo' then v_precio end,
          case when p_cubierta_id is not null then v_cub.sucursal_id end,
          'Cambio de neumático: reemplaza a ' || coalesce(v_viejo.idneumatico, '#' || v_viejo.id)
            || coalesce(' · quema ' || v_quema, '')
            || case when v_km_prev > 0 then ' · ' || v_km_prev || ' km previos' else '' end
            || case when p_cubierta_id is not null
                    then ' · cubierta del stock (' || coalesce(v_suc_orig, 'sin sucursal') || ')' else '' end,
          auth.uid(), v_mcod, v_mtxt)
  returning id into v_ev;
  v_ev_ids := v_ev_ids || v_ev;

  -- 4) Odómetro del vehículo: solo sube (ya se comprobó que no es menor al actual)
  if p_odometro_km is not null then
    update public.vehiculos
       set odometro_km = p_odometro_km, odometro_actualizado_at = now()
     where id = p_vehiculo_id and (odometro_km is null or odometro_km < p_odometro_km);
  end if;
  select odometro_km into v_odo_veh from public.vehiculos where id = p_vehiculo_id;

  return jsonb_build_object(
    'vehiculo_id', p_vehiculo_id,
    'posicion', p_posicion,
    'neumatico_viejo_id', v_viejo.id,
    'neumatico_viejo_posicion', case when v_a_stock then null else v_park end,
    'neumatico_viejo_en_stock', v_a_stock,
    'destino_viejo', p_destino_viejo,
    'neumatico_nuevo_id', v_nuevo_id,
    'idneumatico_nuevo', v_idn,
    'numero_quema', v_quema,
    'km_previos', v_km_prev,
    'condicion_nuevo', v_cond_nv,
    'stock_id', p_stock_id,
    'cubierta_id', p_cubierta_id,
    'stock_restante', case when p_stock_id is not null then v_stock.cantidad - 1 end,
    'odometro_km', v_odo_veh,
    'eventos', to_jsonb(v_ev_ids));
end
$$;
