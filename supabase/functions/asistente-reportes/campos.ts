// Argumentos de las tools: de cada `Campo` salen el esquema que ve el modelo y la validación estricta.
import { posInt } from '../_shared/acceso.ts';

export type Campo =
  | { tipo: 'entero'; descripcion: string; minimo: number; maximo: number; requerido?: boolean }
  | { tipo: 'enum'; descripcion: string; valores: readonly string[]; requerido?: boolean }
  | { tipo: 'fecha'; descripcion: string; requerido?: boolean }
  | { tipo: 'booleano'; descripcion: string; requerido?: boolean }
  | { tipo: 'texto'; descripcion: string; maximo: number; patron?: RegExp; requerido?: boolean }
  /** Estructura con esquema propio; `validar` devuelve el valor limpio o undefined. */
  | {
    tipo: 'json';
    descripcion: string;
    esquema: Record<string, unknown>;
    validar: (bruto: unknown) => unknown;
    requerido?: boolean;
  };

export type Campos = Record<string, Campo>;
export type Valores = Record<string, unknown>;

export interface Fallo {
  error: string;
  detalle?: string;
}

/** Resultado de un paso. `ok` separa el fallo de cualquier clave que mande el modelo (p. ej. `error` en los argumentos). */
export type Intento<T> = { ok: true; valor: T } | { ok: false; fallo: Fallo };

export const bien = <T>(valor: T): Intento<T> => ({ ok: true, valor });
export const mal = (error: string, detalle?: string): { ok: false; fallo: Fallo } => ({
  ok: false,
  fallo: detalle === undefined ? { error } : { error, detalle },
});

const PATRON_FECHA = /^(\d{4})-(\d{2})-(\d{2})$/;

export function fechaValida(texto: string): boolean {
  const m = PATRON_FECHA.exec(texto);
  if (!m) return false;
  const anio = Number(m[1]);
  const mes = Number(m[2]);
  const dia = Number(m[3]);
  // Date normaliza 2026-02-30 a marzo: comparar las partes detecta las fechas que no existen.
  const fecha = new Date(Date.UTC(anio, mes - 1, dia));
  return fecha.getUTCFullYear() === anio && fecha.getUTCMonth() === mes - 1 && fecha.getUTCDate() === dia;
}

export const esObjeto = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

function leerCampo(campo: Campo, bruto: unknown): unknown {
  switch (campo.tipo) {
    case 'entero': {
      const n = posInt(bruto);
      return n !== null && n >= campo.minimo && n <= campo.maximo ? n : undefined;
    }
    case 'enum':
      return typeof bruto === 'string' && campo.valores.includes(bruto) ? bruto : undefined;
    case 'fecha':
      return typeof bruto === 'string' && fechaValida(bruto) ? bruto : undefined;
    case 'booleano':
      return typeof bruto === 'boolean' ? bruto : undefined;
    case 'texto': {
      if (typeof bruto !== 'string') return undefined;
      const texto = bruto.trim();
      if (texto.length === 0 || texto.length > campo.maximo) return undefined;
      if (campo.patron && !campo.patron.test(texto)) return undefined;
      return texto;
    }
    case 'json':
      return campo.validar(bruto);
  }
}

/** Valida contra la declaración. `cliente_id` se ignora: lo pone la función, nunca el modelo. */
export function validar(campos: Campos, entrada: Record<string, unknown>): Intento<Valores> {
  const desconocido = Object.keys(entrada).find((clave) => clave !== 'cliente_id' && !Object.hasOwn(campos, clave));
  if (desconocido !== undefined) return mal('argumento_invalido', desconocido);
  const valores: Valores = {};
  for (const [nombre, campo] of Object.entries(campos)) {
    const bruto = entrada[nombre];
    if (bruto === undefined || bruto === null) {
      if (campo.requerido) return mal('argumento_invalido', nombre);
      continue;
    }
    const valor = leerCampo(campo, bruto);
    if (valor === undefined) return mal('argumento_invalido', nombre);
    valores[nombre] = valor;
  }
  return bien(valores);
}

export function parsearArgumentos(texto: string): Intento<Record<string, unknown>> {
  let bruto: unknown;
  try {
    bruto = JSON.parse(texto.trim() === '' ? '{}' : texto);
  } catch {
    return mal('argumento_invalido', 'json');
  }
  return esObjeto(bruto) ? bien(bruto) : mal('argumento_invalido', 'json');
}

function propiedadJson(campo: Campo): Record<string, unknown> {
  switch (campo.tipo) {
    case 'entero':
      return { type: 'integer', minimum: campo.minimo, maximum: campo.maximo, description: campo.descripcion };
    case 'enum':
      return { type: 'string', enum: [...campo.valores], description: campo.descripcion };
    case 'fecha':
      return { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$', description: campo.descripcion };
    case 'booleano':
      return { type: 'boolean', description: campo.descripcion };
    case 'texto':
      return { type: 'string', minLength: 1, maxLength: campo.maximo, description: campo.descripcion };
    case 'json':
      return { ...campo.esquema, description: campo.descripcion };
  }
}

export function esquemaDe(campos: Campos): Record<string, unknown> {
  const requeridos = Object.entries(campos)
    .filter(([, campo]) => campo.requerido)
    .map(([nombre]) => nombre);
  return {
    type: 'object',
    properties: Object.fromEntries(Object.entries(campos).map(([nombre, campo]) => [nombre, propiedadJson(campo)])),
    ...(requeridos.length > 0 ? { required: requeridos } : {}),
    additionalProperties: false,
  };
}
