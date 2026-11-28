// Tests de la lógica pura del detalle de vehículo: búsqueda, layout de ruedas, escala de color, indicador de desgaste y gráfico.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { normalizarPatente, claveBusqueda, buscarVehiculos, coincidenciaExacta } from '../../assets/js/domain/vehiculo-busqueda.js';
import {
  layoutRuedas, geometriaDiagrama, ejeDePosicion, umbralesDe, nivelDesgaste, colorDesgaste, colorTexto, contraste, muestrasLeyenda, NIVEL_INFO,
} from '../../assets/js/domain/vehiculo-diagrama.js';
import { SIMBOLO_ESTADO_NEUMATICO } from '../../assets/js/core/componentes.js';
import { severidadLabel } from '../../assets/js/domain/flota.js';
import { mediana, referenciaTasas, evaluarDesgaste, MIN_MUESTRAS } from '../../assets/js/domain/desgaste-flota.js';
import { serieDesgaste, mmMedicion } from '../../assets/js/domain/grafico-desgaste.js';

describe('normalización de búsqueda', () => {
  test('normalizarPatente = public.normalizar_patente (mayúsculas, sin espacios, vacío -> null)', () => {
    assert.equal(normalizarPatente(' ab 123\tcd '), 'AB123CD');
    assert.equal(normalizarPatente('   '), null);
    assert.equal(normalizarPatente(null), null);
  });
  test('claveBusqueda ignora tildes además', () => assert.equal(claveBusqueda(' Camión 01'), 'CAMION01'));
});

describe('buscarVehiculos / coincidenciaExacta', () => {
  const vs = [
    { id: 1, nombre: 'Camión 01', patente: 'AB123CD', numero: '07' },
    { id: 2, nombre: 'Unidad Sur', patente: 'CR 0001', numero: '112' },
    { id: 3, nombre: 'Tractor', patente: 'ZZ999YY', numero: '7' },
    { id: 4, nombre: 'Sin datos', patente: null, numero: null },
  ];
  test('parcial, sin mayúsculas ni espacios', () => {
    assert.deepEqual(buscarVehiculos(vs, 'ab 12').map(v => v.id), [1]);
    assert.deepEqual(buscarVehiculos(vs, 'cr0001').map(v => v.id), [2]);
    assert.deepEqual(buscarVehiculos(vs, 'cr 00').map(v => v.id), [2]);
  });
  test('por número de coche; la coincidencia exacta va primero', () => {
    assert.deepEqual(buscarVehiculos(vs, '7').map(v => v.id), [3, 1]);
  });
  test('también por nombre y vacío devuelve todos', () => {
    assert.deepEqual(buscarVehiculos(vs, 'tractor').map(v => v.id), [3]);
    assert.equal(buscarVehiculos(vs, '  ').length, 4);
    assert.deepEqual(buscarVehiculos(vs, 'nada'), []);
  });
  test('coincidenciaExacta: una sola exacta abre directo; ambigua o parcial no', () => {
    assert.equal(coincidenciaExacta(vs, 'ab123cd').id, 1);
    assert.equal(coincidenciaExacta(vs, '7').id, 3);
    assert.equal(coincidenciaExacta(vs, '07').id, 1);
    assert.equal(coincidenciaExacta(vs, 'ab12'), null);
    assert.equal(coincidenciaExacta([...vs, { id: 5, nombre: 'Dup', patente: 'ab123cd' }], 'AB123CD'), null);
    assert.equal(coincidenciaExacta(vs, ''), null);
  });
});

