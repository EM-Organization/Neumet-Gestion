import { assert, assertEquals, assertStringIncludes } from 'jsr:@std/assert@1';
import { informar, MAX_FILAS_TABLA } from './informe.ts';
import { crearSesion, registrar } from './sesion.ts';
import type { Bloque, Cierre } from './contrato.ts';

function sesionConDatos(filas = 3) {
  const sesion = crearSesion();
  registrar(sesion, 'estado_flota', '', {
    tablas: {
      filas: {
        filas: Array.from({ length: filas }, (_, i) => ({
          vehiculo_id: i + 1,
          vehiculo: i === 0 ? '<script>alert(1)</script>' : `Camión ${i + 1}`,
          quema: `Q${i}`,
          huella_minima_mm: i + 2.5,
          ultima_medicion: '2026-11-02T10:00:00Z',
          estado: 'desgaste_limite',
        })),
        total: filas,
      },
    },
    totales: { total_filas: filas },
    desde: '2026-11-01',
    hasta: '2026-11-30',
  });
  return sesion;
}

const informe = (bloques: unknown[], sesion = sesionConDatos(), extra: Record<string, unknown> = {}) =>
  informar('armar_informe', { bloques, ...extra }, sesion);
const bloques = (cierre: Cierre | undefined): Bloque[] => {
  assert(cierre?.tipo === 'informe');
  return cierre.bloques;
};

Deno.test('la tabla sale de los datos: títulos, celdas, enlaces y fuente', () => {
  const [tabla] = bloques(informe([{ tipo: 'tabla', resultado: 'r1', titulo: 'Posiciones' }]).cierre);
  assert(tabla.tipo === 'tabla');
  assertEquals(tabla.columnas, ['Vehículo', 'Quema', 'Huella mínima (mm)', 'Última medición', 'Estado']);
  assertEquals(tabla.filas[1], ['Camión 2', 'Q1', '3,5', '02/11/2026', 'Desgaste límite']);
  assertEquals(tabla.vehiculos, [1, 2, 3]);
  assertEquals(tabla.cubiertas, ['Q0', 'Q1', 'Q2']);
  assertEquals([tabla.fuente?.tool, tabla.fuente?.total, tabla.fuente?.recortado], ['estado_flota', 3, false]);
  // El texto de los datos viaja como texto: lo escapa el panel.
  assertEquals(tabla.filas[0][0], '<script>alert(1)</script>');
});

Deno.test('una tabla más grande que el máximo queda recortada y lo dice', () => {
  const [tabla] = bloques(informe([{ tipo: 'tabla', resultado: 'r1' }], sesionConDatos(MAX_FILAS_TABLA + 1)).cierre);
  assert(tabla.tipo === 'tabla');
  assertEquals([tabla.filas.length, tabla.fuente?.recortado], [MAX_FILAS_TABLA, true]);
});

Deno.test('cifra y semáforo toman el valor del resultado, no del modelo', () => {
  const [cifra, semaforo] = bloques(
    informe([
      { tipo: 'cifra', etiqueta: 'Posiciones', resultado: 'r1.totales', columna: 'total_filas', valor: '999' },
      {
        tipo: 'semaforo',
        elementos: [{ etiqueta: 'Menor huella', estado: 'critico', resultado: 'r1', columna: 'huella_minima_mm' }],
      },
    ]).cierre,
  );
  assert(cifra.tipo === 'cifra' && semaforo.tipo === 'semaforo');
  assertEquals(cifra.valor, '3');
  assertEquals(semaforo.elementos[0].valor, '2,5');
});

Deno.test('gráfico: series numéricas del resultado', () => {
  const [grafico] = bloques(
    informe([
      {
        tipo: 'grafico',
        clase: 'barras',
        titulo: 'Huella',
        resultado: 'r1',
        x: 'vehiculo',
        series: ['huella_minima_mm'],
      },
    ]).cierre,
  );
  assert(grafico.tipo === 'grafico');
  assertEquals(grafico.series, [{ nombre: 'Huella mínima (mm)', valores: [2.5, 3.5, 4.5] }]);
});

Deno.test('las acciones solo enlazan vehículos vistos en los datos', () => {
  const [acciones] = bloques(
    informe([{
      tipo: 'acciones',
      elementos: [{ texto: 'Medir', vehiculo_id: 2 }, { texto: 'Otro', vehiculo_id: 999 }],
    }])
      .cierre,
  );
  assert(acciones.tipo === 'acciones');
  assertEquals(acciones.elementos.map((e) => e.vehiculoId), [2, null]);
});

Deno.test('un bloque inválido rechaza todo el informe y dice cuál', () => {
  const casos: unknown[] = [
    { tipo: 'html', texto: '<b>' },
    { tipo: 'tabla', resultado: 'r9' },
    { tipo: 'tabla', resultado: 'r1', columnas: ['no_existe'] },
    { tipo: 'cifra', etiqueta: 'x', resultado: 'r1', columna: 'vehiculo', fila: 99 },
    { tipo: 'grafico', clase: 'barras', titulo: 't', resultado: 'r1', x: 'vehiculo', series: ['quema'] },
    { tipo: 'grafico', clase: 'torta', titulo: 't', resultado: 'r1', x: 'vehiculo', series: ['huella_minima_mm'] },
  ];
  for (const malo of casos) {
    const salida = informe([{ tipo: 'texto', texto: 'ok' }, malo]);
    assertEquals(salida.cierre, undefined);
    assertEquals(JSON.parse(salida.contenido).error, 'informe_invalido');
    assertStringIncludes(JSON.parse(salida.contenido).detalle, 'bloque 2');
  }
});

Deno.test('sugerencias y memoria usada quedan acotadas', () => {
  const { cierre } = informe([{ tipo: 'texto', texto: 'ok' }], sesionConDatos(), {
    sugerencias: ['a', 'b', 'c', 'd', 7],
    memoria_usada: [4, -1, 'x'],
  });
  assert(cierre?.tipo === 'informe');
  assertEquals([cierre.sugerencias, cierre.memoriaUsada], [['a', 'b', 'c'], [4]]);
});

Deno.test('pedir_aclaracion exige de 2 a 4 opciones', () => {
  const sesion = crearSesion();
  const bien = informar('pedir_aclaracion', { pregunta: '¿Qué período?', opciones: ['Octubre', 'Noviembre'] }, sesion);
  assertEquals(bien.cierre, { tipo: 'aclaracion', pregunta: '¿Qué período?', opciones: ['Octubre', 'Noviembre'] });
  const mal = informar('pedir_aclaracion', { pregunta: '¿Qué período?', opciones: ['Octubre'] }, sesion);
  assertEquals(mal.cierre, undefined);
});
