// Proyección de km y resumen del parque (domain/seguimiento.js, domain/parque.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analizar, filtrarSeguimiento, resumenSeguimiento, seguimientoCsv, tipoTexto } from '../../assets/js/domain/seguimiento.js';
import { resumenParque } from '../../assets/js/domain/parque.js';

const base = {
  vehiculo: '377', patente: 'AB 12', posicion: 1, marca: 'Michelin', vida: 0, recauchutado: false,
  profundidad_inicial_mm: 16, minimo: 10, umbral_retiro_mm: 3, km_previos: 0, km_totales: 30000, km_confiable: true,
};

test('proyección: km por mm de lo gastado, hasta el umbral de retiro', () => {
  const r = analizar(base);
  assert.deepEqual([r.kmPorMm, r.kmRestantes, r.kmProyectados, r.falta], [5000, 35000, 65000, []]);
  assert.equal(analizar({ ...base, minimo: 2 }).kmRestantes, 0); // bajo el umbral no quedan km, nunca negativos
});

test('sin datos suficientes no se proyecta y se dice qué falta', () => {
  const falta = cambios => analizar({ ...base, ...cambios }).falta;
  assert.deepEqual(falta({ profundidad_inicial_mm: null }), ['profundidad inicial']);
  assert.deepEqual(falta({ km_confiable: false }), ['km recorridos (odómetro)']);
  assert.deepEqual(falta({ en_revision: true }), ['resolver la última medición, en revisión']);
  assert.deepEqual(falta({ minimo: null }), ['medición de las tres huellas']);
  assert.deepEqual(falta({ minimo: 16 }), ['que la huella haya bajado desde la inicial']);
  assert.deepEqual(falta({ posicion: 99 }), ['es el auxilio: no rueda']);
  assert.equal(analizar({ ...base, km_confiable: false }).kmProyectados, null);
});

test('recauchutado: los km de vidas anteriores no cuentan como de la vida actual', () => {
  const recap = { ...base, recauchutado: true, vida: 1 };
  assert.equal(analizar(recap).kmVida, 30000); // sin km previos ni recauchutado aquí: todo es de esta vida
  assert.deepEqual(analizar({ ...recap, km_previos: 5000 }).falta, ['km desde el último recauchutado']);
  assert.deepEqual(analizar({ ...recap, recauchutado_en_plataforma: true }).falta, ['km desde el último recauchutado']);
});

test('km acumulados: sin odómetro se muestra lo que ya traía, como mínimo', () => {
  const r = analizar({ ...base, km_confiable: false, km_totales: null, km_previos: 46346 });
  assert.deepEqual([r.kmAcumulados, r.kmAcumuladosMinimo, r.kmVida], [46346, true, null]);
});

test('filtros, resumen y CSV', () => {
  const filas = [analizar(base), analizar({ ...base, patente: 'ZZ-9', marca: 'kunlun ', recauchutado: true, vida: 2, profundidad_inicial_mm: null, km_previos: 10 })];
  assert.equal(filtrarSeguimiento(filas, { texto: 'ab12' }).length, 1);
  assert.equal(filtrarSeguimiento(filas, { marca: 'KUNLUN' }).length, 1);
  assert.equal(filtrarSeguimiento(filas, { tipo: 'recap' }).length, 1);
  assert.equal(filtrarSeguimiento(filas, { tipo: 'sinRecap', marca: 'KUNLUN' }).length, 0);
  const r = resumenSeguimiento(filas);
  assert.deepEqual([r.total, r.conProyeccion], [2, 1]);
  assert.equal(tipoTexto(filas[1]), 'Recauchutado 2');
  assert.match(seguimientoCsv(filas), /profundidad inicial; km desde el último recauchutado/);
});

test('parque: totales por estado fijos y desglose según el filtro', () => {
  const filas = [
    { grupo: 'montados', marca: 'A', recauchutado: false, n: 6 }, { grupo: 'montados', marca: 'A', recauchutado: true, n: 2 },
    { grupo: 'stock', marca: 'B', recauchutado: true, n: 3 }, { grupo: 'bajas', marca: 'B', recauchutado: false, n: 1 },
  ];
  const todo = resumenParque(filas);
  assert.deepEqual(todo.porGrupo, { montados: 8, stock: 3, bajas: 1 });
  assert.deepEqual([todo.total, todo.recap, todo.sinRecap, todo.pctRecap, todo.pctSinRecap], [12, 5, 7, 42, 58]);
  assert.deepEqual(todo.marcas.map(m => [m.marca, m.sinRecap, m.recap, m.total]), [['A', 6, 2, 8], ['B', 1, 3, 4]]);
  assert.deepEqual(resumenParque(filas, 'stock').porGrupo, todo.porGrupo);
  assert.equal(resumenParque(filas, 'stock').total, 3);
  assert.equal(resumenParque([]).pctSinRecap, 0);
});