describe('layoutRuedas', () => {
  const todas = n => Array.from({ length: n }, (_, i) => i + 1);
  test('tipo 10: 3 ejes (simple + 2 duales), 10 ruedas', () => {
    const l = layoutRuedas(todas(10), 10);
    assert.equal(l.ejes.length, 3);
    assert.deepEqual(l.ejes.map(e => e.ruedas.length), [2, 4, 4]);
    assert.deepEqual(l.ejes.map(e => e.dual), [false, true, true]);
    assert.equal(l.ruedas.length, 10);
    assert.equal(l.auxilios.length, 0);
  });
  test('mapeo posición -> eje/lado/interna', () => {
    const r = p => layoutRuedas(todas(16), 16).ruedas.find(x => x.posicion === p);
    assert.deepEqual([r(1).eje, r(1).lado, r(1).interna], [1, 'izq', null]);
    assert.deepEqual([r(2).eje, r(2).lado, r(2).interna], [1, 'der', null]);
    assert.deepEqual([r(3).eje, r(3).lado, r(3).interna], [2, 'izq', false]);
    assert.deepEqual([r(4).eje, r(4).lado, r(4).interna], [2, 'izq', true]);
    assert.deepEqual([r(5).eje, r(5).lado, r(5).interna], [2, 'der', true]);
    assert.deepEqual([r(6).eje, r(6).lado, r(6).interna], [2, 'der', false]);
    assert.deepEqual([r(14).eje, r(14).lado, r(14).interna], [4, 'der', false]);
    assert.deepEqual([r(15).eje, r(15).dual], [5, false]);
    assert.equal(r(4).etiqueta, 'Eje 2 · izquierda interna');
  });
  test('tipo 16: 5 ejes y 16 ruedas', () => {
    const l = layoutRuedas(todas(16), 16);
    assert.equal(l.ejes.length, 5);
    assert.equal(l.ruedas.length, 16);
  });
  test('adaptativo: tipo 10 con posiciones > 10 usa la disposición de 16; tipo desconocido -> 10', () => {
    assert.equal(layoutRuedas([1, 2, 12], 10).tipo, 16);
    assert.equal(layoutRuedas([1], 6).tipo, 10);
    assert.equal(layoutRuedas([], null).ruedas.length, 10);
  });
  test('ruedas sin dato se marcan presente:false pero se dibujan', () => {
    const l = layoutRuedas([1, 2], 10);
    assert.equal(l.ruedas.length, 10);
    assert.deepEqual(l.ruedas.filter(r => r.presente).map(r => r.posicion), [1, 2]);
  });
  test('auxilio (99) queda fuera del chasis', () => {
    const l = layoutRuedas([...todas(10), 99], 10);
    assert.equal(l.ruedas.length, 10);
    assert.equal(l.auxilios.length, 1);
    assert.deepEqual([l.auxilios[0].posicion, l.auxilios[0].eje, l.auxilios[0].lado], [99, 0, 'aux']);
    const g = geometriaDiagrama(l);
    assert.ok(g.auxilios[0].y > g.chasis.y + g.chasis.alto, 'el auxilio está por debajo del chasis');
    assert.ok(g.auxilios[0].y + g.auxilios[0].alto <= g.alto);
  });
  test('posiciones extra (17..): ejes adicionales de a 4 y un grupo corto queda simple', () => {
    const l = layoutRuedas([...todas(16), 17, 18, 19, 20, 21, 22], 16);
    assert.equal(l.ejes.length, 7);
    assert.equal(l.ejes[5].dual, true);
    assert.equal(l.ejes[6].dual, false);
    assert.deepEqual(l.ejes[6].ruedas.map(r => r.lado), ['izq', 'der']);
  });
  test('posiciones inválidas o repetidas se ignoran', () => {
    const l = layoutRuedas([1, 1, 0, -3, 100, 'x', 2], 10);
    assert.deepEqual(l.ruedas.filter(r => r.presente).map(r => r.posicion), [1, 2]);
  });
  test('con distribución del catálogo los ejes salen de ella (6x2, 6x4, 4x2) y posiciones consecutivas', () => {
    const forma = l => l.ejes.map(e => e.ruedas.map(r => r.posicion).join('-')).join(' | ');
    const l62 = layoutRuedas([1, 2, 3], '6x2');
    assert.equal(forma(l62), '1-2 | 3-4-5-6 | 7-8');
    assert.deepEqual(l62.ejes.map(e => e.dual), [false, true, false]);
    assert.equal(l62.ruedas.length, 8);
    assert.equal(l62.tipo, 10);
    assert.equal(l62.ruedas.filter(r => r.presente).length, 3);
    assert.equal(forma(layoutRuedas([], '6x4')), '1-2 | 3-4-5-6 | 7-8-9-10');
    assert.equal(forma(layoutRuedas([1, 2, 3, 4, 5, 6], '4x2')), '1-2 | 3-4-5-6');
    assert.equal(layoutRuedas([], '8x4').tipo, 16);
  });
  test('con distribución, una posición fuera de ella no se pierde: eje extra; el auxilio queda igual', () => {
    const l = layoutRuedas([1, 9, 99], '6x2');
    assert.equal(l.ruedas.length, 9);
    assert.equal(l.ruedas.find(r => r.posicion === 9).presente, true);
    assert.equal(l.auxilios.length, 1);
  });
  test('distribución nula, «otra» o numérica: igual que por tipo_ruedas', () => {
    assert.equal(layoutRuedas([], 10).ruedas.length, 10);
    assert.equal(layoutRuedas([], 'otra').ruedas.length, 10);
    assert.equal(layoutRuedas([], 16).ruedas.length, 16);
  });
  test('ejeDePosicion', () => {
    assert.deepEqual([1, 2, 3, 6, 7, 10, 11, 14, 15, 16, 17, 20, 21, 99].map(ejeDePosicion), [1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 0]);
  });
});

