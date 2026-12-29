// Formato es-AR para números y fechas (funciones puras, sin DOM). Tests: tests/unit/formato.test.mjs
const LOCALE = 'es-AR';
const vacio = v => v === null || v === undefined || v === '';
const noNum = v => vacio(v) || !Number.isFinite(Number(v));

// 1234.5 -> "1.234,5". Sin dato (null, '', NaN) -> '—'.
export function fmtNum(v, decimales = 0) {
  if (noNum(v)) return '—';
  return Number(v).toLocaleString(LOCALE, { minimumFractionDigits: decimales, maximumFractionDigits: decimales });
}

// Texto armado en la base («Neumático crítico: 4.2 mm»): pasa el punto decimal a coma (es-AR) sin tocar el resto del texto.
export const comaDecimal = t => String(t ?? '').replace(/(\d)\.(\d)/g, '$1,$2');

// Milímetros con un decimal: 6.25 -> "6,3 mm".
// Toda huella se MUESTRA TRUNCADA a un decimal (7,97 -> «7,9»): lo que se ve coincide con lo que se decide, y dos
// pantallas no muestran números distintos de la misma medición (decisión del 2026-11-21, docs/21).
export function truncar1(v) {
  if (noNum(v)) return null;
  // Primero a 2 decimales (la precisión de la base) para que el error de coma flotante no mueva el corte (2,3*10 = 22,999…).
  return Math.floor(Math.round(Number(v) * 100) / 10) / 10;
}
export const fmtMedida = v => (noNum(v) ? '—' : fmtNum(truncar1(v), 1));
export const fmtMm = v => (noNum(v) ? '—' : `${fmtMedida(v)} mm`);

// Pesos argentinos sin decimales: 50000 -> "$ 50.000".
export const fmtPesos = v => (noNum(v) ? '—' : `$ ${fmtNum(v, 0)}`);

const fechaOk = d => { if (vacio(d)) return null; const t = new Date(d); return Number.isNaN(t.getTime()) ? null : t; };

// "15/06/2026": el formato de fecha de todo el panel (docs/14 §1).
export function fmtFecha(d) {
  const t = fechaOk(d);
  return t ? t.toLocaleDateString(LOCALE, { day: '2-digit', month: '2-digit', year: 'numeric' }) : '—';
}

// "15/06/2026, 09:30"
export function fmtFechaHora(d) {
  const t = fechaOk(d);
  return t ? t.toLocaleString(LOCALE, { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }) : '—';
}

// "15 de junio de 2026"
export function fmtFechaLarga(d) {
  const t = fechaOk(d);
  return t ? t.toLocaleDateString(LOCALE, { day: 'numeric', month: 'long', year: 'numeric' }) : '—';
}

// Plural simple: plural(1,'alerta') -> "1 alerta"; plural(3,'alerta') -> "3 alertas"; plural(2,'vez','veces') -> "2 veces".
export const plural = (n, uno, varios = `${uno}s`) => `${fmtNum(n)} ${Number(n) === 1 ? uno : varios}`;
