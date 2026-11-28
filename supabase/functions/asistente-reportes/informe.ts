// Informes y aclaraciones (docs/24 §6): las dos tools que cierran una pregunta. El modelo elige bloques tipados y
// cita resultados (`r1`, `r1.tabla`, `r1.totales`); las cifras, tablas y gráficos se llenan acá con los datos de la
// sesión, y el panel los dibuja con sus plantillas. Nunca viaja HTML del modelo.
import type { Bloque, DefTool, Fuente, Resultado, SalidaTool, Sesion, TablaGuardada } from './contrato.ts';
import { esObjeto } from './campos.ts';
import { celda, titulo } from './sesion.ts';

export const MAX_BLOQUES = 20;
export const MAX_FILAS_TABLA = 2000;
const MAX_COLUMNAS = 12;
const MAX_PUNTOS: Record<string, number> = { barras: 60, lineas: 400, dispersion: 400 };
const MAX_SERIES = 4;
const MAX_ELEMENTOS = 30;
const MAX_SUGERENCIAS = 3;
const MAX_MEMORIA = 10;
const ESTADOS_SEMAFORO = ['bien', 'atencion', 'critico'] as const;
const CLASES_GRAFICO = ['barras', 'lineas', 'dispersion'] as const;

const CIERRES = ['armar_informe', 'pedir_aclaracion'];
export const esInforme = (nombre: string): boolean => CIERRES.includes(nombre);

const texto = { type: 'string' };

