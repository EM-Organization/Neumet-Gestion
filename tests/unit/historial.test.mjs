// Historial del navegador del panel: cuándo se agrega una entrada y qué hace «atrás» (lógica pura).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { esEntradaDe, nuevaEntrada, registrar, alMoverse } from '../../assets/js/domain/historial.js';

const U = 'usuario-1';
const lista = nuevaEntrada(U, 'vehiculos', null, 1);
const detalle = nuevaEntrada(U, 'vehiculo-detalle', { id: 5, pos: null }, 2);

test('la primera pantalla reemplaza la entrada y conserva la posición tras recargar', () => {
  assert.deepEqual(registrar(null, U, 'inicio', null), { modo: 'reemplazar', entrada: nuevaEntrada(U, 'inicio', null, 0) });
  assert.equal(registrar(null, U, 'vehiculos', null, { n: 4 }).entrada.n, 4);
});
test('otra vista u otro elemento agregan una entrada', () => {
  const r = registrar(lista, U, 'vehiculo-detalle', { id: 5 });
  assert.equal(r.modo, 'nueva');
  assert.equal(r.entrada.n, 2);
  assert.equal(registrar(detalle, U, 'vehiculo-detalle', { id: 6 }).modo, 'nueva');
});
test('la misma pantalla, otra rueda o una redirección reemplazan', () => {
  assert.equal(registrar(lista, U, 'vehiculos', null).modo, 'reemplazar');
  assert.equal(registrar(detalle, U, 'vehiculo-detalle', { id: 5, pos: 3 }).modo, 'reemplazar');
  const r = registrar(detalle, U, 'vehiculos', null, { reemplazar: true });
  assert.deepEqual([r.modo, r.entrada.n], ['reemplazar', 2]);
});
test('solo se reconocen las entradas del usuario en sesión', () => {
  assert.equal(esEntradaDe(lista, U), true);
  assert.equal(esEntradaDe(lista, 'usuario-2'), false);
  assert.equal(esEntradaDe(null, U), false);
  assert.equal(esEntradaDe({ otro: 1 }, U), false);
});
test('atrás muestra la pantalla anterior', () => {
  assert.deepEqual(alMoverse(detalle, lista, false), { accion: 'mostrar' });
});
test('con una ventana abierta se cierra y se deshace el movimiento', () => {
  assert.deepEqual(alMoverse(detalle, lista, true), { accion: 'modal', delta: 1 });
  assert.deepEqual(alMoverse(lista, detalle, true), { accion: 'modal', delta: -1 });
  assert.deepEqual(alMoverse(detalle, { ...detalle }, false), { accion: 'nada' });
});
test('una entrada que repite la pantalla actual se salta en el mismo sentido', () => {
  const repetida = n => ({ ...lista, n });
  assert.deepEqual(alMoverse(repetida(2), repetida(1), false), { accion: 'saltar', delta: -1 });
  assert.deepEqual(alMoverse(repetida(2), repetida(3), false), { accion: 'saltar', delta: 1 });
});
