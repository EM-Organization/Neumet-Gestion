import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validarCambio, traducirErrorCambio, traducirErrorRotacion, stockDisponible, validarRotacion, avisoRotacion, DESTINOS, nombrePos, etiquetaVida,
  validarRotacionDisco, avisoRotacionDisco, traducirErrorAlineacion, validarDatosRotacion, validarDatosRotacionDisco, validarDatosAlineacion, validarAlineacion, avisoAlineacion } from '../../assets/js/domain/cambio-neumatico.js';

const neum = { id: 5, vehiculo_id: 10, posicion: 3, marca: 'Michelin', modelo: 'X', estado: 'montado', vida: 0 };
const stock = [{ id: 1, marca: 'Pirelli', modelo: 'FR', cantidad: 2 }, { id: 2, marca: 'Vacio', cantidad: 0 }];
// Catálogo como lo devuelve motivos_movimiento (base): baja y cambio con «otro»; rotación con su código propio.
const CAT = [
  { tipo: 'baja', codigo: 'desgaste', etiqueta: 'Desgaste', orden: 1, activo: true },
  { tipo: 'baja', codigo: 'otro', etiqueta: 'Otro', orden: 9, activo: true },
  { tipo: 'cambio', codigo: 'otro', etiqueta: 'Otro', orden: 9, activo: true },
  { tipo: 'rotacion', codigo: 'swap_20000', etiqueta: 'Primera rotación', orden: 1, activo: true },
];
const base = { neum, destino: 'baja', catalogo: CAT, motivoCodigo: 'desgaste', motivoTexto: null, origen: 'stock', stockId: '1', stock, odometro: '', odometroActual: 1000, kmPrevios: '0', numeroQuema: '' };

test('stockDisponible descarta lotes sin unidades', () => {
  assert.deepEqual(stockDisponible(stock).map(s => s.id), [1]);
  assert.deepEqual(stockDisponible(null), []);
});

test('validarCambio: del stock arma los parámetros de la RPC', () => {
  const r = validarCambio({ ...base, tipo: 10 });
  assert.equal(r.ok, true);
  assert.deepEqual(r.params, { p_vehiculo_id: 10, p_posicion: 3, p_destino_viejo: 'baja', p_motivo: null, p_motivo_codigo: 'desgaste', p_motivo_texto: null,
    p_odometro_km: null, p_stock_id: 1, p_nuevo: null, p_numero_quema: null, p_km_previos: 0 });
  assert.match(r.resumen, /^Eje 2 izquierda exterior: sale Michelin X/);
  assert.doesNotMatch(r.resumen, /\bP\d/);
});

test('validarCambio: neumático nuevo ingresado y odómetro', () => {
  const r = validarCambio({ ...base, origen: 'nuevo', marca: ' Goodyear ', modelo: '', codigo: 'AB-1', odometro: '1500' });
  assert.equal(r.ok, true);
  assert.deepEqual(r.params.p_nuevo, { marca: 'Goodyear', codigo: 'AB-1' });
  assert.equal(r.params.p_stock_id, null);
  assert.equal(r.params.p_odometro_km, 1500);
});

