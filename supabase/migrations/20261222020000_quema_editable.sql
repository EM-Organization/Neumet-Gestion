-- Stock: completar el número de quema cuando está vacío (los neumáticos importados llegaron sin quema).
-- Mismo cuerpo que stock_cubierta_editar de 20261126100000, más la clave 'numero_quema'; una quema cargada no se cambia.
-- Depende de: 20261110000000 (índice único de quema por cliente) y 20261126100000. No modifica datos.

create or replace function public.stock_cubierta_editar(p_id bigint, p_datos jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $$
declare
  v_n      public.neumaticos%rowtype;
  v_marca  text;
  v_modelo text;
  v_fecha  date;
  v_precio numeric(12,2);
  v_cond   text;
  v_k      text;
  v_txt    text;
  v_compra jsonb;
  v_dot    text;
  v_medida text;
  v_mm     numeric(4,1);
  v_prov   text;
  v_fact   text;
  v_sop    text;
  v_quema  text;
begin
  select * into v_n from public.stock_cubierta_autorizar_por_id(p_id);
  if p_datos is null or jsonb_typeof(p_datos) <> 'object' then
    raise exception 'datos inválidos' using errcode = '22023';
  end if;
  for v_k in select jsonb_object_keys(p_datos) loop
    if v_k not in ('marca', 'modelo', 'fecha_compra', 'precio', 'condicion',
                   'numero_quema', 'dot', 'medida', 'profundidad_inicial_mm', 'proveedor', 'factura', 'soporte') then
      raise exception 'campo no editable: %', v_k using errcode = '22023';
    end if;
  end loop;

  v_marca := v_n.marca; v_modelo := v_n.modelo; v_fecha := v_n.fecha_compra;
  v_precio := v_n.precio_unidad; v_cond := v_n.condicion;
  v_dot := v_n.dot; v_medida := v_n.medida; v_mm := v_n.profundidad_inicial_mm;
  v_prov := v_n.proveedor; v_fact := v_n.factura; v_sop := v_n.soporte;
  v_quema := v_n.numero_quema;

  -- La quema identifica al neumático: se completa si falta; una vez cargada no se cambia.
  if p_datos ? 'numero_quema' then
    if nullif(btrim(coalesce(v_n.numero_quema, '')), '') is not null then
      raise exception 'el neumático ya tiene número de quema y no se edita' using errcode = '22023';
    end if;
    if jsonb_typeof(p_datos -> 'numero_quema') <> 'string' or nullif(btrim(p_datos ->> 'numero_quema'), '') is null then
      raise exception 'indicar el número de quema' using errcode = '22023';
    end if;
    v_quema := btrim(p_datos ->> 'numero_quema');
    if length(v_quema) > 40 then
      raise exception 'número de quema demasiado largo (máx. 40)' using errcode = '22023';
    end if;
  end if;

  if p_datos ? 'marca' then
    if jsonb_typeof(p_datos -> 'marca') <> 'string' then
      raise exception 'marca inválida' using errcode = '22023';
    end if;
    v_marca := nullif(btrim(p_datos ->> 'marca'), '');
    if v_marca is null then
      raise exception 'indicar la marca' using errcode = '22023';
    end if;
  end if;
  if p_datos ? 'modelo' then
    if jsonb_typeof(p_datos -> 'modelo') not in ('string', 'null') then
      raise exception 'modelo inválido' using errcode = '22023';
    end if;
    v_modelo := nullif(btrim(coalesce(p_datos ->> 'modelo', '')), '');
  end if;
  if length(v_marca) > 60 or length(coalesce(v_modelo, '')) > 60 then
    raise exception 'marca o modelo demasiado largos (máx. 60)' using errcode = '22023';
  end if;
  if p_datos ? 'fecha_compra' then
    if jsonb_typeof(p_datos -> 'fecha_compra') not in ('string', 'null') then
      raise exception 'fecha de compra inválida' using errcode = '22023';
    end if;
    v_fecha := nullif(btrim(coalesce(p_datos ->> 'fecha_compra', '')), '')::date;
    if v_fecha > current_date + 1 then
      raise exception 'la fecha de compra no puede ser futura' using errcode = '23514';
    end if;
  end if;
  if p_datos ? 'precio' then
    if jsonb_typeof(p_datos -> 'precio') not in ('number', 'null') then
      raise exception 'precio inválido' using errcode = '22023';
    end if;
    v_txt := p_datos ->> 'precio';
    if v_txt is null then
      v_precio := null;
    else
      if v_txt::numeric < 0 or v_txt::numeric >= 10000000000 then
        raise exception 'precio fuera de rango' using errcode = '23514';
      end if;
      v_precio := round(v_txt::numeric, 2);
    end if;
  end if;
  if p_datos ? 'condicion' then
    if jsonb_typeof(p_datos -> 'condicion') <> 'string'
       or (p_datos ->> 'condicion') not in ('reparado', 'recauchutado') then
      raise exception 'condición inválida: solo reparado o recauchutado' using errcode = '22023';
    end if;
    v_cond := p_datos ->> 'condicion';
  end if;

  -- Datos de compra: los que no vienen en p_datos no se tocan; null o texto vacío borran el dato.
  -- El helper valida las claves presentes antes de asignarlas.
  v_compra := (select coalesce(jsonb_object_agg(k.clave, p_datos -> k.clave), '{}'::jsonb)
                 from unnest(array['dot', 'medida', 'profundidad_inicial_mm', 'proveedor', 'factura', 'soporte'])
                      as k(clave)
                where p_datos ? k.clave);
  perform public.stock_compra_validar(v_compra);
  if p_datos ? 'dot' then v_dot := nullif(btrim(p_datos ->> 'dot'), ''); end if;
  if p_datos ? 'medida' then v_medida := nullif(btrim(p_datos ->> 'medida'), ''); end if;
  if p_datos ? 'profundidad_inicial_mm' then
    v_mm := round(nullif(btrim(p_datos ->> 'profundidad_inicial_mm'), '')::numeric, 1);
  end if;
  if p_datos ? 'proveedor' then v_prov := nullif(btrim(p_datos ->> 'proveedor'), ''); end if;
  if p_datos ? 'factura' then v_fact := nullif(btrim(p_datos ->> 'factura'), ''); end if;
  if p_datos ? 'soporte' then v_sop := nullif(btrim(p_datos ->> 'soporte'), ''); end if;

  begin
    update public.neumaticos
       set marca = v_marca, modelo = v_modelo, fecha_compra = v_fecha, precio_unidad = v_precio, condicion = v_cond,
           dot = v_dot, medida = v_medida, profundidad_inicial_mm = v_mm, proveedor = v_prov,
           factura = v_fact, soporte = v_sop, numero_quema = v_quema
     where id = p_id;
  exception when unique_violation then
    raise exception 'Ya existe una cubierta con la quema %', v_quema using errcode = '23505';
  end;

  if v_cond is distinct from v_n.condicion then
    insert into public.eventos_neumatico
      (cliente_id, vehiculo_id, neumatico_id, idneumatico, tipo, notas, created_by)
    values (v_n.cliente_id, null, v_n.id, v_n.idneumatico, 'cambio_condicion',
            'Condición: ' || v_n.condicion || ' → ' || v_cond, auth.uid());
  end if;
  insert into public.audit_log (actor_id, actor_rol, accion, entidad, entidad_id, antes, despues)
  values (auth.uid(), 'cliente',
          'STOCK_CUBIERTA_EDITAR', 'neumaticos', p_id::text,
          jsonb_build_object('marca', v_n.marca, 'modelo', v_n.modelo, 'fecha_compra', v_n.fecha_compra,
                             'precio_unidad', v_n.precio_unidad, 'condicion', v_n.condicion,
                             'numero_quema', v_n.numero_quema),
          jsonb_build_object('marca', v_marca, 'modelo', v_modelo, 'fecha_compra', v_fecha,
                             'precio_unidad', v_precio, 'condicion', v_cond, 'numero_quema', v_quema, 'cliente_id', v_n.cliente_id));
  return jsonb_build_object('id', p_id, 'cliente_id', v_n.cliente_id, 'condicion', v_cond);
end
$$;
revoke all on function public.stock_cubierta_editar(bigint, jsonb) from public, anon;
grant execute on function public.stock_cubierta_editar(bigint, jsonb) to authenticated;