describe('geometriaDiagrama', () => {
  for (const tipo of [10, 16]) {
    test(`tipo ${tipo}: ruedas dentro del viewBox y sin solaparse`, () => {
      const g = geometriaDiagrama(layoutRuedas(Array.from({ length: tipo }, (_, i) => i + 1).concat(99), tipo));
      const all = [...g.ruedas, ...g.auxilios];
      assert.equal(all.length, tipo + 1);
      for (const r of all) {
        assert.ok(r.x >= 0 && r.x + r.ancho <= g.ancho, `x fuera: ${r.posicion}`);
        assert.ok(r.y >= 0 && r.y + r.alto <= g.alto, `y fuera: ${r.posicion}`);
      }
      for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
        const a = all[i], b = all[j];
        const sep = a.x + a.ancho <= b.x || b.x + b.ancho <= a.x || a.y + a.alto <= b.y || b.y + b.alto <= a.y;
        assert.ok(sep, `solape ${a.posicion}/${b.posicion}`);
      }
    });
  }
  test('las ruedas internas no invaden el chasis', () => {
    const g = geometriaDiagrama(layoutRuedas([3, 4, 5, 6], 10));
    for (const r of g.ruedas) {
      const dentro = r.x < g.chasis.x + g.chasis.ancho && r.x + r.ancho > g.chasis.x;
      assert.equal(dentro, false, `rueda ${r.posicion} sobre el chasis`);
    }
  });
});