test('validarCambio: rechazos', () => {
  assert.equal(validarCambio({ ...base, neum: null }).ok, false);
  assert.equal(validarCambio({ ...base, neum: { ...neum, estado: 'baja' } }).ok, false);
  assert.equal(validarCambio({ ...base, destino: 'tirar' }).ok, false);
  assert.equal(validarCambio({ ...base, motivoCodigo: '' }).ok, false);             // baja exige motivo de la lista
  assert.equal(validarCambio({ ...base, destino: 'reparacion', motivoCodigo: 'otro', motivoTexto: 'Pinchazo' }).ok, true);
  assert.equal(validarCambio({ ...base, destino: 'reparacion', motivoCodigo: 'desgaste' }).ok, false, 'cambio solo admite «otro»');
  assert.equal(validarCambio({ ...base, destino: 'reencauche', motivoCodigo: 'otro', motivoTexto: 'Recauchutar', neum: { ...neum, vida: 3 } }).ok, true, 'sin tope de vida: reencauche con vida 3 ok');
  assert.equal(validarCambio({ ...base, stockId: '2' }).ok, false);               // lote sin unidades
  assert.equal(validarCambio({ ...base, stockId: '99' }).ok, false);
  assert.equal(validarCambio({ ...base, origen: 'nuevo', marca: '' }).ok, false);
  assert.equal(validarCambio({ ...base, origen: 'nuevo', marca: 'x'.repeat(61) }).ok, false);
  assert.equal(validarCambio({ ...base, origen: undefined }).ok, false);
  assert.equal(validarCambio({ ...base, odometro: '-1' }).ok, false);
  assert.equal(validarCambio({ ...base, odometro: '12.5' }).ok, false);
  assert.equal(validarCambio({ ...base, odometro: '999' }).ok, false);            // menor al actual (1000)
  assert.equal(validarCambio({ ...base, motivoCodigo: 'otro', motivoTexto: 'x'.repeat(301) }).ok, false);
  assert.equal(validarCambio({ ...base, motivoCodigo: 'otro', motivoTexto: null }).ok, false, '«otro» sin texto');
  assert.equal(validarCambio({ ...base, motivoCodigo: 'swap_20000' }).ok, false, 'código de rotación no sirve para cambiar');
});

test('traducirErrorCambio: mensajes comprensibles', () => {
  assert.match(traducirErrorCambio({ code: '42501', message: 'permiso denegado' }), /Sin permiso/);
  assert.match(traducirErrorCambio({ code: '55000', message: 'sin unidades en el stock seleccionado' }), /No quedan unidades/);
  assert.match(traducirErrorCambio({ code: 'P0002', message: 'stock inexistente' }), /stock/);
  assert.match(traducirErrorCambio({ code: 'P0002', message: 'no hay neumático en la posición 3' }), /posición/);
  assert.match(traducirErrorCambio({ code: '23514', message: 'el kilometraje no puede ser menor al actual (5)' }), /Odómetro del vehículo inválido/);
  assert.equal(traducirErrorCambio({ code: '23514', message: 'el odómetro del vehículo no puede ser menor al actual (1500 km)' }),
    'El odómetro del vehículo no puede ser menor al actual (1500 km)');
  assert.match(traducirErrorCambio({ code: '23505', message: 'el número de quema ya está registrado en otro neumático' }), /número de quema ya está registrado/);
  assert.match(traducirErrorCambio({ code: '23505', message: 'duplicate key value violates unique constraint "neumaticos_cliente_quema_uk"' }), /número de quema/);
  assert.match(traducirErrorCambio({ code: '22023', message: 'número de quema demasiado largo (máx. 40)' }), /hasta 40/);
  assert.match(traducirErrorCambio({ code: '23514', message: 'km previos fuera de rango (0 a 999999999)' }), /Los km que ya traía/);
  assert.match(traducirErrorCambio({ message: 'boom' }), /No se guardó nada/);
  assert.match(traducirErrorCambio(null), /No se pudo registrar/);
});

test('validarRotacion', () => {
  const ns = [{ vehiculo_id: 10, posicion: 1, estado: 'montado' }, { vehiculo_id: 10, posicion: 2, estado: 'montado' },
    { vehiculo_id: 10, posicion: 9, estado: 'baja' }, { vehiculo_id: 11, posicion: 5, estado: 'montado' }];
  assert.equal(validarRotacion(ns, 10, 1, 2).intercambio.posicion, 2);
  assert.equal(validarRotacion(ns, 10, 1, 4).intercambio, null);
  assert.deepEqual(validarRotacion(ns, 10, '1', '4').params, { p_vehiculo_id: 10, p_pos_a: 1, p_pos_b: 4 });
  for (const [a, b] of [[1, 1], [4, 1], [1, 9], [1, 100], [0, 1], ['x', 1], [5, 1]]) assert.equal(validarRotacion(ns, 10, a, b).ok, false);
});

