// PURO: informe de neumáticos montados y proyección de su vida en km (seguimiento_montados).
// Regla: no se proyecta con datos que faltan o dudosos; se dice cuál falta.
import { buildCsv } from './reportes.js';
import { truncar1 } from './formato.js';
import { nombrePosicion } from './posicion.js';
import { tipoLayout } from './distribucion.js';
import { etiquetaCoche } from './coche.js';

const POSICION_AUXILIO = 99;
const num = v => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v))) ? null : Number(v);

// km de la vida actual: en primera vida son todos los del neumático; en un recauchutado solo se conocen si no traía km
// ni se recauchutó aquí (si no, mezclan vidas anteriores).
function kmVidaActual(f) {
  const total = f.km_confiable ? num(f.km_totales) : null;
  if (total === null) return { km: null, falta: 'km recorridos (odómetro)' };
  if (f.recauchutado && (num(f.km_previos) > 0 || f.recauchutado_en_plataforma)) return { km: null, falta: 'km desde el último recauchutado' };
  return { km: total, falta: null };
}

export function analizar(f) {
  const inicial = num(f.profundidad_inicial_mm);
  const actual = num(f.minimo);
  const umbral = num(f.umbral_retiro_mm);
  const vida = kmVidaActual(f);
  const falta = [];
  if (Number(f.posicion) === POSICION_AUXILIO) falta.push('es el auxilio: no rueda');
  else {
    if (actual === null) falta.push('medición de las tres huellas');
    else if (f.en_revision) falta.push('resolver la última medición, en revisión');
    if (inicial === null) falta.push('profundidad inicial');
    if (vida.km === null) falta.push(vida.falta);
    else if (vida.km <= 0) falta.push('km recorridos');
    if (inicial !== null && actual !== null && inicial - actual <= 0) falta.push('que la huella haya bajado desde la inicial');
    if (umbral === null) falta.push('umbral de retiro');
  }
  const acumulados = f.km_confiable ? num(f.km_totales) : null;
  const base = {
    ...f, inicial, actual, kmVida: vida.km, kmAcumulados: acumulados ?? (num(f.km_previos) > 0 ? num(f.km_previos) : null),
    kmAcumuladosMinimo: acumulados === null && num(f.km_previos) > 0, falta,
    posicionTexto: nombrePosicion(f.posicion, tipoLayout(f)),
  };
  if (falta.length) return { ...base, kmPorMm: null, kmRestantes: null, kmProyectados: null };
  const kmPorMm = vida.km / (inicial - actual);
  const kmRestantes = Math.round(kmPorMm * Math.max(0, actual - umbral));
  return { ...base, kmPorMm: Math.round(kmPorMm), kmRestantes, kmProyectados: vida.km + kmRestantes };
}

const clave = t => String(t ?? '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
export const marcaDe = f => String(f.marca ?? '').trim().toUpperCase() || 'SIN MARCA';

// tipo: '' | 'recap' | 'sinRecap'.
export function filtrarSeguimiento(filas, { texto = '', marca = '', tipo = '' } = {}) {
  const q = clave(texto);
  return (filas || []).filter(f => (!q || clave(`${etiquetaCoche(f.vehiculo)} ${f.vehiculo}`).includes(q) || clave(f.patente).includes(q))
    && (!marca || marcaDe(f) === marca)
    && (!tipo || (tipo === 'recap') === !!f.recauchutado));
}

export const marcasDe = filas => [...new Set((filas || []).map(marcaDe))].sort((a, b) => a.localeCompare(b, 'es'));

// Cuántos se pueden proyectar y, de los que no, qué dato falta más (el auxilio no cuenta como faltante).
export function resumenSeguimiento(filas) {
  const faltan = new Map();
  for (const f of filas || []) {
    if (Number(f.posicion) === POSICION_AUXILIO) continue;
    for (const m of f.falta) faltan.set(m, (faltan.get(m) || 0) + 1);
  }
  return {
    total: (filas || []).length,
    conProyeccion: (filas || []).filter(f => f.kmProyectados !== null).length,
    faltan: [...faltan.entries()].sort((a, b) => b[1] - a[1]),
  };
}

export const tipoTexto = f => (f.recauchutado ? (Number(f.vida) > 0 ? `Recauchutado ${f.vida}` : 'Recauchutado') : 'No recauchutado');

export const CSV_SEGUIMIENTO = ['Vehículo', 'Matrícula', 'Sucursal', 'Posición', 'Número de quema', 'Marca', 'Modelo', 'Medida', 'Tipo',
  'Profundidad inicial (mm)', 'Profundidad mínima actual (mm)', 'Km vida actual', 'Km acumulados', 'Km acumulados es un mínimo',
  'Km por mm', 'Km restantes', 'Km totales proyectados', 'Datos que faltan'];

export function seguimientoCsv(filas) {
  return buildCsv(CSV_SEGUIMIENTO, (filas || []).map(f => [f.vehiculo, f.patente ?? '', f.sucursal ?? '', f.posicionTexto,
    f.numero_quema ?? '', f.marca ?? '', f.modelo ?? '', f.medida ?? '', tipoTexto(f), f.inicial, truncar1(f.actual),
    f.kmVida, f.kmAcumulados, f.kmAcumuladosMinimo ? 'sí' : '', f.kmPorMm, f.kmRestantes, f.kmProyectados, f.falta.join('; ')]));
}
