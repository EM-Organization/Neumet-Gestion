-- stock_cubierta_editar (migración 20261222020000): la quema se completa si falta y después no se cambia; sin duplicados
-- dentro del cliente. Cliente propio 1260. Todo en una transacción que se revierte.
begin;

insert into auth.users (id, email) values ('f1260000-0000-0000-0000-000000000001', 'g126@t'), ('f1260000-0000-0000-0000-000000000002', 'o126@t');
insert into public.clientes (id, nombre) values (1260, 'Cliente 126'), (1261, 'Otro 126');
insert into public.perfiles (user_id, rol, cliente_id) values
  ('f1260000-0000-0000-0000-000000000001', 'cliente', 1260),
  ('f1260000-0000-0000-0000-000000000002', 'cliente', 1261);
insert into public.neumaticos (id, cliente_id, idneumatico, estado, marca, condicion, numero_quema) overriding system value values
  (126001, 1260, 'T126-1', 'almacenado', 'Michelin', 'usado', null),
  (126002, 1260, 'T126-2', 'almacenado', 'Michelin', 'usado', 'Q-126');

create function pg_temp.como(p uuid, sql text) returns text language plpgsql as $$
declare r text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute sql; r := 'ok';
  exception when others then r := sqlstate;
  end;
  execute 'reset role';
  return r;
end
$$;
create function pg_temp.editar(u int, id bigint, quema text) returns text language sql as $$
  select pg_temp.como(('f1260000-0000-0000-0000-00000000000' || u)::uuid,
    format('select public.stock_cubierta_editar(%s, %L::jsonb)', id, jsonb_build_object('numero_quema', quema))) $$;

do $$
begin
  assert pg_temp.editar(2, 126001, 'X-1') = '42501', 'otro cliente no edita';
  assert pg_temp.editar(1, 126001, '  ') = '22023', 'vacía no';
  assert pg_temp.editar(1, 126001, repeat('9', 41)) = '22023', 'más de 40 no';
  assert pg_temp.editar(1, 126001, 'q-126') = '23505', 'no repite la de otro neumático del cliente';
  assert pg_temp.editar(1, 126001, ' A-77 ') = 'ok', 'completa la quema vacía';
  assert (select numero_quema from public.neumaticos where id = 126001) = 'A-77', 'queda sin espacios';
  assert pg_temp.editar(1, 126001, 'B-88') = '22023', 'ya cargada no se cambia';
  assert pg_temp.editar(1, 126002, 'B-88') = '22023', 'la que ya venía cargada tampoco';
end
$$;

rollback;