test('DESTINOS cubre los cuatro destinos de la RPC', () => {
  assert.deepEqual(DESTINOS.map(d => d.id), ['baja', 'reencauche', 'reparacion', 'almacenado']);
});

// --- Km del neumático y odómetro del vehículo: dos datos distintos ---------------------------------------------
test('0 km previos es válido para un neumático nuevo aunque el vehículo tenga 1000 km (el bug del 0)', () => {
  const r = validarCambio({ ...base, kmPrevios: '0', odometro: '' });
  assert.equal(r.ok, true);
  assert.equal(r.params.p_km_previos, 0);
  assert.equal(r.params.p_odometro_km, null);
});

test('km previos vacío o ausente vale 0; acepta enteros y los pasa a la RPC', () => {
  assert.equal(validarCambio({ ...base, kmPrevios: '' }).params.p_km_previos, 0);
  assert.equal(validarCambio({ ...base, kmPrevios: undefined }).params.p_km_previos, 0);
  assert.equal(validarCambio({ ...base, kmPrevios: ' 45000 ' }).params.p_km_previos, 45000);
  assert.equal(validarCambio({ ...base, kmPrevios: '1000000' }).ok, true);
});

test('km previos inválidos: negativo, decimal, notación científica, texto y demasiado grande', () => {
  for (const v of ['-1', '12.5', '1e3', 'abc', '1000000000', '+5']) {
    const r = validarCambio({ ...base, kmPrevios: v });
    assert.equal(r.ok, false, v);
    assert.match(r.error, /km que ya traía el neumático/);
  }
});

test('el odómetro del vehículo es opcional, independiente de los km previos y no puede bajar', () => {
  assert.equal(validarCambio({ ...base, kmPrevios: '80000', odometro: '' }).ok, true);          // km previos > odómetro: válido
  const r = validarCambio({ ...base, kmPrevios: '0', odometro: '999' });
  assert.equal(r.ok, false);
  assert.equal(r.error, 'El odómetro del vehículo no puede ser menor al actual (1000 km)');
  assert.equal(validarCambio({ ...base, odometro: '1000' }).params.p_odometro_km, 1000);       // igual al actual: válido
  assert.equal(validarCambio({ ...base, odometro: '0', odometroActual: null }).params.p_odometro_km, 0); // sin odómetro previo: 0 es válido
  assert.equal(validarCambio({ ...base, odometro: '0', odometroActual: 0 }).ok, true);
  assert.match(validarCambio({ ...base, odometro: '-3' }).error, /odómetro del vehículo/);
  assert.match(validarCambio({ ...base, odometroObligatorio: true, odometro: '' }).error, /Indicar la lectura del odómetro/, 'RN-12 con el flag');
  assert.equal(validarCambio({ ...base, odometroObligatorio: true, odometro: '1200' }).params.p_odometro_km, 1200);
});

test('número de quema: se recorta, vacío es null, máximo 40 y viaja a la RPC', () => {
  assert.equal(validarCambio({ ...base, numeroQuema: '  Q-1234  ' }).params.p_numero_quema, 'Q-1234');
  assert.equal(validarCambio({ ...base, numeroQuema: '   ' }).params.p_numero_quema, null);
  assert.equal(validarCambio({ ...base, numeroQuema: 'Q'.repeat(40) }).ok, true);
  const r = validarCambio({ ...base, numeroQuema: 'Q'.repeat(41) });
  assert.equal(r.ok, false);
  assert.match(r.error, /hasta 40/);
});