test('alertas: «neumático» y un solo decimal en el texto que arma la base', async () => {
  const { detalleAlerta } = await import('../../assets/js/domain/alertas.js');
  assert.equal(detalleAlerta({ tipo: 'irregular', mensaje: 'Revisar la cubierta: 2,1 mm de diferencia entre huellas (máximo 2 mm)' }),
    '2,1 mm de diferencia entre huellas (máximo 2 mm)');
  assert.equal(detalleAlerta({ tipo: 'limite', mensaje: 'Desgaste límite: 0.12 mm' }), 'mide 0.1 mm');
  assert.equal(detalleAlerta({ tipo: 'limite', mensaje: 'Desgaste límite: 2,99 mm' }), 'mide 2,9 mm');
});

test('alertas: filtro por urgencia y agrupado por coche, primero el que más tiene para cambiar', async () => {
  const { filtrarPorProblema, ordenarParaAtender } = await import('../../assets/js/domain/alertas.js');
  const a = (vehiculo_id, tipo, posicion, abierta_at) => ({ vehiculo_id, vehiculo_nombre: String(vehiculo_id), tipo, posicion, abierta_at });
  const lista = [a(2, 'irregular', 1, '2026-01-01'), a(1, 'limite', 2, '2026-03-01'), a(2, 'limite', 3, '2026-02-01'), a(1, 'limite', 1, '2026-04-01')];
  assert.deepEqual(ordenarParaAtender(lista).map(x => `${x.vehiculo_id}-${x.posicion}`), ['1-1', '1-2', '2-3', '2-1']);
  assert.deepEqual(ordenarParaAtender(lista, 'antiguas').map(x => x.abierta_at.slice(5, 7)), ['01', '02', '03', '04']);
  assert.equal(filtrarPorProblema(lista, 'sev:cambiar').length, 3);
  assert.equal(filtrarPorProblema(lista, 'sev:revisar').length, 1);
  assert.equal(filtrarPorProblema(lista, 'irregular').length, 1);
});

test('stock: la quema se envía solo si el neumático no tenía; km imposibles señalados', async () => {
  const { validarEdicion, traducirErrorStock } = await import('../../assets/js/domain/stock-cubiertas.js');
  const { kmDudoso } = await import('../../assets/js/domain/quema.js');
  const form = { marca: 'M', modelo: '', fechaCompra: '', precio: '', medida: '', dot: '', mmIniciales: '', proveedor: '', factura: '', soporte: '', condicion: '', quema: ' A-77 ' };
  assert.equal(validarEdicion({ id: 1, marca: 'M', numero_quema: null }, form).args.p_datos.numero_quema, 'A-77');
  assert.equal(validarEdicion({ id: 1, marca: 'M', numero_quema: 'B-1' }, form).ok, false); // nada que guardar
  assert.match(traducirErrorStock({ code: '22023', message: 'el neumático ya tiene número de quema y no se edita' }), /ya tiene número de quema/);
  assert.deepEqual([kmDudoso(2393517), kmDudoso(1000000), kmDudoso(null)], [true, false, false]);
});

test('odómetros: solo números, no baja y los saltos grandes se confirman', async () => {
  const { validarLectura, filtrarYOrdenar } = await import('../../assets/js/domain/odometros.js');
  assert.deepEqual(validarLectura(null, '125.300'), { ok: true, valor: 125300 });
  assert.equal(validarLectura(1000, '999').ok, false);
  assert.equal(validarLectura(1000, '12a').ok, false);
  assert.equal(validarLectura(1000, '200000').confirmar, true);
  assert.equal(validarLectura(1000, '200000', true).ok, true);
  assert.deepEqual(filtrarYOrdenar([{ nombre: '101' }, { nombre: '26' }]).map(v => v.nombre), ['26', '101']);
  assert.equal(filtrarYOrdenar([{ nombre: '101', patente: 'AB 1' }], 'ab1').length, 1);
});

