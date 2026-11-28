// Tests de domain/asistente.js (puro). Ejecutar: npm test
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  recortarHistorial, periodosCerrados, reportesVisibles, preguntaReporte, mensajeError, normalizarRespuesta,
  textoFuente, tablaACsv, turnosCompletados, textoRespuesta, PREGUNTA_ALERTAS,
  datosDeGrafico, leerLineaProgreso, textoCambioMemoria, errorMemoria,
} from '../../assets/js/domain/asistente.js';

const turno = (i, texto = `t${i}`) => ({ rol: i % 2 ? 'asistente' : 'usuario', texto });

describe('recortarHistorial (10 turnos y 16 KB)', () => {
  test('12 turnos: quedan los últimos 10, en orden', () => {
    const turnos = Array.from({ length: 12 }, (_, i) => turno(i + 1));
    assert.deepEqual(recortarHistorial(turnos).map(t => t.texto), ['t3', 't4', 't5', 't6', 't7', 't8', 't9', 't10', 't11', 't12']);
  });
  test('3 turnos de 7000 bytes: quedan los 2 más recientes', () => {
    const grande = 'a'.repeat(7000);
    const turnos = [turno(1, grande), turno(2, grande), turno(3, grande)];
    const salida = recortarHistorial(turnos);
    assert.equal(salida.length, 2);
    assert.deepEqual(salida.map(t => t.rol), [turnos[1].rol, turnos[2].rol]);
  });
  test('un solo turno de 20 000 bytes no entra: lista vacía', () => {
    assert.deepEqual(recortarHistorial([turno(1, 'b'.repeat(20000))]), []);
  });
  test('sin turnos: lista vacía', () => assert.deepEqual(recortarHistorial([]), []));
  test('solo guarda rol y texto', () => {
    assert.deepEqual(recortarHistorial([{ rol: 'usuario', texto: 'hola', extra: 1 }]), [{ rol: 'usuario', texto: 'hola' }]);
  });
});

describe('periodosCerrados', () => {
  test('2026-01-15: último mes 2025-12 y trimestre 2025-T4', () => {
    assert.deepEqual(periodosCerrados('2026-01-15'), { mes: '2025-12', trimestre: '2025-T4' });
  });
  test('2026-04-01: último mes 2026-03 y trimestre 2026-T1', () => {
    assert.deepEqual(periodosCerrados('2026-04-01'), { mes: '2026-03', trimestre: '2026-T1' });
  });
  test('2026-03-31: último mes 2026-02 y trimestre 2025-T4', () => {
    assert.deepEqual(periodosCerrados('2026-03-31'), { mes: '2026-02', trimestre: '2025-T4' });
  });
});

describe('reportes listos', () => {
  test('con costos se ofrecen los cuatro; sin costos no aparecen los del período', () => {
    assert.deepEqual(reportesVisibles(true), ['alertas', 'mensual', 'trimestral', 'descartadas']);
    assert.deepEqual(reportesVisibles(false), ['alertas', 'descartadas']);
  });
  test('la pregunta de alertas es la fija de docs/24', () => {
    assert.equal(preguntaReporte('alertas', '2026-06-15'), PREGUNTA_ALERTAS);
    assert.equal(PREGUNTA_ALERTAS, 'Alertas activas de la flota agrupadas por tipo y severidad, con los vehículos afectados. Usar alertas_activas.');
  });
  test('mensual y trimestral usan el último período cerrado', () => {
    assert.match(preguntaReporte('mensual', '2026-04-01'), /2026-03/);
    assert.match(preguntaReporte('trimestral', '2026-04-01'), /2026-T1/);
  });
  test('id desconocido: sin pregunta', () => assert.equal(preguntaReporte('nada', '2026-04-01'), null));
});

describe('mensajeError', () => {
  test('429: límite diario, sin reintentar', () => {
    assert.deepEqual(mensajeError(429), { texto: 'Se alcanzó el límite de 60 preguntas por día. Volver a intentar mañana.', reintentar: false });
  });
  test('503: no disponible, sin reintentar', () => {
    assert.deepEqual(mensajeError(503), { texto: 'El asistente no está disponible en este momento.', reintentar: false });
  });
  test('403: sin acceso, sin reintentar', () => {
    assert.deepEqual(mensajeError(403), { texto: 'Este perfil no tiene acceso al asistente.', reintentar: false });
  });
  test('401: sesión vencida, sin reintentar', () => {
    assert.deepEqual(mensajeError(401), { texto: 'La sesión venció. Volver a iniciar sesión.', reintentar: false });
  });
  test('400 con cliente_requerido: elegir cliente, sin reintentar', () => {
    assert.deepEqual(mensajeError(400, 'cliente_requerido'), { texto: 'Elegir un cliente.', reintentar: false });
  });
  test('400 pregunta_invalida, 500, 502, 504 y red (0): texto genérico que permite reintentar', () => {
    for (const [status, codigo] of [[400, 'pregunta_invalida'], [500], [502], [504], [0]]) {
      assert.deepEqual(mensajeError(status, codigo), { texto: 'No se pudo generar la respuesta.', reintentar: true }, `status ${status}`);
    }
  });
});