test('el resumen menciona quema, km previos y odómetro solo cuando se informan', () => {
  assert.doesNotMatch(validarCambio(base).resumen, /quema|previos|odómetro/);
  const r = validarCambio({ ...base, numeroQuema: 'Q-9', kmPrevios: '1200', odometro: '1500' });
  assert.match(r.resumen, /quema Q-9/);
  assert.match(r.resumen, /1\.200 km previos/);
  assert.match(r.resumen, /odómetro 1\.500 km/);
});

// --- Cubierta individual del stock y devolución del neumático retirado al stock -----------------------------------
const cubiertas = [
  { id: 41, numero_quema: 'S-001', marca: 'Michelin', modelo: 'X', condicion: 'nuevo', sucursal_id: 1, vehiculo_id: null, estado: 'almacenado' },
  { id: 42, numero_quema: 'S-002', marca: 'Pirelli', condicion: 'usado', sucursal_id: null, vehiculo_id: null },
  { id: 43, numero_quema: 'S-003', marca: 'Montada', vehiculo_id: 10, estado: 'montado' },
];
const sucursales = [{ id: 1, nombre: 'Montevideo' }, { id: 2, nombre: 'Salto' }];
const conCubierta = { ...base, origen: 'cubierta', cubiertaId: '41', cubiertas, sucursales };

test('cubierta individual: envía p_cubierta_id y no la quema ni los km del formulario', () => {
  const r = validarCambio({ ...conCubierta, numeroQuema: 'IGNORADA', kmPrevios: '500' });
  assert.equal(r.ok, true);
  assert.deepEqual(r.params, { p_vehiculo_id: 10, p_posicion: 3, p_destino_viejo: 'baja', p_motivo: null, p_motivo_codigo: 'desgaste', p_motivo_texto: null,
    p_odometro_km: null, p_stock_id: null, p_nuevo: null, p_numero_quema: null, p_km_previos: 0, p_cubierta_id: 41 });
  assert.match(r.resumen, /neumático S-001 del stock/);
  assert.doesNotMatch(r.resumen, /IGNORADA|km previos/);
});

test('cubierta individual: rechaza la que no está disponible o no existe', () => {
  assert.equal(validarCambio({ ...conCubierta, cubiertaId: '43' }).ok, false);   // montada
  assert.equal(validarCambio({ ...conCubierta, cubiertaId: '99' }).ok, false);
  assert.equal(validarCambio({ ...conCubierta, cubiertaId: '' }).ok, false);
  assert.equal(validarCambio({ ...conCubierta, cubiertas: [] }).ok, false);
});

// H3: el modal arranca sin cubierta ni lote elegidos; confirmar sin elegir tiene que decir qué falta.
test('cubierta sin elegir (vacía o null): pide elegir la que se colocó', () => {
  for (const cubiertaId of ['', null]) {
    const r = validarCambio({ ...conCubierta, cubiertaId });
    assert.equal(r.ok, false);
    assert.match(r.error, /Elegir el neumático que se colocó/);
  }
});

test('lote sin elegir (vacío o null): pide elegir el lote; un lote sin unidades mantiene su mensaje', () => {
  for (const stockId of ['', null]) {
    const r = validarCambio({ ...base, stockId });
    assert.equal(r.ok, false);
    assert.equal(r.error, 'Elegir el lote del stock');
  }
  assert.match(validarCambio({ ...base, stockId: '2' }).error, /Elegir un neumático del stock con unidades disponibles/);
});

test('los lotes y el ingreso manual siguen sin parámetros nuevos (compatibles)', () => {
  assert.equal('p_cubierta_id' in validarCambio(base).params, false);
  assert.equal('p_devolver_stock' in validarCambio(base).params, false);
  assert.equal('p_devolver_stock' in validarCambio({ ...base, destino: 'almacenado', motivoCodigo: 'otro', motivoTexto: 'x', devolverStock: false }).params, false);
});

