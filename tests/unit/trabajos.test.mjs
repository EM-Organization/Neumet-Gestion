import { test } from 'node:test';
import assert from 'node:assert/strict';
import { presentacionAccion, datoAccion, lunesDeLaSemana, bajada, textoBajada, datosInspeccion, pestanaVecina } from '../../assets/js/domain/trabajos.js';

test('solo retirar va en rojo', () => {
  assert.equal(presentacionAccion('retirar').color, 'red');
  for (const a of ['pasar_atras_ya', 'alinear', 'revisar_desgaste_irregular', 'pasar_atras', 'primera_rotacion', 'medir']) {
    assert.notEqual(presentacionAccion(a).color, 'red', a);
  }
});

test('el dato de la acción nombra la diferencia cuando no es la huella', () => {
  assert.equal(datoAccion({ accion: 'retirar', valor_mm: 2.5 }), '2,5 mm');
  assert.equal(datoAccion({ accion: 'alinear', valor_mm: 2 }), 'diferencia 2,0 mm');
  assert.equal(datoAccion({ accion: 'medir', valor_mm: null }), '');
});

test('la semana empieza el lunes, también un domingo', () => {
  assert.equal(lunesDeLaSemana(new Date(2026, 11, 21)), '21/12');
  assert.equal(lunesDeLaSemana(new Date(2026, 11, 27)), '21/12');
});

test('bajada entre mediciones', () => {
  assert.equal(bajada({ mm: 9, mm_antes: 11 }), 2);
  assert.equal(bajada({ mm: 9, mm_antes: null }), null);
  assert.equal(textoBajada(2), 'Bajó 2,0 mm');
  assert.equal(textoBajada(-0.5), 'Subió 0,5 mm');
  assert.equal(textoBajada(0), 'Sin cambio');
  assert.equal(textoBajada(null), 'Sin medición anterior');
});

test('resumen de una inspección', () => {
  const pos = [{ mm: 9, mm_antes: 11 }, { mm: 8, mm_antes: null }];
  assert.deepEqual(datosInspeccion({ km: 3000, posiciones: pos }), ['2 posiciones', 'mayor bajada 2,0 mm', '3.000 km desde la anterior']);
  assert.deepEqual(datosInspeccion({ km: null, posiciones: [pos[1]] }), ['1 posición', 'sin medición anterior']);
});

test('las flechas recorren las pestañas con vuelta', () => {
  assert.equal(pestanaVecina('trabajos', 'ArrowRight'), 'inspecciones');
  assert.equal(pestanaVecina('trabajos', 'ArrowLeft'), 'inspeccionados');
  assert.equal(pestanaVecina('trabajos', 'Enter'), null);
});
