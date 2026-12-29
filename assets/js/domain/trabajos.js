// PURO: textos y cálculos de «Trabajos de la semana» (RN-18) e «Inspecciones» (RN-19). La prioridad y el orden vienen de la base.
import { fmtNum, fmtMm } from './formato.js';

export const PESTANAS_TRABAJOS = Object.freeze(['trabajos', 'inspecciones', 'inspeccionados']);

// Acción de plan_de_trabajo: texto, color de chip y símbolo (nunca solo color; rojo solo para retirar; ◆ es de «Mayor desgaste», docs/14 §3).
const ACCIONES = {
  retirar: { texto: 'Retirar', color: 'red', simbolo: '×' },
  pasar_atras_ya: { texto: 'Pasar atrás ya', color: 'orange', simbolo: '◎' },
  alinear: { texto: 'Alinear', color: 'orange', simbolo: '◎' },
  revisar_desgaste_irregular: { texto: 'Revisar desgaste irregular', color: 'orange', simbolo: '◎' },
  pasar_atras: { texto: 'Pasar atrás', color: 'orange', simbolo: '◎' },
  primera_rotacion: { texto: 'Primera rotación', color: 'blue', simbolo: '↻' },
  medir: { texto: 'Medir', color: 'gray', simbolo: '–' },
};
export const presentacionAccion = accion => ACCIONES[accion] || { texto: accion, color: 'gray', simbolo: '–' };

// El milímetro que justifica la acción: huella mínima, o la diferencia entre huellas en alinear y desgaste irregular.
export function datoAccion({ accion, valor_mm: v }) {
  if (v === null || v === undefined) return '';
  return accion === 'alinear' || accion === 'revisar_desgaste_irregular' ? `diferencia ${fmtMm(v)}` : fmtMm(v);
}

// Lunes de la semana de `hoy`, como «21/12».
export function lunesDeLaSemana(hoy = new Date()) {
  const d = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate());
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
}

// Milímetros bajados entre la medición anterior y la del día. Positivo = bajó; null = sin anterior.
export function bajada({ mm, mm_antes: antes }) {
  if (mm === null || mm === undefined || antes === null || antes === undefined) return null;
  return Math.round((Number(antes) - Number(mm)) * 10) / 10;
}

export function textoBajada(b) {
  if (b === null) return 'Sin medición anterior';
  if (b === 0) return 'Sin cambio';
  return b > 0 ? `Bajó ${fmtMm(b)}` : `Subió ${fmtMm(-b)}`;
}

// Datos del resumen de un vehículo inspeccionado, uno por elemento.
export function datosInspeccion(v) {
  const bajadas = v.posiciones.map(bajada).filter(b => b !== null);
  const partes = [`${v.posiciones.length} ${v.posiciones.length === 1 ? 'posición' : 'posiciones'}`];
  partes.push(bajadas.length ? `mayor bajada ${fmtMm(Math.max(0, ...bajadas))}` : 'sin medición anterior');
  if (v.km !== null && v.km !== undefined) partes.push(`${fmtNum(v.km)} km desde la anterior`);
  return partes;
}

// Pestaña a la que lleva la flecha izquierda o derecha, con vuelta en los extremos; null si la tecla no es una flecha.
export function pestanaVecina(actual, tecla) {
  const paso = { ArrowRight: 1, ArrowLeft: -1 }[tecla];
  if (!paso) return null;
  const n = PESTANAS_TRABAJOS.length;
  return PESTANAS_TRABAJOS[(PESTANAS_TRABAJOS.indexOf(actual) + paso + n) % n];
}