test('almacenar con devolución al stock: sucursal indicada o sin sucursal', () => {
  const a = validarCambio({ ...base, destino: 'almacenado', motivoCodigo: 'otro', motivoTexto: 'Vuelve al stock', devolverStock: true, sucursalStock: '2', neum: { ...neum, numero_quema: 'Q-9' }, sucursales });
  assert.equal(a.ok, true);
  assert.equal(a.params.p_devolver_stock, true);
  assert.equal(a.params.p_sucursal_stock, 2);
  assert.equal('p_quema_viejo' in a.params, false);        // ya tiene quema
  assert.match(a.resumen, /vuelve al stock, Salto/);
  const b = validarCambio({ ...base, destino: 'almacenado', motivoCodigo: 'otro', motivoTexto: 'Vuelve al stock', devolverStock: true, sucursalStock: '', neum: { ...neum, numero_quema: 'Q-9' }, sucursales });
  assert.equal(b.params.p_sucursal_stock, null);
  assert.match(b.resumen, /vuelve al stock, Sin sucursal/);
});

test('almacenar sin quema propia exige indicarla; la envía recortada', () => {
  const sin = { ...base, destino: 'almacenado', motivoCodigo: 'otro', motivoTexto: 'Vuelve al stock', devolverStock: true, sucursalStock: '1', sucursales };
  assert.match(validarCambio(sin).error, /número de quema del neumático retirado/);
  assert.match(validarCambio({ ...sin, quemaViejo: '  ' }).error, /número de quema del neumático retirado/);
  assert.match(validarCambio({ ...sin, quemaViejo: 'Q'.repeat(41) }).error, /40/);
  assert.equal(validarCambio({ ...sin, quemaViejo: ' Q-77 ' }).params.p_quema_viejo, 'Q-77');
});

test('otros destinos no devuelven al stock aunque se pida', () => {
  const r = validarCambio({ ...base, destino: 'reparacion', motivoCodigo: 'otro', motivoTexto: 'x', devolverStock: true, sucursalStock: '1' });
  assert.equal(r.ok, true);
  assert.equal('p_devolver_stock' in r.params, false);
});

test('el destino «reencauche» se presenta como «Recauchutado»', () => {
  assert.equal(DESTINOS.find(d => d.id === 'reencauche').label, 'Recauchutado');
});

test('traducirErrorCambio: cubierta y devolución al stock', () => {
  assert.match(traducirErrorCambio({ code: 'P0002', message: 'cubierta del stock inexistente o ya montada' }), /Ese neumático ya no está disponible/);
  assert.match(traducirErrorCambio({ code: '22023', message: 'el neumático retirado necesita número de quema para volver al stock' }), /necesita número de quema/);
  assert.match(traducirErrorCambio({ message: 'el stock lo gestiona el perfil global: dejar el neumático retirado en el vehículo' }), /no puede usar el stock/);
});

test('nombrePos: nombre legible de la posición, nunca «P<n>» a secas', () => {
  assert.equal(nombrePos(1, 10), 'Delantera izquierda');
  assert.equal(nombrePos(2, 10), 'Delantera derecha');
  assert.equal(nombrePos(99), 'Auxilio');
  assert.match(nombrePos(5, 10), /^Eje 2 (izquierda|derecha)/);
  assert.equal(nombrePos(500), 'Posición 500');
  for (const p of [1, 2, 3, 4, 5, 6, 9, 10, 17, 20, 99]) assert.doesNotMatch(nombrePos(p, p > 10 ? 16 : 10), /^P\d+$/);
});

test('validarRotacion: el aviso nombra el intercambio con nombres de posición', () => {
  const ns = [{ vehiculo_id: 10, posicion: 1, estado: 'montado' }, { vehiculo_id: 10, posicion: 2, estado: 'montado' }];
  assert.equal(validarRotacion(ns, 10, 1, 2, 10).aviso, 'Delantera izquierda ↔ Delantera derecha');
  assert.match(validarRotacion(ns, 10, 1, 4, 10).aviso, /^neumático movido de Delantera izquierda a Eje 2/);
  assert.equal(validarRotacion(ns, 10, 5, 1, 10).error, 'No hay neumático en ' + nombrePos(5, 10));
  assert.doesNotMatch(validarRotacion(ns, 10, 1, 2, 10).aviso, /\bP\d/);
});