describe('escala de color', () => {
  const u = { bajo: 8, critico: 5, retiro: 3 };
  test('niveles', () => {
    assert.equal(nivelDesgaste(12, u), 'ok');
    assert.equal(nivelDesgaste(8, u), 'ok');
    assert.equal(nivelDesgaste(7.9, u), 'bajo');
    assert.equal(nivelDesgaste(5, u), 'bajo');
    assert.equal(nivelDesgaste(4.9, u), 'critico');
    assert.equal(nivelDesgaste(3.1, u), 'critico');
    assert.equal(nivelDesgaste(3, u), 'critico', '3,0 mm es mayor desgaste (límite exacto, no está estrictamente bajo el umbral)');
    assert.equal(nivelDesgaste(2.99, u), 'retiro', '2,99 mm ya es desgaste límite');
    assert.equal(nivelDesgaste(0, u), 'retiro');
    assert.equal(nivelDesgaste(null, u), 'sin_datos');
    assert.equal(nivelDesgaste('', u), 'sin_datos');
  });
  test('un color por tramo (decisión del 2026-11-27): bueno verde, poco ámbar, mayor naranja, límite rojo', () => {
    assert.equal(colorDesgaste(20, u).hex, '#4F6B26');
    assert.equal(colorDesgaste(8, u).hex, '#4F6B26');
    assert.equal(colorDesgaste(7.999, u).hex, '#B9791A');
    assert.equal(colorDesgaste(5, u).hex, '#B9791A');
    assert.equal(colorDesgaste(4.9, u).hex, '#C2570C');
    assert.equal(colorDesgaste(3, u).hex, '#C2570C', '3,0 mm es mayor desgaste: naranja, no rojo');
    assert.equal(colorDesgaste(2.99, u).hex, '#B3362A', '2,99 mm ya es desgaste límite: rojo');
    assert.equal(colorDesgaste(0.5, u).hex, '#B3362A');
  });
  test('sin degradé: todo el tramo tiene el mismo color; sin dato = hex null', () => {
    assert.equal(colorDesgaste(6.5, u).hex, colorDesgaste(6.4, u).hex);
    assert.equal(colorDesgaste(4.05, u).hex, colorDesgaste(4.0, u).hex);
    assert.equal(colorDesgaste(null, u).hex, null);
  });
  test('respeta umbrales personalizados del cliente', () => {
    const v = { bajo: 10, critico: 6, retiro: 4 };
    assert.equal(nivelDesgaste(9, v), 'bajo');
    assert.equal(nivelDesgaste(9, u), 'ok');
  });
  test('el texto sobre cualquier color de la escala tiene contraste >= 4,5', () => {
    for (let mm = 0; mm <= 14; mm += 0.1) {
      const c = colorDesgaste(mm, u);
      const t = colorTexto(c.rgb) === '#ffffff' ? [255, 255, 255] : [0, 0, 0];
      assert.ok(contraste(c.rgb, t) >= 4.5, `contraste bajo a ${mm} mm: ${contraste(c.rgb, t)}`);
    }
  });
  test('umbralesDe usa la fila de la vista o los de defecto si faltan o son incoherentes', () => {
    assert.deepEqual(umbralesDe({ umbral_bajo_mm: '9.0', umbral_critico_mm: 6, umbral_retiro_mm: 4 }), { bajo: 9, critico: 6, retiro: 4 });
    assert.deepEqual(umbralesDe({}), { bajo: 8, critico: 5, retiro: 3 });
    assert.deepEqual(umbralesDe({ umbral_bajo_mm: 5, umbral_critico_mm: 8, umbral_retiro_mm: 3 }), { bajo: 8, critico: 5, retiro: 3 });
  });
  test('leyenda: 4 tramos con símbolo y texto', () => {
    const l = muestrasLeyenda(u);
    assert.deepEqual(l.map(x => x.clave), ['ok', 'bajo', 'critico', 'retiro']);
    assert.ok(l.every(x => x.simbolo && x.texto && x.hex));
  });
  test('símbolo de cada categoría es el mismo en el diagrama y en los chips de resumen', () => {
    assert.equal(NIVEL_INFO.ok.simbolo, SIMBOLO_ESTADO_NEUMATICO.nuevo);
    assert.equal(NIVEL_INFO.bajo.simbolo, SIMBOLO_ESTADO_NEUMATICO.poco_desgaste);
    assert.equal(NIVEL_INFO.critico.simbolo, SIMBOLO_ESTADO_NEUMATICO.mayor_desgaste, 'mayor desgaste usa el mismo símbolo en diagrama y chips');
    assert.equal(NIVEL_INFO.retiro.simbolo, SIMBOLO_ESTADO_NEUMATICO.desgaste_limite, 'desgaste límite usa el mismo símbolo en diagrama y chips');
    assert.equal(NIVEL_INFO.sin_datos.simbolo, SIMBOLO_ESTADO_NEUMATICO.desconocido);
  });
});