describe('normalizarRespuesta (forma del contrato C2)', () => {
  test('descarta bloques de tipo desconocido y pasa celdas a texto', () => {
    const r = normalizarRespuesta({ ok: true, bloques: [{ tipo: 'imagen', src: 'x' }, { tipo: 'tabla', columnas: ['A'], filas: [[5], [null]] }], fuentes: [], modelo: 'm' });
    assert.equal(r.bloques.length, 1);
    assert.deepEqual(r.bloques[0].filas, [['5'], ['']]);
  });
  test('párrafos con texto; un párrafo sin texto se descarta', () => {
    const r = normalizarRespuesta({ ok: true, bloques: [{ tipo: 'parrafo', texto: 'Hola' }, { tipo: 'parrafo', texto: 7 }], fuentes: [] });
    assert.deepEqual(r.bloques, [{ tipo: 'parrafo', texto: 'Hola' }]);
  });
  test('tope de 20 bloques, 12 columnas y 2000 filas', () => {
    const parrafos = Array.from({ length: 25 }, () => ({ tipo: 'parrafo', texto: 'x' }));
    assert.equal(normalizarRespuesta({ bloques: parrafos }).bloques.length, 20);
    const ancha = { tipo: 'tabla', columnas: Array.from({ length: 15 }, (_, i) => 'c' + i), filas: [Array.from({ length: 15 }, () => 1)] };
    const r = normalizarRespuesta({ bloques: [ancha] });
    assert.equal(r.bloques[0].columnas.length, 12);
    assert.equal(r.bloques[0].filas[0].length, 12);
    const larga = { tipo: 'tabla', columnas: ['A'], filas: Array.from({ length: 2050 }, () => [1]) };
    assert.equal(normalizarRespuesta({ bloques: [larga] }).bloques[0].filas.length, 2000);
  });
  test('sin bloques o nulo: null (forma inválida)', () => {
    assert.equal(normalizarRespuesta(null), null);
    assert.equal(normalizarRespuesta({ ok: true }), null);
    assert.equal(normalizarRespuesta({ bloques: 'texto' }), null);
  });
  test('fuentes y cuota con valores por defecto', () => {
    const r = normalizarRespuesta({ bloques: [], fuentes: [{ tool: 'cpk_por_grupo', filas: '3', recortado: 1 }], cuota: { usadas: 2, limite: 30 } });
    assert.deepEqual(r.fuentes, [{ tool: 'cpk_por_grupo', desde: null, hasta: null, filas: 3, total: null, filtros: '', recortado: false }]);
    assert.deepEqual(r.cuota, { usadas: 2, limite: 30 });
  });
});

describe('tablaACsv (mismo escape que los CSV del panel)', () => {
  test('celdas con «=», separador, comillas y BOM', () => {
    assert.equal(
      tablaACsv(['A', 'B'], [['1', '=cmd'], ['x;y', '"q"']]),
      '﻿A,B\r\n1,\'=cmd\r\nx;y,"""q"""\r\n',
    );
  });
  test('una celda con coma se entrecomilla', () => {
    assert.equal(tablaACsv(['A'], [['uno, dos']]), '﻿A\r\n"uno, dos"\r\n');
  });
});

describe('textoFuente', () => {
  const base = { tool: 'cpk_por_grupo', desde: null, hasta: null, filas: 42, total: null, filtros: '', recortado: false };
  test('con período', () => {
    assert.equal(textoFuente({ ...base, desde: '2026-07-01', hasta: '2026-09-30' }), 'Datos de costo por km, 01/07/2026 a 30/09/2026, 42 filas');
  });
  test('muestra, filtros y recorte', () => {
    assert.equal(textoFuente({ ...base, filas: 2, total: 40, filtros: 'Marca: Michelin', recortado: true }),
      'Datos de costo por km, 2 filas de 40. Filtros: Marca: Michelin. Resultado recortado');
  });
  test('el total no se repite si están todas las filas', () => assert.equal(textoFuente({ ...base, total: 42 }), 'Datos de costo por km, 42 filas'));
  test('una tool desconocida no muestra su nombre interno', () => {
    assert.equal(textoFuente({ ...base, tool: 'otra_tool', filas: 1 }), 'Datos de la plataforma, 1 fila');
  });
});

describe('historial que se envía', () => {
  test('una pregunta sin respuesta no entra; la respuesta se pasa a texto', () => {
    const conversacion = [
      { pregunta: 'uno', respuesta: { bloques: [{ tipo: 'parrafo', texto: 'Respuesta uno' }] }, fallida: false },
      { pregunta: 'dos', respuesta: null, fallida: true },
    ];
    assert.deepEqual(turnosCompletados(conversacion), [
      { rol: 'usuario', texto: 'uno' },
      { rol: 'asistente', texto: 'Respuesta uno' },
    ]);
  });
  test('una tabla se pasa como líneas separadas por « | »', () => {
    assert.equal(textoRespuesta([{ tipo: 'tabla', columnas: ['Marca', 'CPK'], filas: [['Michelin', '0.10']] }]), 'Marca | CPK\nMichelin | 0.10');
  });
});

