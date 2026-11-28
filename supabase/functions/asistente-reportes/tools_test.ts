import { assert, assertEquals } from 'jsr:@std/assert@1';
import type { ConsultaSelect, Contexto, Rest, ResultadoRest } from './contrato.ts';
import { describirDatos, ejecutarTool, PAGINA, PAGINAS_MAXIMAS, toolsParaRol } from './tools.ts';
import { crearSesion } from './sesion.ts';

const base = {
  usoId: 1,
  clienteId: 7,
  clienteNombre: 'Cliente demo',
  sucursalId: null,
  sucursalNombre: null,
  monedaDefault: 'USD',
  hoy: '2026-11-27',
};
const GLOBAL: Contexto = { ...base, rol: 'global', costosVisibles: true };
const SUCURSAL: Contexto = { ...base, rol: 'sucursal', sucursalId: 3, sucursalNombre: 'Norte', costosVisibles: false };

type Responder = (consulta: ConsultaSelect) => ResultadoRest;
const SIN_FILAS: Responder = () => ({ ok: true, filas: [] });

/** `Rest` falso: registra cada consulta y responde con `select` o `rpc`. Ninguna prueba llega a PostgREST. */
function fakeRest(select: Responder = SIN_FILAS, rpc: Responder = SIN_FILAS) {
  const consultas: ConsultaSelect[] = [];
  const rpcs: Array<{ fn: string; args: Record<string, unknown> }> = [];
  const rest: Rest = {
    select(consulta) {
      consultas.push(consulta);
      return Promise.resolve(select(consulta));
    },
    rpc(fn, args) {
      rpcs.push({ fn, args });
      return Promise.resolve(rpc({ recurso: fn, columnas: '', filtros: [], limite: 0 }));
    },
  };
  return { rest, consultas, rpcs };
}

const contenido = (salida: { contenido: string }) => JSON.parse(salida.contenido);
const nombres = (ctx: Contexto) => toolsParaRol(ctx).map((tool) => tool.function.name);
const bytes = (texto: string) => new TextEncoder().encode(texto).length;
const ejecutar = (nombre: string, argumentos: string, ctx: Contexto, rest: Rest, sesion = crearSesion()) =>
  ejecutarTool(nombre, argumentos, ctx, rest, sesion);

/** Respuesta de asistente_consultar. */
const pagina = (filas: unknown[], extra: Record<string, unknown> = {}): ResultadoRest => ({
  ok: true,
  filas: [{ total_filas: filas.length, total_vehiculos: null, total_grupos: null, hay_mas: false, filas, ...extra }],
});
const consultaDe = (args: Record<string, unknown>) => args.p_consulta as Record<string, unknown>;

const COMUNES = [
  'cobertura_flota',
  'consultar_datos',
  'estado_flota',
  'alertas_activas',
  'mediciones_recientes',
  'vehiculos_listar',
  'ficha_cubierta',
  'historial_movimientos',
  'plan_de_trabajo',
  'proyeccion_retiros',
  'calidad_de_datos',
  'calcular_comparacion',
  'ayuda_plataforma',
  'armar_informe',
  'pedir_aclaracion',
];

Deno.test('cada rol declara solo sus tools: sucursal sin costos, bajas ni recauchutados', () => {
  assertEquals(
    new Set(nombres(GLOBAL)),
    new Set([...COMUNES, 'bajas_y_renovaciones', 'rendimiento_descartadas', 'cpk_por_grupo', 'reporte_periodo']),
  );
  assertEquals(new Set(nombres(SUCURSAL)), new Set(COMUNES));
});

Deno.test('la descripción de los datos oculta costos y recauchutados a sucursal', async () => {
  const def = { descripcion: 'd.', campos: { quema: [] }, metricas: { cubiertas: [] } };
  const { rest } = fakeRest(SIN_FILAS, () => ({
    ok: true,
    filas: [{ cubiertas: def, recauchutados: def, costos: { ...def, costos: true } }],
  }));
  const global = await describirDatos(GLOBAL, rest);
  assert(global.includes('- costos') && global.includes('- recauchutados'));
  const sucursal = await describirDatos(SUCURSAL, rest);
  assert(sucursal.includes('- cubiertas') && !sucursal.includes('costos') && !sucursal.includes('recauchutados'));
});

Deno.test('consultar_datos: sucursal no consulta costos ni recauchutados', async () => {
  const { rest, rpcs } = fakeRest();
  for (const tema of ['costos', 'recauchutados']) {
    const salida = await ejecutar('consultar_datos', JSON.stringify({ tema }), SUCURSAL, rest);
    assertEquals(contenido(salida), { error: 'sin_permiso' }, tema);
  }
  assertEquals(rpcs.length, 0);
});

