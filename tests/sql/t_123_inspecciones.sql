-- Inspecciones del día (migración 20261221000000): comparación por huella mínima con la medición anterior de la misma
-- cubierta, km por odómetro, marca de revisada y autorización por rol. Cliente propio 1230. Todo se revierte.
begin;

insert into auth.users (id, email) values
  ('f1230000-0000-0000-0000-000000000001', 'g123@t'), ('f1230000-0000-0000-0000-000000000002', 's123@t'),
  ('f1230000-0000-0000-0000-000000000003', 'api123@t'), ('f1230000-0000-0000-0000-000000000004', 'nada123@t');
insert into public.clientes (id, nombre) values (1230, 'Cliente 123');
insert into public.sucursales (id, cliente_id, nombre) overriding system value values (12301, 1230, 'Norte 123'), (12302, 1230, 'Sur 123');
insert into public.perfiles (user_id, rol, cliente_id, sucursal_id) values
  ('f1230000-0000-0000-0000-000000000001', 'cliente', 1230, null),
  ('f1230000-0000-0000-0000-000000000002', 'cliente', 1230, 12301),
  ('f1230000-0000-0000-0000-000000000003', 'api', 1230, null);
create function pg_temp.g() returns uuid language sql immutable as $$ select 'f1230000-0000-0000-0000-000000000001'::uuid $$;
create function pg_temp.s() returns uuid language sql immutable as $$ select 'f1230000-0000-0000-0000-000000000002'::uuid $$;
create function pg_temp.api() returns uuid language sql immutable as $$ select 'f1230000-0000-0000-0000-000000000003'::uuid $$;
create function pg_temp.nada() returns uuid language sql immutable as $$ select 'f1230000-0000-0000-0000-000000000004'::uuid $$;
create function pg_temp.hace(n int) returns date language sql stable as $$
  select (now() at time zone 'America/Montevideo')::date - n $$;
create function pg_temp.a_las(n int, h int default 12) returns timestamptz language sql stable as $$
  select (pg_temp.hace(n)::timestamp + make_interval(hours => h)) at time zone 'America/Montevideo' $$;

insert into public.vehiculos (id, cliente_id, nombre, patente, distribucion, sucursal_id) overriding system value values
  (123001, 1230, 'Norte', 'N1', '4x2', 12301), (123002, 1230, 'Sur', 'S1', '4x2', 12302);
insert into public.mediciones (vehiculo_id, cliente_id, posicion, idneumatico, mm1, mm2, mm3, odometro_km, created_at, calidad, calidad_motivo) values
  (123001, 1230, 1, 'I-1', 12, 11, 12, 1000, pg_temp.a_las(10), 'valida', null),
  (123001, 1230, 1, 'I-1', 2, 2, 2, 1200, pg_temp.a_las(5), 'valida', null),
  (123001, 1230, 1, 'I-1', 10, 9, 10, 4000, pg_temp.a_las(2), 'valida', null),
  (123001, 1230, 2, 'I-2', 8, 8, 8, null, pg_temp.a_las(2), 'valida', null),
  (123002, 1230, 1, 'I-3', 7, 7, 7, 500, pg_temp.a_las(2), 'valida', null),
  (123002, 1230, 1, 'I-3', 7, 7, 7, 600, pg_temp.a_las(0), 'valida', null);
update public.mediciones set calidad = 'invalidada', calidad_motivo = 'error' where cliente_id = 1230 and mm1 = 2;