test('etiquetaVida: vida 0 es «Sin recauchutar» (puede estar usado), sin el código «vida»', () => {
  assert.equal(etiquetaVida(0), 'Sin recauchutar');
  assert.equal(etiquetaVida(undefined), 'Sin recauchutar');
  assert.equal(etiquetaVida(2), 'Recauchutado 2');
});

test('avisoRotacion: lo que informó la RPC manda sobre lo leído antes', () => {
  assert.equal(avisoRotacion(1, 2, 10, true), 'Delantera izquierda ↔ Delantera derecha');
  assert.equal(avisoRotacion(1, 2, 10, false), 'neumático movido de Delantera izquierda a Delantera derecha');
});

test('validarRotacion: los errores por neumático dado de baja nombran la posición, no «P<n>»', () => {
  const ns = [{ vehiculo_id: 10, posicion: 1, estado: 'baja' }, { vehiculo_id: 10, posicion: 2, estado: 'montado' }];
  assert.equal(validarRotacion(ns, 10, 1, 2, 10).error, 'El neumático de Delantera izquierda está dado de baja');
  assert.equal(validarRotacion(ns, 10, 2, 1, 10).error, 'Delantera izquierda está ocupada por un neumático dado de baja');
});

test('traducirErrorRotacion: mensajes del diálogo de rotar (RN-12, RN-14)', () => {
  assert.equal(traducirErrorRotacion({ code: '42501', message: 'permission denied' }), 'Sin permiso para rotar neumáticos de este vehículo');
  assert.equal(traducirErrorRotacion({ code: '22023', message: 'odometro obligatorio: indicar la lectura del odómetro del vehículo' }),
    'Indicar la lectura del odómetro del vehículo');
  assert.equal(traducirErrorRotacion({ code: '23514', message: 'el odómetro del vehículo no puede ser menor al actual (1200 km)' }),
    'El odómetro del vehículo no puede ser menor al actual (1200 km)');
  assert.match(traducirErrorRotacion({ code: '22023', message: 'indicar el texto del motivo «otro»' }), /Con «otro»/);
  assert.match(traducirErrorRotacion({ code: '22023', message: 'motivo inválido para este movimiento' }), /Elegir un motivo/);
  assert.equal(traducirErrorRotacion({ code: '23514', message: 'el neumático de la posición 3 está dado de baja' }),
    'Ese neumático ya está dado de baja. Actualizar la pantalla');
  assert.equal(traducirErrorRotacion({ code: 'P0002', message: 'no hay neumático en la posición 3 del vehículo 7' }),
    'Ya no hay neumático en una de las posiciones. Actualizar la pantalla');
  assert.equal(traducirErrorRotacion({ code: '53400', message: 'no hay posición libre para intercambiar' }),
    'No se pudo registrar la rotación. No se guardó nada');
});

// Montaje de prueba: 10 cubiertas en la ruta (1..10), una dada de baja en la 5, y el auxilio (99) montado.
const RUTA = Array.from({ length: 10 }, (_, i) => ({ id: 100 + i, vehiculo_id: 10, posicion: i + 1, estado: i === 4 ? 'baja' : 'montado' }));
const AUXILIO = { id: 200, vehiculo_id: 10, posicion: 99, estado: 'montado' };
const MONTADOS = [...RUTA, AUXILIO];