test('panel de alertas del detalle: el tipo sale de presentacionAlerta (domain/alertas.js), no «Crítica» ni severidades a mano', async () => {
  assert.equal(severidadLabel(3), 'Alta');
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../../assets/js/views/vehiculo-detalle.js', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /Crítica/);
  assert.match(src, /presentacionAlerta\(a\)/);
});

describe('desgaste mayor al normal', () => {
  const fila = (vid, pos, tasa, extra = {}) => ({ vehiculo_id: vid, posicion: pos, tasa_mm_semana: tasa, desgaste_irregular: false, diferencia_huellas_mm: 0.5, ...extra });
  test('mediana', () => {
    assert.equal(mediana([3, 1, 2]), 2);
    assert.equal(mediana([4, 1, 2, 3]), 2.5);
    assert.equal(mediana([]), null);
  });
  const flota = [fila(1, 3, 0.5), fila(2, 3, 0.4), fila(3, 3, 0.6), fila(4, 3, 1.2), fila(5, 3, 0.45), fila(1, 1, 0.3), fila(2, 1, 0.3), fila(3, 1, 0.35)];
  const ref = referenciaTasas(flota);
  test('tasa > 1,5 x mediana de la misma posición marca el neumático y explica por qué', () => {
    const r = evaluarDesgaste(flota[3], ref); // mediana pos 3 = 0,5 (5 neumáticos) -> 1,2 es 2,4 veces
    assert.equal(r.mayorAlNormal, true);
    assert.equal(r.tasaAlta, true);
    assert.match(r.razon, /1,20 mm por semana/);
    assert.match(r.razon, /posición 3/);
  });
  test('en el límite (exactamente 1,5 x) no marca', () => {
    const f = [fila(1, 5, 1), fila(2, 5, 1), fila(3, 5, 1), fila(4, 5, 1), fila(5, 5, 1.5)];
    assert.equal(evaluarDesgaste(f[4], referenciaTasas(f)).mayorAlNormal, false);
  });
  test('tasa normal no marca', () => assert.equal(evaluarDesgaste(flota[0], ref).mayorAlNormal, false));
  test('irregular marca aunque la tasa sea normal', () => {
    const r = evaluarDesgaste(fila(1, 1, 0.3, { desgaste_irregular: true, diferencia_huellas_mm: 3.14 }), ref);
    assert.equal(r.mayorAlNormal, true);
    assert.equal(r.irregular, true);
    assert.match(r.razon, /3,1 mm entre sí/);
  });
  test('MIN_MUESTRAS es 5: con 4 neumáticos en la posición no hay referencia', () => {
    assert.equal(MIN_MUESTRAS, 5);
    const cuatro = [fila(1, 3, 0.5), fila(2, 3, 0.4), fila(3, 3, 0.6), fila(4, 3, 1.2)];
    const r = evaluarDesgaste(cuatro[3], referenciaTasas(cuatro));
    assert.equal(r.tasaAlta, false);
    assert.equal(r.mediana, null);
    const cinco = [...cuatro, fila(5, 3, 0.45)];
    assert.equal(evaluarDesgaste(cinco[3], referenciaTasas(cinco)).tasaAlta, true);
  });
  test('sin muestra suficiente en la posición compara con el eje; sin eje suficiente no evalúa la tasa', () => {
    const f = [fila(1, 3, 0.4), fila(2, 4, 0.5), fila(3, 5, 0.6), fila(4, 3, 0.45), fila(5, 4, 0.55), fila(6, 6, 2)];
    const r = evaluarDesgaste(f[5], referenciaTasas(f)); // posición 6 tiene 1 muestra; eje 2 tiene 6 (mediana 0,525)
    assert.equal(r.tasaAlta, true);
    assert.match(r.razon, /el eje 2/);
    const sola = [fila(1, 9, 5)];
    assert.equal(evaluarDesgaste(sola[0], referenciaTasas(sola)).mayorAlNormal, false);
  });
  test('sin tasa (poca historia) o fila nula no marca', () => {
    assert.equal(evaluarDesgaste(fila(1, 3, null), ref).mayorAlNormal, false);
    assert.equal(evaluarDesgaste(null, ref).mayorAlNormal, false);
  });
});