Deno.test('estado_flota ignora cliente_id del modelo y traduce los filtros', async () => {
  const { rest, rpcs } = fakeRest(SIN_FILAS, () => pagina([]));
  const salida = await ejecutar(
    'estado_flota',
    '{"limite":5,"cliente_id":99,"estado":"desgaste_limite","dias_sin_medir_minimo":30}',
    GLOBAL,
    rest,
  );
  assertEquals(salida.fuente?.tool, 'estado_flota');
  assertEquals(rpcs.length, 1);
  assertEquals(rpcs[0].fn, 'asistente_consultar');
  assertEquals(rpcs[0].args.p_cliente_id, 7);
  assertEquals(consultaDe(rpcs[0].args).limite, 5);
  assertEquals(consultaDe(rpcs[0].args).filtros, [
    { campo: 'estado', op: 'igual', valor: 'desgaste_limite' },
    { campo: 'dias_sin_medir', op: 'mayor_igual', valor: 30 },
  ]);
});

Deno.test('argumentos inválidos no llaman a rest y dicen el campo', async () => {
  const { rest, consultas, rpcs } = fakeRest();
  const casos: Array<[string, string]> = [['{"estado":"roto"}', 'estado'], ['{"otra":1}', 'otra'], ['no json', 'json']];
  for (const [argumentos, detalle] of casos) {
    assertEquals(contenido(await ejecutar('estado_flota', argumentos, GLOBAL, rest)), {
      error: 'argumento_invalido',
      detalle,
    });
  }
  assertEquals([consultas.length, rpcs.length], [0, 0]);
});

Deno.test('flota que supera la página: encadena páginas y los totales son exactos', async () => {
  const total = PAGINA + 150;
  const filas = Array.from({ length: total }, (_, i) => ({ vehiculo_id: i + 1, vehiculo: `Camión ${i + 1}` }));
  let llamadas = 0;
  const { rest, rpcs } = fakeRest(SIN_FILAS, () => {
    const desde = llamadas++ * PAGINA;
    return pagina(filas.slice(desde, desde + PAGINA), {
      total_filas: total,
      total_vehiculos: total,
      hay_mas: desde + PAGINA < total,
    });
  });
  const sesion = crearSesion();
  const salida = await ejecutar('estado_flota', '{}', GLOBAL, rest, sesion);
  assertEquals(rpcs.map((r) => consultaDe(r.args).pagina), [1, 2]);
  assertEquals(contenido(salida).totales, { total_filas: total, total_vehiculos: total });
  assertEquals(sesion.resultados.get('r1')!.tablas[0].filas.length, total);
  assertEquals(salida.fuente?.total, total);
  assertEquals(sesion.vehiculos.size, total);
});

Deno.test('más filas que el máximo de páginas: se corta, queda recortado y el total sigue exacto', async () => {
  const bloque = Array.from({ length: PAGINA }, (_, i) => ({ vehiculo_id: i }));
  const { rest, rpcs } = fakeRest(SIN_FILAS, () => pagina(bloque, { total_filas: 9000, hay_mas: true }));
  const salida = await ejecutar('estado_flota', '{}', GLOBAL, rest);
  assertEquals(rpcs.length, PAGINAS_MAXIMAS);
  assertEquals(contenido(salida).recortado, true);
  assertEquals(contenido(salida).totales.total_filas, 9000);
});

Deno.test('cobertura_flota: flota grande, lista en dos partes, totales intactos y bajo 30 KB', async () => {
  const vehiculos = Array.from({ length: PAGINA + 20 }, (_, i) => ({
    vehiculo_id: i + 1,
    vehiculo: `Camión ${i + 1} ${'x'.repeat(100)}`,
    posiciones_sin_cubierta: [1, 2],
  }));
  const totales = { vehiculos_sin_distribucion: 2, vehiculos_con_faltantes: PAGINA + 20 };
  let n = 0;
  const { rest, rpcs } = fakeRest(SIN_FILAS, () => {
    const desde = n++ * PAGINA;
    return {
      ok: true,
      filas: [{
        totales,
        total_vehiculos_lista: vehiculos.length,
        hay_mas: desde + PAGINA < vehiculos.length,
        vehiculos: vehiculos.slice(desde, desde + PAGINA),
        sin_distribucion: [{ vehiculo_id: 900 }, { vehiculo_id: 901 }],
      }],
    };
  });
  const sesion = crearSesion();
  const salida = await ejecutar('cobertura_flota', '{}', GLOBAL, rest, sesion);
  assertEquals(rpcs.length, 2);
  assertEquals(rpcs[0].args.p_solo_faltantes, true);
  assert(bytes(salida.contenido) <= 30 * 1024, String(bytes(salida.contenido)));
  const cuerpo = contenido(salida);
  assertEquals(cuerpo.totales, totales);
  assertEquals(cuerpo.recortado, true);
  assertEquals(cuerpo.tablas.vehiculos.total, vehiculos.length);
  // El informe tiene todas las filas aunque el modelo vea menos.
  assertEquals(sesion.resultados.get('r1')!.tablas[0].filas.length, vehiculos.length);
  assertEquals(sesion.resultados.get('r1')!.tablas[0].filas[0].posiciones_sin_cubierta, '1, 2');
  assertEquals(sesion.resultados.get('r1')!.tablas[1].filas.length, 2);
});