test('validarRotacionDisco: posiciones fuera de 1 a 98 y el auxilio', () => {
  assert.equal(validarRotacionDisco(MONTADOS, 10, 99, 10).error, 'El auxilio no se rota en disco');
  for (const p of [0, 100, 'abc', '', null]) {
    assert.equal(validarRotacionDisco(MONTADOS, 10, p, 10).error, 'Posiciones válidas: 1 a 98', `posición ${String(p)}`);
  }
});

test('validarRotacionDisco: posición libre y neumático dado de baja', () => {
  assert.equal(validarRotacionDisco(MONTADOS, 10, 12, 10).error, 'No hay neumático en ' + nombrePos(12, 10));
  assert.equal(validarRotacionDisco(MONTADOS, 10, 5, 10).error, 'El neumático de ' + nombrePos(5, 10) + ' está dado de baja');
});

test('validarRotacionDisco: caso válido con params exactos y aviso «<posición>: rotada en disco»', () => {
  const r = validarRotacionDisco(MONTADOS, 10, '1', 10);
  assert.equal(r.ok, true);
  assert.deepEqual(r.params, { p_vehiculo_id: 10, p_posicion: 1 });
  assert.equal(r.aviso, 'Delantera izquierda: rotada en disco');
  assert.equal(r.aviso, avisoRotacionDisco(1, 10), 'la duplicada usa el mismo aviso que el éxito');
});

test('validarRotacionDisco: la posición 98 es válida aunque no tenga neumático hoy', () => {
  assert.equal(validarRotacionDisco(MONTADOS, 10, 98, 10).error, 'No hay neumático en ' + nombrePos(98, 10));
});

const CAT_DISCO = [
  { tipo: 'rotacion_disco', codigo: 'desgaste_lateral', etiqueta: 'Desgaste lateral', orden: 1, activo: true },
  { tipo: 'rotacion_disco', codigo: 'otro', etiqueta: 'Otro', orden: 9, activo: true },
  { tipo: 'rotacion', codigo: 'swap_20000', etiqueta: 'Primera rotación', orden: 1, activo: true },
  { tipo: 'alineacion', codigo: 'desvio', etiqueta: 'Desvío', orden: 1, activo: true },
];
const baseDisco = { catalogo: CAT_DISCO, motivoCodigo: 'desgaste_lateral', motivoTexto: null, odometro: '', odometroActual: 1000, odometroObligatorio: false };

test('validarDatosRotacionDisco: solo motivos de tipo rotacion_disco; odómetro obligatorio y que no baje', () => {
  assert.deepEqual(validarDatosRotacionDisco(baseDisco).params, { p_odometro_km: null, p_motivo_codigo: 'desgaste_lateral', p_motivo_texto: null });
  assert.match(validarDatosRotacionDisco({ ...baseDisco, motivoCodigo: 'swap_20000' }).error, /Elegir un motivo de la lista/, 'el código de rotación no sirve en disco');
  assert.match(validarDatosRotacionDisco({ ...baseDisco, motivoCodigo: 'otro' }).error, /Escribir el motivo/);
  assert.match(validarDatosRotacionDisco({ ...baseDisco, odometroObligatorio: true }).error, /Indicar la lectura/);
  assert.match(validarDatosRotacionDisco({ ...baseDisco, odometro: '900' }).error, /no puede ser menor/);
});

test('validarDatosAlineacion: motivo de tipo alineacion, no el de rotación', () => {
  assert.deepEqual(validarDatosAlineacion({ ...baseDisco, motivoCodigo: 'desvio' }).params, { p_odometro_km: null, p_motivo_codigo: 'desvio', p_motivo_texto: null });
  assert.match(validarDatosAlineacion({ ...baseDisco, motivoCodigo: 'desgaste_lateral' }).error, /Elegir un motivo de la lista/);
});