export function herramientasInforme(): DefTool[] {
  return [
    {
      type: 'function',
      function: {
        name: 'armar_informe',
        description:
          'Entrega la respuesta final como informe y termina la pregunta. Usarla siempre que la respuesta tenga una ' +
          'lista, una tabla, una cifra destacada, un gráfico, un semáforo o acciones. Las tablas, cifras y gráficos ' +
          'citan un resultado ya consultado: resultado es "r1", "r1.nombre_de_tabla" o "r1.totales". No copiar filas ' +
          'ni cifras a mano. Tipos de bloque y sus claves: ' +
          'titulo {texto}; texto {texto}; cifra {etiqueta, resultado, columna, fila}; ' +
          'tabla {resultado, titulo, columnas}; grafico {clase: barras|lineas|dispersion, titulo, resultado, x, series}; ' +
          'semaforo {titulo, elementos: [{etiqueta, estado: bien|atencion|critico, resultado, columna, fila}]}; ' +
          'acciones {titulo, elementos: [{texto, vehiculo_id}]}.',
        parameters: {
          type: 'object',
          properties: {
            titulo: texto,
            bloques: {
              type: 'array',
              minItems: 1,
              maxItems: MAX_BLOQUES,
              items: {
                type: 'object',
                properties: {
                  tipo: {
                    type: 'string',
                    enum: ['titulo', 'texto', 'cifra', 'tabla', 'grafico', 'semaforo', 'acciones'],
                  },
                  texto,
                  titulo: texto,
                  etiqueta: texto,
                  resultado: texto,
                  columna: texto,
                  fila: { type: 'integer', minimum: 1 },
                  columnas: { type: 'array', items: texto },
                  clase: { type: 'string', enum: [...CLASES_GRAFICO] },
                  x: texto,
                  series: { type: 'array', items: texto, maxItems: MAX_SERIES },
                  elementos: { type: 'array', items: { type: 'object' }, maxItems: MAX_ELEMENTOS },
                },
                required: ['tipo'],
              },
            },
            sugerencias: {
              type: 'array',
              items: texto,
              maxItems: MAX_SUGERENCIAS,
              description: 'Hasta 3 preguntas siguientes, cortas, que se puedan enviar tal cual.',
            },
            memoria_usada: {
              type: 'array',
              items: { type: 'integer' },
              description: 'Ids de las entradas de la memoria que se usaron para responder.',
            },
          },
          required: ['bloques'],
          additionalProperties: false,
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'pedir_aclaracion',
        description:
          'Pregunta algo antes de responder, con opciones que se eligen con un clic. Usarla solo si la pregunta es ' +
          'ambigua y la respuesta cambia según la opción. Termina la pregunta.',
        parameters: {
          type: 'object',
          properties: {
            pregunta: texto,
            opciones: { type: 'array', items: texto, minItems: 2, maxItems: 4 },
          },
          required: ['pregunta', 'opciones'],
          additionalProperties: false,
        },
      },
    },
  ];
}

class Invalido extends Error {}

function cadena(v: unknown, maximo: number, nombre: string): string {
  if (typeof v !== 'string' || v.trim() === '') throw new Invalido(`falta ${nombre}`);
  return Array.from(v.replace(/\*\*|`/g, '').trim()).slice(0, maximo).join('');
}

const opcional = (v: unknown, maximo: number): string | undefined =>
  typeof v === 'string' && v.trim() !== '' ? cadena(v, maximo, 'texto') : undefined;

interface Referencia {
  resultado: Resultado;
  /** null cuando se citan los totales. */
  tabla: TablaGuardada | null;
}

function referencia(sesion: Sesion, v: unknown): Referencia {
  if (typeof v !== 'string') throw new Invalido('falta resultado');
  const [id, nombre] = v.split('.');
  const resultado = sesion.resultados.get(id);
  if (!resultado) throw new Invalido(`resultado inexistente: ${id}`);
  if (nombre === 'totales') {
    if (!resultado.totales) throw new Invalido(`${id} no tiene totales`);
    return { resultado, tabla: null };
  }
  const tabla = nombre ? resultado.tablas.find((t) => t.nombre === nombre) : resultado.tablas[0];
  if (!tabla) {
    throw new Invalido(`${id} no tiene la tabla ${nombre}; tiene: ${resultado.tablas.map((t) => t.nombre).join(', ')}`);
  }
  return { resultado, tabla };
}

function fuenteDe(r: Referencia, mostradas: number): Fuente {
  return {
    tool: r.resultado.tool,
    desde: r.resultado.desde,
    hasta: r.resultado.hasta,
    filas: mostradas,
    total: r.tabla?.total ?? null,
    filtros: r.resultado.filtros,
    recortado: r.tabla !== null && (r.tabla.recortado || mostradas < r.tabla.filas.length),
  };
}

function columnaDe(disponibles: string[], v: unknown): string {
  if (typeof v !== 'string' || !disponibles.includes(v)) {
    throw new Invalido(`columna inexistente: ${String(v)}; hay: ${disponibles.join(', ')}`);
  }
  return v;
}

function valorCitado(sesion: Sesion, b: Record<string, unknown>): { valor: string; r: Referencia } {
  const r = referencia(sesion, b.resultado);
  const indice = typeof b.fila === 'number' && b.fila >= 1 ? Math.floor(b.fila) - 1 : 0;
  const fila = r.tabla ? r.tabla.filas[indice] : r.resultado.totales!;
  if (!fila) throw new Invalido(`fila inexistente en ${String(b.resultado)}`);
  const columna = columnaDe(r.tabla ? r.tabla.columnas : Object.keys(fila), b.columna);
  return { valor: celda(columna, fila[columna]), r };
}

function bloqueTabla(sesion: Sesion, b: Record<string, unknown>): Bloque {
  const r = referencia(sesion, b.resultado);
  // Los totales se muestran como una tabla de dos columnas.
  if (!r.tabla) {
    const filas = Object.entries(r.resultado.totales!).map(([k, v]) => [titulo(k), celda(k, v)]);
    return {
      tipo: 'tabla',
      titulo: opcional(b.titulo, 120),
      columnas: ['Dato', 'Valor'],
      filas,
      fuente: fuenteDe(r, filas.length),
    };
  }
  const pedidas = Array.isArray(b.columnas) && b.columnas.length > 0
    ? b.columnas.map((c) => columnaDe(r.tabla!.columnas, c))
    : r.tabla.columnas.filter((c) => !c.endsWith('_id'));
  // Una tabla vacía no tiene columnas: se dice en palabras.
  if (r.tabla.filas.length === 0) {
    const nombre = opcional(b.titulo, 120);
    return { tipo: 'parrafo', texto: nombre ? `${nombre}: sin resultados.` : 'Sin resultados.' };
  }
  const columnas = pedidas.slice(0, MAX_COLUMNAS);
  const filas = r.tabla.filas.slice(0, MAX_FILAS_TABLA);
  const vehiculos = filas.map((f) => (typeof f.vehiculo_id === 'number' ? f.vehiculo_id : null));
  const cubiertas = filas.map((f) => (typeof f.quema === 'string' && f.quema !== '' ? f.quema : null));
  return {
    tipo: 'tabla',
    titulo: opcional(b.titulo, 120),
    columnas: columnas.map(titulo),
    filas: filas.map((f) => columnas.map((c) => celda(c, f[c]))),
    ...(vehiculos.some((v) => v !== null) ? { vehiculos } : {}),
    ...(cubiertas.some((v) => v !== null) ? { cubiertas } : {}),
    fuente: fuenteDe(r, filas.length),
  };
}

function bloqueGrafico(sesion: Sesion, b: Record<string, unknown>): Bloque {
  const clase = CLASES_GRAFICO.find((c) => c === b.clase);
  if (!clase) throw new Invalido('clase de gráfico: barras, lineas o dispersion');
  const r = referencia(sesion, b.resultado);
  if (!r.tabla) throw new Invalido('un gráfico necesita una tabla, no los totales');
  const x = columnaDe(r.tabla.columnas, b.x);
  if (!Array.isArray(b.series) || b.series.length === 0) throw new Invalido('faltan series');
  const series = b.series.slice(0, MAX_SERIES).map((s) => columnaDe(r.tabla!.columnas, s));
  const filas = r.tabla.filas.slice(0, MAX_PUNTOS[clase]);
  if (filas.length === 0) throw new Invalido('no hay filas para graficar');
  const numero = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const valores = series.map((s) => ({ nombre: titulo(s), valores: filas.map((f) => numero(f[s])) }));
  if (valores.some((s) => s.valores.every((v) => v === null))) {
    throw new Invalido('cada serie debe ser una columna numérica');
  }
  const ejeNumerico = clase === 'dispersion' ? filas.map((f) => numero(f[x])) : null;
  if (ejeNumerico && ejeNumerico.every((v) => v === null)) {
    throw new Invalido('en dispersión, x debe ser una columna numérica');
  }
  return {
    tipo: 'grafico',
    clase,
    titulo: cadena(b.titulo, 120, 'titulo del gráfico'),
    etiquetas: filas.map((f) => celda(x, f[x])),
    ...(ejeNumerico ? { x: ejeNumerico } : {}),
    ejeX: titulo(x),
    series: valores,
    fuente: fuenteDe(r, filas.length),
  };
}

function elementos(b: Record<string, unknown>): Array<Record<string, unknown>> {
  if (!Array.isArray(b.elementos) || b.elementos.length === 0 || !b.elementos.every(esObjeto)) {
    throw new Invalido('faltan elementos');
  }
  return b.elementos.slice(0, MAX_ELEMENTOS);
}

function bloqueDe(sesion: Sesion, b: Record<string, unknown>): Bloque {
  switch (b.tipo) {
    case 'titulo':
      return { tipo: 'titulo', texto: cadena(b.texto, 120, 'texto') };
    case 'texto':
      return { tipo: 'parrafo', texto: cadena(b.texto, 2000, 'texto') };
    case 'cifra': {
      const { valor, r } = valorCitado(sesion, b);
      return { tipo: 'cifra', etiqueta: cadena(b.etiqueta, 120, 'etiqueta'), valor, fuente: fuenteDe(r, 1) };
    }
    case 'tabla':
      return bloqueTabla(sesion, b);
    case 'grafico':
      return bloqueGrafico(sesion, b);
    case 'semaforo':
      return {
        tipo: 'semaforo',
        titulo: opcional(b.titulo, 120),
        elementos: elementos(b).map((e) => {
          const estado = ESTADOS_SEMAFORO.find((x) => x === e.estado);
          if (!estado) throw new Invalido('estado de semáforo: bien, atencion o critico');
          const valor = e.resultado === undefined ? undefined : valorCitado(sesion, e).valor;
          return {
            etiqueta: cadena(e.etiqueta, 120, 'etiqueta'),
            estado,
            ...(valor === undefined ? {} : { valor }),
          };
        }),
      };
    case 'acciones':
      return {
        tipo: 'acciones',
        titulo: opcional(b.titulo, 120),
        elementos: elementos(b).map((e) => {
          const id = e.vehiculo_id;
          // Solo se enlaza un vehículo que apareció en los datos consultados.
          const vehiculoId = typeof id === 'number' && sesion.vehiculos.has(id) ? id : null;
          return { texto: cadena(e.texto, 300, 'texto'), vehiculoId };
        }),
      };
    default:
      throw new Invalido(`tipo de bloque desconocido: ${String(b.tipo)}`);
  }
}

const textos = (v: unknown, maximo: number, largo: number): string[] =>
  (Array.isArray(v) ? v : []).map((x) => opcional(x, largo)).filter((x): x is string => x !== undefined)
    .slice(0, maximo);

/** Valida y arma el cierre. Un bloque inválido rechaza todo el informe, con el motivo para que el modelo lo corrija. */
export function informar(nombre: string, entrada: Record<string, unknown>, sesion: Sesion): SalidaTool {
  try {
    if (nombre === 'pedir_aclaracion') {
      const opciones = textos(entrada.opciones, 4, 80);
      if (opciones.length < 2) throw new Invalido('se necesitan de 2 a 4 opciones');
      return {
        contenido: JSON.stringify({ ok: true }),
        fuente: null,
        cierre: { tipo: 'aclaracion', pregunta: cadena(entrada.pregunta, 300, 'pregunta'), opciones },
      };
    }
    if (!Array.isArray(entrada.bloques) || entrada.bloques.length === 0) throw new Invalido('faltan bloques');
    const bloques = entrada.bloques.slice(0, MAX_BLOQUES).map((b, i) => {
      try {
        if (!esObjeto(b)) throw new Invalido('no es un objeto');
        return bloqueDe(sesion, b);
      } catch (e) {
        if (e instanceof Invalido) throw new Invalido(`bloque ${i + 1}: ${e.message}`);
        throw e;
      }
    });
    const memoriaUsada = (Array.isArray(entrada.memoria_usada) ? entrada.memoria_usada : [])
      .filter((x): x is number => typeof x === 'number' && Number.isSafeInteger(x) && x > 0)
      .slice(0, MAX_MEMORIA);
    return {
      contenido: JSON.stringify({ ok: true }),
      fuente: null,
      cierre: {
        tipo: 'informe',
        titulo: opcional(entrada.titulo, 120) ?? null,
        bloques,
        sugerencias: textos(entrada.sugerencias, MAX_SUGERENCIAS, 120),
        memoriaUsada,
      },
    };
  } catch (e) {
    if (!(e instanceof Invalido)) throw e;
    return { contenido: JSON.stringify({ error: 'informe_invalido', detalle: e.message }), fuente: null };
  }
}
