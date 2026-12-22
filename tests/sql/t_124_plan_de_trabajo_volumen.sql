-- plan_de_trabajo con una flota de tamaño real (migración 20261222000000). Antes recalculaba v_estado_neumaticos
-- una vez por vehículo y superaba el statement_timeout de producción (8 s): «Trabajos › Esta semana» no cargaba.
-- Cliente propio 1240. Todo en una transacción que se revierte.
begin;

insert into auth.users (id, email) values
  ('f1240000-0000-0000-0000-000000000001', 'g124@t'), ('f1240000-0000-0000-0000-000000000002', 's124@t');
insert into public.clientes (id, nombre) values (1240, 'Cliente 124');
insert into public.sucursales (id, cliente_id, nombre) overriding system value values (12401, 1240, 'Norte 124'), (12402, 1240, 'Sur 124');
insert into public.perfiles (user_id, rol, cliente_id, sucursal_id) values
  ('f1240000-0000-0000-0000-000000000001', 'cliente', 1240, null),
  ('f1240000-0000-0000-0000-000000000002', 'cliente', 1240, 12401);
create function pg_temp.g() returns uuid language sql immutable as $$ select 'f1240000-0000-0000-0000-000000000001'::uuid $$;
create function pg_temp.s() returns uuid language sql immutable as $$ select 'f1240000-0000-0000-0000-000000000002'::uuid $$;

-- 90 vehículos 6x2 (8 ruedas y auxilio). Pares en Norte, impares en Sur. Cada cubierta, dos mediciones; la posición 3
-- quedó bajo el retiro (2 mm): una acción «retirar» por vehículo.
insert into public.vehiculos (id, cliente_id, nombre, patente, distribucion, sucursal_id)
  overriding system value
  select 124000 + g, 1240, 'V' || lpad(g::text, 3, '0'), 'R' || g, '6x2', case when g % 2 = 0 then 12401 else 12402 end
    from generate_series(1, 90) g;
insert into public.neumaticos (vehiculo_id, cliente_id, posicion, idneumatico, estado)
  select 124000 + v, 1240, p, 'T124-' || v || '-' || p, 'montado'
    from generate_series(1, 90) v, unnest(array[1,2,3,4,5,6,7,8,99]) p;
insert into public.mediciones (vehiculo_id, cliente_id, posicion, idneumatico, mm1, mm2, mm3, created_at)
  select n.vehiculo_id, 1240, n.posicion, n.idneumatico, q.mm, q.mm, q.mm, now() - make_interval(days => q.dias)
    from public.neumaticos n
   cross join lateral (values (case when n.posicion = 3 then 3 else 11 end, 20),
                              (case when n.posicion = 3 then 2 else 10 end, 0)) q(mm, dias)
   where n.cliente_id = 1240;

select test.become('authenticated', pg_temp.g());
set local statement_timeout = '5s';
create temp table _p as select public.plan_de_trabajo(1240, null, null, 200, 1) as r;
select test.eq('1: responde a tiempo con 90 vehículos', (select (r -> 'totales' ->> 'vehiculos_con_acciones')::int from _p), 90);
select test.eq('1: un retiro por vehículo', (select (r -> 'totales' -> 'por_accion' ->> 'retirar')::int from _p), 90);
select test.eq('2: filtro por sucursal', (public.plan_de_trabajo(1240, 12401) -> 'totales' ->> 'vehiculos_con_acciones')::int, 45);
select test.eq('3: filtro por vehículo', (public.plan_de_trabajo(1240, null, 124007) -> 'vehiculos' -> 0 ->> 'vehiculo'), 'V007');
select test.become('authenticated', pg_temp.s());
select test.eq('4: el usuario de sucursal solo ve la suya', (public.plan_de_trabajo(1240) -> 'totales' ->> 'vehiculos_con_acciones')::int, 45);

reset statement_timeout;
rollback;