Deno.test('calcular_comparacion usa cifras de resultados anteriores, sin consultar', async () => {
  const { rest, rpcs } = fakeRest(SIN_FILAS, () => pagina([{ km: 200, n: 8 }, { km: 250, n: 3 }]));
  const sesion = crearSesion();
  await ejecutar('consultar_datos', '{"tema":"cubiertas"}', GLOBAL, rest, sesion);
  const salida = await ejecutar(
    'calcular_comparacion',
    '{"resultado_a":"r1","columna_a":"km","muestra_a":"n","resultado_b":"r1.filas","columna_b":"km","fila_b":2}',
    GLOBAL,
    rest,
    sesion,
  );
  assertEquals(rpcs.length, 1);
  assertEquals(contenido(salida).tablas.comparacion.filas[0], [200, 250, 50, 25, 8, null]);
  const mala = await ejecutar(
    'calcular_comparacion',
    '{"resultado_a":"r9","columna_a":"km","resultado_b":"r1","columna_b":"km"}',
    GLOBAL,
    rest,
    sesion,
  );
  assertEquals(contenido(mala).error, 'argumento_invalido');
});

Deno.test('cpk_por_grupo: sucursal recibe sin_permiso sin llamar a rest; global llama a la RPC sin cliente_id', async () => {
  const sucursal = fakeRest();
  const negada = await ejecutar('cpk_por_grupo', '{"grupo":"marca"}', SUCURSAL, sucursal.rest);
  assertEquals(negada.contenido, '{"error":"sin_permiso"}');
  assertEquals(negada.fuente, null);
  assertEquals(sucursal.rpcs.length, 0);

  const filaRpc = { grupo: 'marca', clave: 'Michelin', cliente_id: 7, moneda: 'USD', cpk: 0.12, n_neumaticos: 8 };
  const global = fakeRest(SIN_FILAS, () => ({ ok: true, filas: [filaRpc] }));
  const salida = await ejecutar(
    'cpk_por_grupo',
    '{"grupo":"marca","desde":"2026-07-01","hasta":"2026-09-30"}',
    GLOBAL,
    global.rest,
  );
  assertEquals(global.rpcs, [
    {
      fn: 'cpk_por_grupo',
      args: { p_grupo: 'marca', p_desde: '2026-07-01', p_hasta: '2026-09-30', p_cliente_id: 7 },
    },
  ]);
  const cuerpo = contenido(salida);
  assertEquals(cuerpo.tablas.grupos.filas.length, 1);
  assert(!cuerpo.tablas.grupos.columnas.includes('cliente_id'));
  assertEquals(salida.fuente?.desde, '2026-07-01');
});

Deno.test('cpk_por_grupo con grupo fuera de la lista es argumento_invalido', async () => {
  const { rest, rpcs } = fakeRest();
  const salida = await ejecutar('cpk_por_grupo', '{"grupo":"precio"}', GLOBAL, rest);
  assertEquals(contenido(salida), { error: 'argumento_invalido', detalle: 'grupo' });
  assertEquals(rpcs.length, 0);
});

Deno.test('mediciones_recientes valida fechas y el rango de 730 días', async () => {
  const invalidos = [
    '{"hasta":"2026-10-31"}',
    '{"desde":"2026-02-30","hasta":"2026-03-01"}',
    '{"desde":"2026-10-31","hasta":"2026-10-01"}',
    '{"desde":"2025-01-01","hasta":"2027-01-02"}',
  ];
  for (const argumentos of invalidos) {
    const { rest, rpcs } = fakeRest();
    const salida = await ejecutar('mediciones_recientes', argumentos, GLOBAL, rest);
    assertEquals(contenido(salida).error, 'argumento_invalido', argumentos);
    assertEquals(rpcs.length, 0, argumentos);
  }

  const octubre = fakeRest(SIN_FILAS, () => pagina([]));
  const salida = await ejecutar(
    'mediciones_recientes',
    '{"desde":"2026-10-01","hasta":"2026-10-31"}',
    GLOBAL,
    octubre.rest,
  );
  assertEquals(consultaDe(octubre.rpcs[0].args).filtros, [
    { campo: 'fecha', op: 'mayor_igual', valor: '2026-10-01' },
    { campo: 'fecha', op: 'menor_igual', valor: '2026-10-31' },
  ]);
  assertEquals(salida.fuente?.desde, '2026-10-01');
});

