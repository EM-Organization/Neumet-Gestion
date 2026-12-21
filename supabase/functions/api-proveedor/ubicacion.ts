// Ubicación explícita de cada rueda para la app: eje (1 = delantero), lado y, en ejes dobles, exterior o interior.
// Misma numeración que dibuja el panel (tests/unit/ubicacion-api.test.mjs la compara rueda por rueda):
// ejes de adelante hacia atrás; simple = izquierdo, derecho; doble = izq. exterior, izq. interior, der. interior, der. exterior.

/** Ejes por código de distribución, de adelante hacia atrás (S = simple, D = doble). */
const EJES: Record<string, string> = { '4x2': 'SD', '6x2': 'SDS', '6x4': 'SDD', '8x2': 'SSDS', '8x4': 'SSDD' };
/** Sin distribución definida, el panel dibuja según tipo_ruedas. */
const EJES_POR_TIPO: Record<number, string> = { 10: 'SDD', 16: 'SDDDS' };
const NOMBRE: Record<string, 'simple' | 'doble'> = { S: 'simple', D: 'doble' };
const POS_AUXILIO = 99;

export interface Ubicacion {
  eje: number | null;
  lado: 'izquierdo' | 'derecho' | null;
  ubicacion: 'exterior' | 'interior' | null;
}

const SIN_UBICACION: Ubicacion = { eje: null, lado: null, ubicacion: null };

export function ubicacionDe(posicion: number, distribucion: string | null, tipoRuedas: number | null): Ubicacion {
  const ejes = EJES[distribucion ?? ''] ?? EJES_POR_TIPO[tipoRuedas ?? 0];
  if (!ejes || posicion === POS_AUXILIO) return SIN_UBICACION;
  let desde = 1;
  for (let i = 0; i < ejes.length; i++) {
    const n = ejes[i] === 'D' ? 4 : 2;
    if (posicion >= desde && posicion < desde + n) {
      const k = posicion - desde;
      if (n === 2) return { eje: i + 1, lado: k === 0 ? 'izquierdo' : 'derecho', ubicacion: null };
      return { eje: i + 1, lado: k < 2 ? 'izquierdo' : 'derecho', ubicacion: k === 0 || k === 3 ? 'exterior' : 'interior' };
    }
    desde += n;
  }
  return SIN_UBICACION;
}

/** `{codigo, ejes}` del vehículo; ambos null si no tiene una distribución del catálogo. */
export function configuracionDe(distribucion: string | null): { codigo: string | null; ejes: ('simple' | 'doble')[] | null } {
  const ejes = EJES[distribucion ?? ''];
  return ejes ? { codigo: distribucion, ejes: [...ejes].map((e) => NOMBRE[e]) } : { codigo: null, ejes: null };
}

/** Código del catálogo que tiene exactamente esos ejes, o null (p. ej. «otra distribución»). */
export function codigoDeEjes(ejes: readonly string[]): string | null {
  const patron = ejes.map((e) => (e === 'simple' ? 'S' : e === 'doble' ? 'D' : '?')).join('');
  return Object.keys(EJES).find((c) => EJES[c] === patron) ?? null;
}
