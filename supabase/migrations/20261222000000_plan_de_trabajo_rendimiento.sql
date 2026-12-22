-- Rendimiento de plan_de_trabajo (RN-18). «Trabajos › Esta semana» fallaba en producción: la función superaba el
-- statement_timeout de 8 s. Misma firma, mismo resultado y mismos permisos que en 20261126110000; solo cambia que
-- v_estado_neumaticos se materializa una vez antes de unirla con vehiculos.
-- Depende de: 20261126110000 (plan_de_trabajo) y de las vistas v_estado_neumaticos y v_alertas.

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
with x as materialized (
  -- Se calcula una sola vez. Los parámetros no se conocen al planificar, la base estima una fila y sin esto
  -- recalculaba el estado de toda la flota por cada vehículo (23 s con 85 vehículos).
  select * from public.v_estado_neumaticos
   where cliente_id = p_cliente_id and posicion <> 99 and neumatico_id is not null
     and (p_vehiculo_id is null or vehiculo_id = p_vehiculo_id)
),
e as (
  select x.*, s.nombre as sucursal
    from x
    join public.vehiculos v on v.id = x.vehiculo_id
    left join public.sucursales s on s.id = v.sucursal_id
   where v.activo
     and (p_sucursal_id is null or v.sucursal_id = p_sucursal_id)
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