Deno.test('vehiculos_listar prueba nombre, patente y número hasta encontrar', async () => {
  let n = 0;
  const { rest, rpcs } = fakeRest(SIN_FILAS, () => pagina(n++ === 0 ? [] : [{ vehiculo_id: 1 }]));
  await ejecutar('vehiculos_listar', '{"texto":"ABC"}', GLOBAL, rest);
  assertEquals(
    rpcs.map((r) => (consultaDe(r.args).filtros as Array<{ campo: string }>)[0].campo),
    ['vehiculo', 'patente'],
  );
});

Deno.test('ficha_cubierta pide costos solo a quien los ve y rechaza quemas con comodines', async () => {
  const respuestas: Record<string, unknown[]> = {
    neumaticos: [{ id: 11, numero_quema: 'A-12', vehiculos: { nombre: 'Camión 1', patente: 'AAA111' } }],
    eventos_neumatico: [],
    v_km_cubierta: [{ km_totales: 1000 }],
    v_costo_cubierta: [{ moneda: 'USD', costo_total: 50 }],
  };
  const select: Responder = (consulta) => ({ ok: true, filas: respuestas[consulta.recurso] ?? [] });

  const global = fakeRest(select);
  await ejecutar('ficha_cubierta', '{"quema":"A-12"}', GLOBAL, global.rest);
  assertEquals(global.consultas[0].recurso, 'neumaticos');
  assert(global.consultas[0].filtros.some(([col, val]) => col === 'cliente_id' && val === 'eq.7'));
  assert(global.consultas[0].filtros.some(([col, val]) => col === 'numero_quema' && val === 'ilike.A-12'));
  assert(global.consultas.some((c) => c.recurso === 'v_costo_cubierta'));

  const sucursal = fakeRest(select);
  const salida = await ejecutar('ficha_cubierta', '{"quema":"A-12"}', SUCURSAL, sucursal.rest);
  assert(!sucursal.consultas.some((c) => c.recurso === 'v_costo_cubierta'));
  assertEquals(contenido(salida).nota, 'Costos: sin_permiso.');
  assert(!('costos' in contenido(salida).tablas));

  for (const quema of ['x%', 'a'.repeat(31)]) {
    const rechazo = fakeRest(select);
    const malo = await ejecutar('ficha_cubierta', JSON.stringify({ quema }), GLOBAL, rechazo.rest);
    assertEquals(contenido(malo).error, 'argumento_invalido', quema);
    assertEquals(rechazo.consultas.length, 0);
  }
});

Deno.test('errores de rest: 42501 es sin_permiso; 22023 trae el motivo; otro código no expone nada', async () => {
  const denegado = fakeRest(SIN_FILAS, () => ({ ok: false, status: 403, code: '42501' }));
  assertEquals((await ejecutar('estado_flota', '{}', GLOBAL, denegado.rest)).contenido, '{"error":"sin_permiso"}');

  const invalido = fakeRest(SIN_FILAS, () => ({ ok: false, status: 400, code: '22023', mensaje: 'campo: marcas' }));
  assertEquals(contenido(await ejecutar('consultar_datos', '{"tema":"cubiertas"}', GLOBAL, invalido.rest)), {
    error: 'argumento_invalido',
    detalle: 'campo: marcas',
  });

  const fallo = fakeRest(SIN_FILAS, () => ({ ok: false, status: 400, code: 'PGRST100' }));
  const salida = await ejecutar('estado_flota', '{}', GLOBAL, fallo.rest);
  assertEquals(contenido(salida).error, 'consulta_fallida');
  assert(!salida.contenido.includes('PGRST100'));
  assertEquals(salida.fuente, null);
});

Deno.test('nombre desconocido es tool_desconocida', async () => {
  const { rest, consultas } = fakeRest();
  assertEquals(contenido(await ejecutar('borrar_todo', '{}', GLOBAL, rest)), { error: 'tool_desconocida' });
  assertEquals(consultas.length, 0);
});
