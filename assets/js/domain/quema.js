// Número de quema y km del neumático (lógica pura). docs/08 (apéndice C). Tests: tests/unit/quema.test.mjs
export const MAX_QUEMA = 40;
export const MAX_KM = 999999999;

// Texto del formulario -> { ok, valor } (valor null si está vacío) o { ok:false, error }. Recorta los extremos.
export function normalizarQuema(texto) {
  const t = String(texto ?? '').trim();
  if (t === '') return { ok: true, valor: null };
  if (t.length > MAX_QUEMA) return { ok: false, error: `El número de quema admite hasta ${MAX_QUEMA} caracteres` };
  return { ok: true, valor: t };
}

// Clave de comparación: sin distinguir mayúsculas (igual que el índice único lower(numero_quema)).
export const claveQuema = q => String(q ?? '').trim().toLowerCase();

// Km que ya traía el neumático: vacío = 0; entero >= 0 de hasta 9 dígitos. Rechaza decimales, signo y notación científica.
export const MAX_KM_PREVIOS = 1000000;
export function parseKmPrevios(texto) {
  const s = texto === null || texto === undefined ? '' : String(texto).trim();
  if (s === '') return { ok: true, valor: 0 };
  if (!/^\d{1,9}$/.test(s)) return { ok: false, error: 'Los km que ya traía el neumático deben ser un número entero mayor o igual a 0' };
  // Un neumático no llega al millón de km ni con varios recauchutados: casi siempre es un número mal escrito.
  if (Number(s) > MAX_KM_PREVIOS) return { ok: false, error: 'Los km que ya traía el neumático no pueden superar 1.000.000: revisar el número' };
  return { ok: true, valor: Number(s) };
}

// Odómetro del vehículo (dato aparte y opcional): vacío = no se informa. `actual` = odómetro guardado o null.
export function validarOdometroVehiculo(texto, actual = null) {
  const s = texto === null || texto === undefined ? '' : String(texto).trim();
  if (s === '') return { ok: true, valor: null };
  if (!/^\d{1,9}$/.test(s)) return { ok: false, error: 'El odómetro del vehículo debe ser un número entero mayor o igual a 0' };
  const v = Number(s);
  if (Number.isInteger(actual) && v < actual) {
    return { ok: false, error: `El odómetro del vehículo no puede ser menor al actual (${actual} km)` };
  }
  return { ok: true, valor: v };
}

// Un acumulado por encima del máximo que admite la carga es un dato importado sin control: se muestra señalado.
export const kmDudoso = km => Number.isFinite(Number(km)) && Number(km) > MAX_KM_PREVIOS;

// Con qué se nombra un neumático: su quema o, si no está cargada, el código con que llegó del listado del cliente.
// El rótulo «Código» queda a la vista: no se da por hecho que sea el número grabado.
const conTexto = t => String(t ?? '').trim();
export const codigoSinQuema = n => (n && !conTexto(n.numero_quema) ? conTexto(n.codigo) : '');
export function identificacion(n, sin = 'Sin quema') {
  const quema = conTexto(n && n.numero_quema);
  if (quema) return quema;
  const codigo = codigoSinQuema(n);
  return codigo ? `Código ${codigo}` : sin;
}
// Para completar una frase: «quema Q-1», «código 8641» o vacío.
export function identificacionEnFrase(n) {
  const quema = conTexto(n && n.numero_quema);
  if (quema) return `quema ${quema}`;
  const codigo = codigoSinQuema(n);
  return codigo ? `código ${codigo}` : '';
}