select test.become('authenticated', pg_temp.g());
select test.eq('CA-19: sin fecha, el último día anterior a hoy', public.inspecciones_dia(1230) ->> 'fecha', pg_temp.hace(2)::text);
select test.eq('CA-19: dos vehículos', jsonb_array_length(public.inspecciones_dia(1230) -> 'vehiculos'), 2);
select test.eq('CA-19: la mayor bajada primero', public.inspecciones_dia(1230) #>> '{vehiculos,0,nombre}', 'Norte');
select test.eq('CA-19: mínimo actual', (public.inspecciones_dia(1230) #>> '{vehiculos,0,posiciones,0,mm}')::numeric, 9::numeric);
select test.eq('CA-19: mínimo anterior, sin la invalidada', (public.inspecciones_dia(1230) #>> '{vehiculos,0,posiciones,0,mm_antes}')::numeric, 11::numeric);
select test.eq('CA-19: km entre ambas', (public.inspecciones_dia(1230) #>> '{vehiculos,0,km}')::int, 3000);
select test.eq('CA-19: sin anterior, nulo', public.inspecciones_dia(1230) #>> '{vehiculos,0,posiciones,1,mm_antes}', null::text);
select test.eq('sucursal pedida', jsonb_array_length(public.inspecciones_dia(1230, null, 12302) -> 'vehiculos'), 1);
select public.inspeccion_revisar(123001, pg_temp.hace(2));
select test.eq('revisada al final', public.inspecciones_dia(1230) #>> '{vehiculos,1,nombre}', 'Norte');
select test.eq('queda marcada', (public.inspecciones_dia(1230) #>> '{vehiculos,1,revisada_at}') is not null, true);
select public.inspeccion_revisar(123001, pg_temp.hace(2), false);
select test.eq('desmarcada', (public.inspecciones_dia(1230) #>> '{vehiculos,0,revisada_at}') is null, true);
select test.denied('sin mediciones ese día', format('select public.inspeccion_revisar(123001, %L)', pg_temp.hace(7)), '22023');
select test.denied('sin escritura directa', format('insert into public.revisiones_medicion (cliente_id, vehiculo_id, fecha, revisada_por) values (1230, 123001, %L, %L)', pg_temp.hace(2), pg_temp.g()), '42501');
select public.inspeccion_revisar(123002, pg_temp.hace(2));

select test.become('authenticated', pg_temp.s());
select test.eq('sucursal: solo sus vehículos', jsonb_array_length(public.inspecciones_dia(1230) -> 'vehiculos'), 1);
select test.eq('sucursal: no ve marcas ajenas', (select count(*)::int from public.revisiones_medicion where cliente_id = 1230), 0);
select public.inspeccion_revisar(123001, pg_temp.hace(2));
select test.denied('sucursal: vehículo ajeno', format('select public.inspeccion_revisar(123002, %L)', pg_temp.hace(2)), '42501');

select test.become('authenticated', pg_temp.api());
select test.denied('api no revisa', format('select public.inspeccion_revisar(123001, %L)', pg_temp.hace(2)), '42501');
select test.eq('api no ve marcas', (select count(*)::int from public.revisiones_medicion where cliente_id = 1230), 0);
select test.become('authenticated', pg_temp.nada());
select test.eq('sin perfil: vacío', jsonb_array_length(public.inspecciones_dia(1230) -> 'vehiculos'), 0);
select test.denied('sin perfil no revisa', format('select public.inspeccion_revisar(123001, %L)', pg_temp.hace(2)), '42501');
select test.become('anon', null);
select test.denied('anon', 'select public.inspecciones_dia(1230)', '42501');


-- ---- Vehículos inspeccionados en el mes ----
reset role;
insert into public.vehiculos (id, cliente_id, nombre, numero, distribucion) overriding system value values (123003, 1230, 'Coche 245', '245', '6x2');
insert into public.mediciones (vehiculo_id, cliente_id, posicion, mm1, mm2, mm3, created_at) values
  (123003, 1230, 1, 8, 8, 8, '2025-03-01 02:00:00+00'), (123003, 1230, 1, 7, 7, 7, '2025-03-05 12:00:00+00'),
  (123003, 1230, 1, 6, 5.5, 6, '2025-03-20 17:32:00+00'), (123003, 1230, 2, 9, 9, 9, '2025-03-20 17:33:00+00');
select test.become('authenticated', pg_temp.g());
create temp table v123 as select public.vehiculos_inspeccionados(1230, '2025-03') r;
select test.eq('mes: un coche por fila', (select (r ->> 'total_vehiculos')::int from v123), 1);
select test.eq('mes: hora local, la de las 02 UTC del día 1 es de febrero', (select (r #>> '{vehiculos,0,cantidad_inspecciones}')::int from v123), 2);
select test.eq('mes: huella mínima de la última inspección', (select (r #>> '{vehiculos,0,mm_minimo}')::numeric from v123), 5.5::numeric);
select test.eq('mes: fecha con zona', (select r #>> '{vehiculos,0,ultima_inspeccion}' from v123), '2025-03-20T14:33:00-03:00');
select test.eq('mes: sin datos', public.vehiculos_inspeccionados(1230, '2024-01') ->> 'vehiculos', '[]');
select test.eq('mes: febrero tiene la de las 02 UTC', (public.vehiculos_inspeccionados(1230, '2025-02') ->> 'total_vehiculos')::int, 1);
select test.eq('mes: paginado', jsonb_array_length(public.vehiculos_inspeccionados(1230, '2025-03', 2, 50) -> 'vehiculos'), 0);
select test.become('authenticated', pg_temp.s());
select test.eq('mes: sucursal no ve coches sin sucursal', (public.vehiculos_inspeccionados(1230, '2025-03') ->> 'total_vehiculos')::int, 0);
select test.become('authenticated', pg_temp.nada());
select test.eq('mes: sin perfil, vacío', (public.vehiculos_inspeccionados(1230, '2025-03') ->> 'total_vehiculos')::int, 0);
select test.become('anon', null);
select test.denied('mes: anon', 'select public.vehiculos_inspeccionados(1230)');

-- ---- API: matrícula o número de coche ----
reset role;
select test.eq('número escrito como patente', public.api_vehiculo_por_identificador(1230, '245'), 123003::bigint);
select test.eq('la matrícula manda', public.api_vehiculo_por_identificador(1230, 'n1'), 123001::bigint);
select test.eq('otro cliente no', public.api_vehiculo_por_identificador(1, '245'), null::bigint);
select test.eq('obtener por patente con número', public.api_obtener_montaje(1230, '245', '') ->> 'numero', '245');
select test.eq('guardar no duplica', (public.api_guardar_montaje(1230, pg_temp.api(), '245',
  '[{"posicion":1,"mm1":6,"mm2":6,"mm3":6}]', gen_random_uuid(), 'k:123', 'h') ->> 'vehiculo_id')::bigint, 123003::bigint);
select test.eq('sin coches nuevos', (select count(*)::int from public.vehiculos where cliente_id = 1230), 3);

rollback;
