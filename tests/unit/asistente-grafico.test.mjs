// Tests de domain/asistente-grafico.js (puro). Ejecutar: npm test
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { ANCHO, marcas, trazoBarra, disposicionBarras, disposicionLineas, disposicionDispersion } from '../../assets/js/domain/asistente-grafico.js';

const bloque = (valores, extra = {}) => ({ etiquetas: valores.map((_, i) => `e${i}`), series: [{ nombre: 's', valores }], ...extra });
const finitos = (...v) => v.every(Number.isFinite);

describe('marcas del eje', () => {
  test('contienen el rango con pasos redondos', () => {
    assert.deepEqual(marcas(0, 87), [0, 50, 100]);
    assert.deepEqual(marcas(0, 0.4), [0, 0.1, 0.2, 0.3, 0.4]);
  });
  test('un solo valor, cero o negativos: el rango nunca queda vacío', () => {
    for (const [a, b] of [[0, 0], [5, 5], [-3, -3], [-20, 10]]) {
      const m = marcas(a, b);
      assert.ok(m.length >= 2 && m[0] <= a && m.at(-1) >= b, `${a}..${b}: ${m}`);
    }
  });
});

describe('barras', () => {
  test('todas dentro del lienzo, también con negativos; sin dato no hay barra', () => {
    const d = disposicionBarras(bloque([-50, 100, null, 0]));
    for (const f of d.filas) for (const b of f.barras) assert.ok(finitos(b.x0, b.x1, b.y) && b.x1 >= 0 && b.x1 <= ANCHO);
    assert.equal(d.filas[2].barras.length, 0);
    assert.ok(d.filas[0].barras[0].x1 < d.base && d.filas[1].barras[0].x1 > d.base);
  });
  test('con muchas barras no se rotula cada una', () => {
    assert.equal(disposicionBarras(bloque(Array(30).fill(1))).rotular, false);
  });
  test('una barra más corta que el redondeo no se invierte', () => assert.doesNotMatch(trazoBarra(100, 101, 0, 12), /NaN|-/));
});

describe('líneas y dispersión', () => {
  test('la línea se corta donde falta el dato', () => {
    const d = disposicionLineas(bloque([1, 2, null, 4, 5]));
    assert.equal(d.series[0].trazo.match(/M/g).length, 2);
  });
  test('con muchos puntos se rotulan pocas etiquetas', () => {
    const d = disposicionLineas(bloque(Array.from({ length: 200 }, (_, i) => i)));
    assert.ok(d.columnas.filter(c => c.rotulo).length <= 6);
    assert.equal(d.series[0].puntos.length, 0);
  });
  test('dispersión: omite pares incompletos y deja los puntos dentro del lienzo', () => {
    const d = disposicionDispersion(bloque([1, 2, 3], { x: [10, null, 30] }));
    assert.equal(d.series[0].puntos.length, 2);
    for (const p of d.series[0].puntos) assert.ok(p.x >= 0 && p.x <= ANCHO && p.y >= 0 && p.y <= d.alto);
  });
});