describe('gráfico de desgaste', () => {
  const med = (dias, prom) => ({ created_at: new Date(Date.UTC(2026, 0, 1 + dias)).toISOString(), mm1: prom, mm2: prom, mm3: prom, promedio: prom });
  test('serie ordenada por fecha y sin mediciones vacías', () => {
    const s = serieDesgaste([med(10, 9), med(0, 12), { created_at: 'x', promedio: 5 }, { created_at: med(5).created_at, mm1: null }]);
    assert.deepEqual(s.map(p => p.mm), [12, 9]);
  });
  // RN-01: la serie es la huella mínima; sin una huella no hay punto (no se inventa un mínimo con dos).
  test('mmMedicion es la huella mínima; sin una huella, null', () => {
    assert.equal(mmMedicion({ mm1: 10, mm2: 8, mm3: 9 }), 8);
    assert.equal(mmMedicion({ mm1: 10, mm2: 8, mm3: null }), null);
  });
});

describe('detalle del vehículo: una sola fuente de estado (docs/21)', () => {
  const leer = async ruta => (await import('node:fs')).readFileSync(new URL(ruta, import.meta.url), 'utf8');
  test('la vista no lleva colores sueltos ni la escala continua vieja', async () => {
    const src = await leer('../../assets/js/views/vehiculo-detalle.js');
    assert.doesNotMatch(src, /#[0-9a-fA-F]{3,8}\b/, 'sin hex en la vista: los colores salen de variables CSS');
    // «proyeccion» como nombre suelto era la vieja función de la vista; el campo aviso.proyeccion (domain/panel-rueda.js) sí puede estar.
    assert.doesNotMatch(src, /colorDesgaste|NIVEL_INFO|vd-leyenda|(?<!\.)proyeccion\b/);
    assert.match(src, /wearStatus/);
  });
  test('los chips filtran por una acción con aria-pressed; no hay chip del total y tocar el activo limpia el filtro', async () => {
    const src = await leer('../../assets/js/views/vehiculo-detalle.js');
    assert.match(src, /data-action="detalleFiltro"/);
    assert.match(src, /aria-pressed="\$\{filtro === clave\}"/);
    assert.doesNotMatch(src, /vd-chip-total/);
    assert.match(src, /clave && clave !== filtro \? clave : null/);
  });
  test('el detalle va a la vista, sin «Ver más» ni «Ver datos» y con las últimas 5 mediciones en una tabla', async () => {
    const src = await leer('../../assets/js/views/vehiculo-detalle.js');
    assert.match(src, /<h4>Medición actual<\/h4>/);
    assert.match(src, /umbral \$\{rango\}/);
    assert.match(src, /const ULTIMAS = 5;/);
    assert.doesNotMatch(src, /Ver más|Ver datos|Ocultar datos|masAbierto|class="vd-mas"/);
    assert.doesNotMatch(src, /Desgaste mayor al normal/);
  });
  test('la cabecera muestra todas las acciones del vehículo, sin menú «Más» ni el recuadro de alertas repetido', async () => {
    const src = await leer('../../assets/js/views/vehiculo-detalle.js');
    assert.doesNotMatch(src, /menuMas|partesRecuadro/);
    assert.match(src, /vd-cab-peligro/);
  });
});
