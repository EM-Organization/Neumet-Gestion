-- neumatico_montar y neumatico_cambiar (migración 20261223000000): la profundidad inicial del neumático nuevo se guarda,
-- es opcional y sigue el rango de la compra. Cliente propio 1270. Todo en una transacción que se revierte.
begin;

insert into auth.users (id, email) values
  ('f1270000-0000-0000-0000-000000000001', 'g127@t'), ('f1270000-0000-0000-0000-000000000002', 's127@t'),
  ('f1270000-0000-0000-0000-000000000003', 'o127@t');
insert into public.clientes (id, nombre) values (1270, 'Cliente 127'), (1271, 'Otro 127');
insert into public.sucursales (id, cliente_id, nombre) overriding system value values (12701, 1270, 'Norte 127');
insert into public.perfiles (user_id, rol, cliente_id, sucursal_id) values
  ('f1270000-0000-0000-0000-000000000001', 'cliente', 1270, null),
  ('f1270000-0000-0000-0000-000000000002', 'cliente', 1270, 12701),
  ('f1270000-0000-0000-0000-000000000003', 'cliente', 1271, null);
insert into public.vehiculos (id, cliente_id, nombre, patente, numero, activo, sucursal_id, tipo_ruedas) overriding system value values
  (12700, 1270, 'Coche 127', 'MM1270', '12700', true, 12701, 10);

create function pg_temp.como(u int, sql text) returns text language plpgsql as $$
declare r text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', 'f1270000-0000-0000-0000-00000000000' || u, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute sql; r := 'ok';
  exception when others then r := sqlstate;
  end;
  execute 'reset role';
  return r;
end
$$;
create function pg_temp.montar(u int, pos int, nuevo text) returns text language sql as $$
  select pg_temp.como(u, format('select public.neumatico_montar(12700::bigint, %s::smallint, null, %L::jsonb)', pos, nuevo)) $$;
create function pg_temp.cambiar(u int, pos int, nuevo text) returns text language sql as $$
  select pg_temp.como(u, format('select public.neumatico_cambiar(12700::bigint, %s::smallint, ''baja'', null, p_nuevo => %L::jsonb, p_motivo_codigo => ''desgaste'')', pos, nuevo)) $$;
create function pg_temp.mm(pos int) returns numeric language sql as $$
  select profundidad_inicial_mm from public.neumaticos where vehiculo_id = 12700 and posicion = pos and estado = 'montado' $$;

do $$
begin
  assert pg_temp.montar(3, 1, '{"marca":"M","profundidad_inicial_mm":15}') = '42501', 'otro cliente no monta';
  assert pg_temp.montar(1, 1, '{"marca":"M","profundidad_inicial_mm":15.5}') = 'ok', 'global monta con mm';
  assert pg_temp.mm(1) = 15.5, 'se guarda al montar';
  assert pg_temp.montar(2, 2, '{"marca":"M","profundidad_inicial_mm":18}') = 'ok', 'sucursal monta con mm';
  assert pg_temp.mm(2) = 18, 'se guarda desde la sucursal';
  assert pg_temp.montar(1, 3, '{"marca":"M"}') = 'ok' and pg_temp.mm(3) is null, 'es opcional';
  assert pg_temp.montar(1, 4, '{"marca":"M","profundidad_inicial_mm":0}') = '22023', 'cero no';
  assert pg_temp.montar(1, 4, '{"marca":"M","profundidad_inicial_mm":31}') = '22023', 'más de 30 no';
  assert pg_temp.montar(1, 4, '{"marca":"M","profundidad_inicial_mm":-2}') = '22023', 'negativo no';
  assert pg_temp.montar(1, 4, '{"marca":"M","profundidad_inicial_mm":"15"}') = '22023', 'texto no';
  assert pg_temp.montar(1, 4, '{"marca":"M","profundidad_inicial_mm":null}') = 'ok', 'nulo vale como sin dato';

  assert pg_temp.cambiar(3, 1, '{"marca":"N","profundidad_inicial_mm":14}') = '42501', 'otro cliente no cambia';
  assert pg_temp.cambiar(1, 1, '{"marca":"N","profundidad_inicial_mm":31}') = '22023', 'cambio: fuera de rango no';
  assert pg_temp.mm(1) = 15.5, 'un cambio rechazado no toca nada';
  assert pg_temp.cambiar(1, 1, '{"marca":"N","profundidad_inicial_mm":14}') = 'ok', 'global cambia con mm';
  assert pg_temp.mm(1) = 14, 'se guarda al cambiar';
  assert pg_temp.cambiar(2, 2, '{"marca":"N","profundidad_inicial_mm":16}') = 'ok' and pg_temp.mm(2) = 16, 'sucursal cambia con mm';
  assert pg_temp.cambiar(1, 3, '{"marca":"N"}') = 'ok' and pg_temp.mm(3) is null, 'cambio: es opcional';
end
$$;

rollback;
