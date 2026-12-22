-- Parque de neumáticos (bloque de Inicio) y seguimiento de montados (informe de Reportes).
-- Solo lectura: dos funciones security invoker, así que la RLS de cada rol decide qué cuentan.
-- Depende de: neumaticos, vehiculos, mediciones, eventos_neumatico, v_estado_neumaticos, v_km_cubierta.
-- Regla única de «recauchutado»: vida >= 1 o condicion = 'recauchutado' (coinciden salvo cargas mal hechas).

-- -----------------------------------------------------------------------------
-- 1. parque_neumaticos: cantidades por grupo de estado, marca y recauchutado
-- -----------------------------------------------------------------------------
-- montados = en un vehículo activo (auxilio incluido); stock = almacenados o en reparación; bajas = baja definitiva.
-- La sucursal es la del vehículo; sin vehículo, la del neumático (una baja sin ninguna no entra al filtrar).
create or replace function public.parque_neumaticos(
  p_cliente_id  bigint,
  p_sucursal_id bigint default null
)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
with n as (
  select case when x.estado = 'montado' then 'montados' when x.estado = 'baja' then 'bajas' else 'stock' end as grupo,
         coalesce(nullif(upper(btrim(x.marca)), ''), 'SIN MARCA') as marca,
         (x.vida >= 1 or x.condicion = 'recauchutado') as recauchutado
    from public.neumaticos x
    left join public.vehiculos v on v.id = x.vehiculo_id
   where x.cliente_id = p_cliente_id
     and (x.estado <> 'montado' or (v.activo and v.deleted_at is null))
     and (p_sucursal_id is null or coalesce(v.sucursal_id, x.sucursal_id) = p_sucursal_id)
),
g as (
  select grupo, marca, recauchutado, count(*) as n from n group by grupo, marca, recauchutado
)
select coalesce(jsonb_agg(jsonb_build_object('grupo', grupo, 'marca', marca, 'recauchutado', recauchutado, 'n', n)
                          order by grupo, marca, recauchutado), '[]'::jsonb)
  from g
$$;
revoke all on function public.parque_neumaticos(bigint, bigint) from public, anon;
grant execute on function public.parque_neumaticos(bigint, bigint) to authenticated;

-- -----------------------------------------------------------------------------
-- 2. seguimiento_montados: un objeto por neumático montado, con lo necesario para proyectar su vida en km
-- -----------------------------------------------------------------------------
-- La proyección se calcula en el panel (domain/seguimiento.js): aquí salen solo datos, con NULL donde falten.
-- Las vistas se materializan una vez: con los parámetros sin conocer, la base estima una fila y las repetiría.
create or replace function public.seguimiento_montados(
  p_cliente_id  bigint,
  p_sucursal_id bigint default null,
  p_vehiculo_id bigint default null
)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
with estado as materialized (
  select vehiculo_id, posicion, neumatico_id, idneumatico, minimo, umbral_retiro_mm, ultima_medicion_at
    from public.v_estado_neumaticos
   where cliente_id = p_cliente_id and neumatico_id is not null
     and (p_vehiculo_id is null or vehiculo_id = p_vehiculo_id)
),
km as materialized (
  select neumatico_id, km_previos, km_totales, km_confiable
    from public.v_km_cubierta
   where cliente_id = p_cliente_id and estado = 'montado'
     and (p_vehiculo_id is null or vehiculo_id = p_vehiculo_id)
),
recap as materialized (
  select distinct neumatico_id from public.eventos_neumatico
   where cliente_id = p_cliente_id and tipo = 'reencauche'
),
en_revision as materialized (
  select vehiculo_id, posicion, idneumatico, created_at from public.mediciones
   where cliente_id = p_cliente_id and calidad = 'sospechosa'
),
f as (
  select n.id as neumatico_id, v.id as vehiculo_id, v.nombre as vehiculo, v.patente, v.distribucion, v.tipo_ruedas,
         s.nombre as sucursal, n.posicion, n.numero_quema, n.marca, n.modelo, n.medida, n.vida,
         (n.vida >= 1 or n.condicion = 'recauchutado') as recauchutado,
         n.profundidad_inicial_mm, e.minimo, e.umbral_retiro_mm, e.ultima_medicion_at,
         exists (select 1 from en_revision r
                  where r.created_at = e.ultima_medicion_at
                    and (r.idneumatico = e.idneumatico or (r.vehiculo_id = n.vehiculo_id and r.posicion = n.posicion))) as en_revision,
         coalesce(k.km_previos, n.km_previos) as km_previos, k.km_totales, k.km_confiable,
         exists (select 1 from recap x where x.neumatico_id = n.id) as recauchutado_en_plataforma
    from public.neumaticos n
    join public.vehiculos v on v.id = n.vehiculo_id and v.activo and v.deleted_at is null
    left join public.sucursales s on s.id = v.sucursal_id
    left join estado e on e.neumatico_id = n.id
    left join km k on k.neumatico_id = n.id
   where n.cliente_id = p_cliente_id and n.estado = 'montado'
     and (p_sucursal_id is null or v.sucursal_id = p_sucursal_id)
     and (p_vehiculo_id is null or v.id = p_vehiculo_id)
)
select coalesce(jsonb_agg(to_jsonb(f) order by f.vehiculo, f.vehiculo_id, f.posicion), '[]'::jsonb) from f
$$;
revoke all on function public.seguimiento_montados(bigint, bigint, bigint) from public, anon;
grant execute on function public.seguimiento_montados(bigint, bigint, bigint) to authenticated;
