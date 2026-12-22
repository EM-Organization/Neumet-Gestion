-- parque_neumaticos y seguimiento_montados (migración 20261222010000): cantidades, regla de recauchutado, alcance por
-- rol y sucursal, y tiempo con una flota de tamaño real. Cliente propio 1250. Todo en una transacción que se revierte.
begin;

insert into auth.users (id, email) values
  ('f1250000-0000-0000-0000-000000000001', 'g125@t'), ('f1250000-0000-0000-0000-000000000002', 's125@t'),
  ('f1250000-0000-0000-0000-000000000003', 'o125@t');
insert into public.clientes (id, nombre) values (1250, 'Cliente 125'), (1251, 'Otro 125');
insert into public.sucursales (id, cliente_id, nombre) overriding system value values (12501, 1250, 'Norte 125'), (12502, 1250, 'Sur 125');
insert into public.perfiles (user_id, rol, cliente_id, sucursal_id) values
  ('f1250000-0000-0000-0000-000000000001', 'cliente', 1250, null),
  ('f1250000-0000-0000-0000-000000000002', 'cliente', 1250, 12501),
  ('f1250000-0000-0000-0000-000000000003', 'cliente', 1251, null);
create function pg_temp.g() returns uuid language sql immutable as $$ select 'f1250000-0000-0000-0000-000000000001'::uuid $$;
create function pg_temp.s() returns uuid language sql immutable as $$ select 'f1250000-0000-0000-0000-000000000002'::uuid $$;
create function pg_temp.o() returns uuid language sql immutable as $$ select 'f1250000-0000-0000-0000-000000000003'::uuid $$;
create function pg_temp.n(p jsonb, g text, r boolean default null) returns bigint language sql immutable as $$
  select coalesce(sum((x ->> 'n')::bigint), 0)::bigint from jsonb_array_elements(p) x
   where x ->> 'grupo' = g and (r is null or (x ->> 'recauchutado')::boolean = r) $$;

-- 90 vehículos 6x2 (pares Norte, impares Sur), 8 cubiertas y auxilio. Posición 1 recauchutada (vida 1).
insert into public.vehiculos (id, cliente_id, nombre, patente, distribucion, sucursal_id) overriding system value
  select 125000 + g, 1250, 'V' || lpad(g::text, 3, '0'), 'S' || g, '6x2', case when g % 2 = 0 then 12501 else 12502 end
    from generate_series(1, 90) g;
insert into public.neumaticos (vehiculo_id, cliente_id, posicion, idneumatico, estado, marca, vida, condicion, km_previos)
  select 125000 + v, 1250, p, 'T125-' || v || '-' || p, 'montado', case when p % 2 = 0 then 'Michelin ' else 'kunlun' end,
         case when p = 1 then 1 else 0 end, case when p = 1 then 'recauchutado' else 'usado' end, 1000
    from generate_series(1, 90) v, unnest(array[1,2,3,4,5,6,7,8,99]) p;
insert into public.mediciones (vehiculo_id, cliente_id, posicion, idneumatico, mm1, mm2, mm3, created_at, calidad, calidad_motivo)
  select vehiculo_id, 1250, posicion, idneumatico, 8, 7, 9, now() - interval '1 day',
         case when vehiculo_id = 125001 and posicion = 2 then 'sospechosa' else 'valida' end,
         case when vehiculo_id = 125001 and posicion = 2 then 'prueba' end
    from public.neumaticos where cliente_id = 1250;
update public.neumaticos set profundidad_inicial_mm = 15 where idneumatico = 'T125-1-3';

select test.become('authenticated', pg_temp.g());
set local statement_timeout = '8s';
create temp table _p as select public.parque_neumaticos(1250) as r;
create temp table _s as select public.seguimiento_montados(1250) as r;
select test.eq('1: montados', pg_temp.n((select r from _p), 'montados'), 810::bigint);
select test.eq('1: recauchutados', pg_temp.n((select r from _p), 'montados', true), 90::bigint);
select test.eq('1: marca sin distinguir mayúsculas ni espacios', (select string_agg(distinct x ->> 'marca', ',' order by x ->> 'marca') from _p, jsonb_array_elements(r) x), 'KUNLUN,MICHELIN');
select test.eq('1: por sucursal', pg_temp.n(public.parque_neumaticos(1250, 12501), 'montados'), 405::bigint);
select test.eq('2: una fila por neumático montado, a tiempo', (select jsonb_array_length(r) from _s), 810);
select test.eq('2: profundidad inicial y mínima', (select (x ->> 'profundidad_inicial_mm') || '/' || (x ->> 'minimo') from _s, jsonb_array_elements(r) x
  where (x ->> 'vehiculo_id')::int = 125001 and (x ->> 'posicion')::int = 3), '15.0/7.00');
select test.eq('2: medición en revisión marcada', (select count(*) from _s, jsonb_array_elements(r) x where (x ->> 'en_revision')::boolean), 1::bigint);
select test.eq('2: sin odómetro, los km no son confiables', (select count(*) from _s, jsonb_array_elements(r) x
  where (x ->> 'posicion')::int = 2 and (x ->> 'km_confiable')::boolean), 0::bigint);
select test.eq('2: por vehículo', jsonb_array_length(public.seguimiento_montados(1250, null, 125007)), 9);
select test.become('authenticated', pg_temp.s());
select test.eq('3: la sucursal solo cuenta la suya', pg_temp.n(public.parque_neumaticos(1250), 'montados'), 405::bigint);
select test.eq('3: la sucursal solo ve la suya', jsonb_array_length(public.seguimiento_montados(1250)), 405);
select test.become('authenticated', pg_temp.o());
select test.eq('4: otro cliente no cuenta nada', public.parque_neumaticos(1250), '[]'::jsonb);
select test.eq('4: otro cliente no ve filas', public.seguimiento_montados(1250), '[]'::jsonb);
select test.eq('5: anon sin permiso de ejecución', has_function_privilege('anon', 'public.seguimiento_montados(bigint, bigint, bigint)', 'execute'), false);

reset statement_timeout;
rollback;
