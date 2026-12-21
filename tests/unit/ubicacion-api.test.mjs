// La app recibe eje, lado y ubicación de cada rueda: deben ser los mismos que dibuja el panel, o una medida cae en otra.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ubicacionDe, configuracionDe, codigoDeEjes } from '../../supabase/functions/api-proveedor/ubicacion.ts';
import { DISTRIBUCIONES } from '../../assets/js/domain/distribucion.js';
import { layoutRuedas } from '../../assets/js/domain/vehiculo-diagrama.js';

const delPanel = r => ({ eje: r.eje, lado: r.lado === 'izq' ? 'izquierdo' : 'derecho', ubicacion: r.interna === null ? null : r.interna ? 'interior' : 'exterior' });

test('cada rueda de cada distribución coincide con el diagrama del panel', () => {
  for (const d of DISTRIBUCIONES) {
    const ruedas = layoutRuedas([], d.id).ruedas;
    assert.equal(ruedas.length, d.ruedas, d.id);
    for (const r of ruedas) assert.deepEqual(ubicacionDe(r.posicion, d.id, null), delPanel(r), `${d.id} posición ${r.posicion}`);
  }
});

test('sin distribución usa el dibujo por tipo de ruedas', () => {
  for (const tipo of [10, 16]) {
    for (const r of layoutRuedas([], tipo).ruedas) assert.deepEqual(ubicacionDe(r.posicion, null, tipo), delPanel(r), `${tipo} posición ${r.posicion}`);
  }
});

test('auxilio y posiciones fuera del vehículo no tienen ubicación', () => {
  const nada = { eje: null, lado: null, ubicacion: null };
  assert.deepEqual(ubicacionDe(99, '6x2', 10), nada);
  assert.deepEqual(ubicacionDe(9, '6x2', 10), nada);
});

test('configuración y ejes', () => {
  assert.deepEqual(configuracionDe('6x2'), { codigo: '6x2', ejes: ['simple', 'doble', 'simple'] });
  assert.deepEqual(configuracionDe(null), { codigo: null, ejes: null });
  for (const d of DISTRIBUCIONES) assert.equal(codigoDeEjes(configuracionDe(d.id).ejes), d.id);
  assert.equal(codigoDeEjes(['simple', 'simple']), null);
});