describe('bloques de un informe', () => {
  const normalizar = bloque => normalizarRespuesta({ bloques: [bloque] }).bloques[0];

  test('gráfico: valores no numéricos quedan sin dato y la tabla de datos lo dice', () => {
    const b = normalizar({ tipo: 'grafico', clase: 'barras', titulo: 'T', etiquetas: ['a', 'b'], ejeX: 'Marca', series: [{ nombre: 'Km', valores: [1200.5, '<svg>'] }] });
    assert.deepEqual(b.series[0].valores, [1200.5, null]);
    assert.deepEqual(datosDeGrafico(b), { columnas: ['Marca', 'Km'], filas: [['a', '1.201'], ['b', 'Sin dato']] });
  });
  test('gráfico sin un solo número o de clase desconocida se descarta', () => {
    const malo = { tipo: 'grafico', etiquetas: ['a'], series: [{ nombre: 's', valores: [null] }] };
    assert.deepEqual(normalizarRespuesta({ bloques: [{ ...malo, clase: 'barras' }, { ...malo, clase: 'torta' }] }).bloques, []);
  });
  test('tabla: los enlaces siguen a su fila y solo se aceptan ids válidos', () => {
    const b = normalizar({ tipo: 'tabla', columnas: ['Vehículo'], filas: ['mala', ['A'], ['B']], vehiculos: [1, '2); x', 3], cubiertas: [null, null, 'Q1'] });
    assert.deepEqual(b.vehiculos, [null, 3]);
    assert.deepEqual(b.cubiertas, [null, 'Q1']);
  });
  test('semáforo: un estado desconocido se descarta y el texto del historial nombra el estado', () => {
    const b = normalizar({ tipo: 'semaforo', elementos: [{ etiqueta: 'A', estado: 'critico', valor: '2 mm' }, { etiqueta: 'B', estado: 'otro' }] });
    assert.equal(b.elementos.length, 1);
    assert.equal(textoRespuesta([b]), 'Crítico: A (2 mm)');
  });
  test('sugerencias, repregunta y memoria con topes', () => {
    const r = normalizarRespuesta({
      bloques: [], sugerencias: ['a', '', 'b', 'c', 'd'], aclaracion: { pregunta: '¿Cuál?', opciones: ['x', 7, 'y'] },
      memoria: { cambios: [{ accion: 'creada', id: 4, texto: 'T' }, { accion: 'otra' }], usada: [{ id: 1, texto: 'U' }] },
    });
    assert.deepEqual(r.sugerencias, ['a', 'b']);
    assert.deepEqual(r.aclaracion, { pregunta: '¿Cuál?', opciones: ['x', 'y'] });
    assert.equal(r.memoria.cambios.length, 1);
    assert.equal(r.memoria.usada[0].texto, 'U');
  });
  test('la repregunta entra al historial y cada turno se acota a 4000 caracteres', () => {
    const respuesta = normalizarRespuesta({ bloques: [{ tipo: 'parrafo', texto: 'x'.repeat(5000) }] });
    const corta = normalizarRespuesta({ bloques: [], aclaracion: { pregunta: '¿Cuál?', opciones: ['A', 'B'] } });
    const turnos = turnosCompletados([{ pregunta: 'p', respuesta }, { pregunta: 'q', respuesta: corta }]);
    assert.equal(turnos[1].texto.length, 4000);
    assert.equal(turnos[3].texto, '¿Cuál? Opciones: A / B');
  });
});

describe('progreso y memoria', () => {
  test('líneas de progreso: paso, final y basura', () => {
    assert.deepEqual(leerLineaProgreso('{"paso":"Consultando"}'), { paso: 'Consultando' });
    assert.deepEqual(leerLineaProgreso('{"fin":{"status":200,"body":{}}}'), { fin: { status: 200, body: {} } });
    for (const linea of ['', 'no es json', '{"otro":1}', 'null']) assert.equal(leerLineaProgreso(linea), null, linea);
  });
  test('avisos de memoria', () => {
    assert.equal(textoCambioMemoria({ accion: 'creada', texto: 'Llamar «coche» al vehículo' }), 'Guardado en la memoria: «Llamar «coche» al vehículo»');
    assert.equal(textoCambioMemoria({ accion: 'rechazada', texto: '', motivo: 'La memoria no guarda claves.' }), 'No se guardó en la memoria. La memoria no guarda claves.');
  });
  test('errores de la base en palabras; uno desconocido da null', () => {
    assert.equal(errorMemoria({ code: '23514', message: 'precios_o_costos' }), 'La memoria no guarda precios ni costos.');
    assert.match(errorMemoria({ code: '54000' }), /llena/);
    assert.equal(errorMemoria({ code: 'XX000' }), null);
  });
});