test('validarDatosRotacion sigue igual con la validación común', () => {
  const base = { catalogo: CAT_DISCO, motivoCodigo: 'swap_20000', motivoTexto: null, odometro: '', odometroActual: 1000, odometroObligatorio: false };
  assert.deepEqual(validarDatosRotacion(base).params, { p_odometro_km: null, p_motivo_codigo: 'swap_20000', p_motivo_texto: null });
  assert.match(validarDatosRotacion({ ...base, motivoCodigo: 'desgaste_lateral' }).error, /lista/);
});

test('validarAlineacion: solo el auxilio montado no alcanza; con diez en ruta, ok', () => {
  assert.deepEqual(validarAlineacion([AUXILIO], 10), { ok: false, error: 'El vehículo no tiene neumáticos montados' });
  assert.deepEqual(validarAlineacion([], 10), { ok: false, error: 'El vehículo no tiene neumáticos montados' });
  const r = validarAlineacion(MONTADOS, 10);
  assert.equal(r.ok, true);
  assert.deepEqual(r.params, { p_vehiculo_id: 10 });
  assert.equal(r.cantidad, 10);
});

test('avisoAlineacion: cuenta los neumáticos y usa singular para uno', () => {
  assert.equal(avisoAlineacion(10), 'Alineación registrada en 10 neumáticos');
  assert.equal(avisoAlineacion(1), 'Alineación registrada en 1 neumático');
});

test('traducirErrorRotacion: los errores nuevos de la base se traducen a sus textos', () => {
  assert.equal(traducirErrorRotacion({ code: '22023', message: 'el auxilio no se rota en disco' }), 'El auxilio no se rota en disco');
  assert.equal(traducirErrorRotacion({ code: '22023', message: 'el vehículo no tiene neumáticos montados' }), 'El vehículo no tiene neumáticos montados');
});


test('traducirErrorAlineacion: el respaldo habla de alineación, no de rotación (RN-16)', () => {
  assert.equal(traducirErrorAlineacion({ code: '22023', message: 'el vehículo no tiene neumáticos montados' }), 'El vehículo no tiene neumáticos montados');
  assert.equal(traducirErrorAlineacion({ code: '22023', message: 'motivo inválido para este movimiento' }), 'Elegir un motivo de la lista. Con «otro», escribirlo (máx. 300 caracteres)');
  assert.equal(traducirErrorAlineacion({ code: '23514', message: 'odometro negativo' }), 'Odómetro del vehículo inválido: no puede ser negativo ni menor al actual');
  assert.equal(traducirErrorAlineacion({ code: '23514', message: 'el odómetro del vehículo no puede ser menor al actual (1200 km)' }),
    'El odómetro del vehículo no puede ser menor al actual (1200 km)');
  assert.equal(traducirErrorAlineacion({ code: '42501', message: 'permission denied' }), 'Sin permiso para registrar alineaciones en este vehículo');
  assert.equal(traducirErrorAlineacion({ code: 'XX000', message: 'boom' }), 'No se pudo registrar la alineación. No se guardó nada');
  assert.doesNotMatch(traducirErrorAlineacion({ code: 'XX000', message: 'boom' }), /rotación/);
});

test('km previos: más de un millón se rechaza como número mal escrito', () => {
  assert.equal(validarCambio({ ...base, kmPrevios: '1000000' }).ok, true);
  assert.match(validarCambio({ ...base, kmPrevios: '2393517' }).error, /no pueden superar 1\.000\.000/);
});


test('validarCambio: la profundidad inicial del neumático nuevo es opcional, admite coma y se valida', () => {
  const f = { ...base, origen: 'nuevo', marca: 'Fate', modelo: '' };
  const r = validarCambio({ ...f, mmIniciales: '15,5' });
  assert.equal(r.params.p_nuevo.profundidad_inicial_mm, 15.5);
  assert.match(r.resumen, /15,5 mm iniciales/);
  assert.equal('profundidad_inicial_mm' in validarCambio(f).params.p_nuevo, false);
  assert.match(validarCambio({ ...f, mmIniciales: 'x' }).error, /mm iniciales/);
});
