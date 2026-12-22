// PURO: carga seguida de odómetros (Vehículos › «Cargar odómetros»).
import { fmtNum } from './formato.js';
import { etiquetaCoche } from './coche.js';

// Un salto mayor que esto entre dos lecturas suele ser un dígito de más: se pide confirmar.
export const SALTO_A_CONFIRMAR_KM = 100000;
export const MAX_ODOMETRO_KM = 9999999;

// {ok, valor} | {ok:false, error, confirmar?}. Aquí no se baja un odómetro: se corrige desde la ficha del vehículo.
export function validarLectura(actual, texto, confirmado = false) {
  const limpio = String(texto ?? '').trim().replace(/\./g, '');
  if (!/^\d+$/.test(limpio)) return { ok: false, error: 'Escribir solo números' };
  const valor = Number(limpio);
  if (valor > MAX_ODOMETRO_KM) return { ok: false, error: 'Demasiados dígitos' };
  const previo = actual === null || actual === undefined ? null : Number(actual);
  if (previo !== null && valor < previo) return { ok: false, error: `Es menor que el anterior (${fmtNum(previo)} km). Corregirlo desde la ficha del vehículo` };
  if (previo !== null && valor - previo > SALTO_A_CONFIRMAR_KM && !confirmado) {
    return { ok: false, confirmar: true, error: `Son ${fmtNum(valor - previo)} km más que el anterior. Enter otra vez para guardar` };
  }
  return { ok: true, valor };
}

const clave = t => String(t ?? '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
export function filtrarYOrdenar(vehiculos, texto = '') {
  const q = clave(texto);
  return (vehiculos || [])
    .filter(v => !q || clave(`${etiquetaCoche(v.nombre)} ${v.nombre}`).includes(q) || clave(v.patente).includes(q))
    .sort((a, b) => String(a.nombre).localeCompare(String(b.nombre), 'es', { numeric: true }));
}
