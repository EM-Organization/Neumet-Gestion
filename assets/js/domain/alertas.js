// Dominio: alertas con estado y su presentación (docs/08 apéndice M). Funciones PURAS (sin DOM ni supabase).
// Entradas = filas de v_alertas (estado: abierta | reconocida; silenciada_hasta; tipo; color; severidad).
import { ESTADOS } from './estado-desgaste.js';
import { fmtNum } from './formato.js';

export const ESTADO_ALERTA_LABEL = { abierta: 'Abierta', reconocida: 'Reconocida', silenciada: 'Silenciada' };
// Color del chip de estado: el rojo es de lo crítico (el neumático), no del estado de gestión de la alerta. «Abierta» pide
// atención (naranja); las otras dos ya están atendidas o postergadas (gris). El texto y el símbolo dicen el estado igual.
export const CHIP_ESTADO_ALERTA = { abierta: ['orange', '●'], reconocida: ['gray', '✓'], silenciada: ['gray', '–'] };
export const DIAS_SILENCIO = 7;
export const NOTA_MAX = 200;

const ts = v => { const t = Date.parse(v); return Number.isNaN(t) ? null : t; };

// Silenciada = abierta o reconocida con silencio vigente. Sin estado (filas previas a la migración) = abierta.
export function estadoAlerta(a, ahora = Date.now()) {
  const hasta = ts(a && a.silenciada_hasta);
  if (hasta !== null && hasta > ahora) return 'silenciada';
  return a && a.estado === 'reconocida' ? 'reconocida' : 'abierta';
}
export const etiquetaEstadoAlerta = e => ESTADO_ALERTA_LABEL[e] || ESTADO_ALERTA_LABEL.abierta;

export function contarPorEstadoAlerta(alertas, ahora = Date.now()) {
  const c = { abierta: 0, reconocida: 0, silenciada: 0 };
  for (const a of alertas || []) c[estadoAlerta(a, ahora)]++;
  return c;
}

export function filtrarPorEstadoAlerta(alertas, estado = '', ahora = Date.now()) {
  return (alertas || []).filter(a => !estado || estadoAlerta(a, ahora) === estado);
}

// Alertas que nadie atendió: abiertas y no silenciadas (las que Inicio destaca).
export const sinReconocer = (alertas, ahora = Date.now()) => contarPorEstadoAlerta(alertas, ahora).abierta;

// Presentación de cada tipo de v_alertas (columnas tipo y color). La alerta roja es `limite`: así lo fija alertas_tipo_ck en la base.
// Rojo solo para lo crítico (neumático en desgaste límite); lo demás es amarillo y lleva ◎. Nunca ▲ («Poco desgaste»,
// «N bajos») ni ◆ («Mayor desgaste»): un símbolo, un significado (docs/14 §3).
export const SIMBOLO_REVISAR = '◎';
export const PRESENTACION_ALERTA = Object.freeze({
  limite: { etiqueta: ESTADOS.limite.texto, simbolo: ESTADOS.limite.simbolo, color: 'red', accion: 'Cambiar' },
  direccion_aviso: { etiqueta: 'Pasar atrás', simbolo: SIMBOLO_REVISAR, color: 'orange', accion: 'Revisar' },
  direccion_limite: { etiqueta: 'Pasar atrás ya', simbolo: SIMBOLO_REVISAR, color: 'orange', accion: 'Revisar' },
  irregular: { etiqueta: 'Desgaste irregular', simbolo: SIMBOLO_REVISAR, color: 'orange', accion: 'Revisar' },
  lateral: { etiqueta: 'Desgaste lateral', simbolo: SIMBOLO_REVISAR, color: 'orange', accion: 'Revisar' },
  // `swap` es el valor guardado en la base (alertas_tipo_ck): no se renombra. En pantalla es «Primera rotación» (docs/14 §3).
  swap: { etiqueta: 'Primera rotación', simbolo: SIMBOLO_REVISAR, color: 'orange', accion: 'Revisar' },
  km_por_mm: { etiqueta: 'Km por mm', simbolo: SIMBOLO_REVISAR, color: 'orange', accion: 'Revisar' },
});

// Un tipo fuera de la tabla (p. ej. `critico`, que la base ya no admite) se muestra en amarillo como «Revisar». El mensaje no va en
// la etiqueta: la columna Mensaje ya lo muestra al lado (detalleAlerta), y como etiqueta se repetía.
// La primera rotación nombra su umbral (`umbral_km`, de cada empresa): sin dato, «Primera rotación» a secas, sin inventar una cifra.
export function presentacionAlerta(a) {
  if (a && Object.hasOwn(PRESENTACION_ALERTA, a.tipo)) {
    const p = PRESENTACION_ALERTA[a.tipo];
    const km = Number(a.umbral_km);
    if (a.tipo === 'swap' && Number.isFinite(km) && km > 0) return { ...p, etiqueta: `Primera rotación a ${fmtNum(km)} km` };
    return p;
  }
  return { etiqueta: 'Revisar', simbolo: SIMBOLO_REVISAR, color: 'orange', accion: 'Revisar' };
}

// La columna Mensaje ya muestra el tipo en el chip: el prefijo que trae la base se quita para no repetirlo.
// El prefijo es la etiqueta del tipo, salvo en `lateral`: la base lo escribe «Revisar alineación:» (su nombre en la
// base, no la etiqueta «Desgaste lateral»), así que hay que quitar también ese.
// Sin prefijo, el texto queda igual; sin mensaje, da cadena vacía.
const PREFIJO_MENSAJE_BASE = Object.freeze({
  lateral: 'Revisar alineación', irregular: 'Revisar la cubierta', direccion_aviso: 'Pasar a tracción o eje loco', direccion_limite: 'Pasar a tracción o eje loco',
});
export function detalleAlerta(a) {
  // El mensaje de la base para la primera rotación («Primera rotación: 38.000 km desde el montaje») repite la etiqueta
  // del chip: el detalle se compone con los km del tramo, o queda vacío si no hay dato.
  if (a && a.tipo === 'swap') {
    const km = a.km_actual == null || a.km_actual === '' ? NaN : Number(a.km_actual);
    return Number.isFinite(km) ? `${fmtNum(km)} km desde el montaje` : '';
  }
  // La base escribe «cubierta» y hasta dos decimales; en pantalla, «neumático» y uno solo, sin redondear (docs/21).
  const mensaje = String((a && a.mensaje) ?? '');
  const prefijos = [`${presentacionAlerta(a).etiqueta}:`];
  if (a && PREFIJO_MENSAJE_BASE[a.tipo]) prefijos.push(`${PREFIJO_MENSAJE_BASE[a.tipo]}:`);
  const prefijo = prefijos.find(p => mensaje.startsWith(p));
  const detalle = prefijo ? mensaje.slice(prefijo.length).trim() : mensaje;
  // Un «2,5 mm» suelto se leía como el umbral configurado: es la huella medida.
  const texto = detalle.replace(/(\d+[.,]\d)\d+(?= mm)/g, '$1');
  return prefijo && /^\d+([.,]\d+)? mm$/.test(texto) ? `mide ${texto}` : texto;
}

// Recuadro de Inicio y del detalle: «× N para cambiar · ◎ N para revisar». Sin silenciadas (tienen plazo y no piden nada hasta vencer).
// «Cambiar» es el neumático en desgaste límite (tipo `limite` o color rojo de la base); el resto, «revisar».
export function conteoRecuadro(alertas, ahora = Date.now()) {
  const c = { cambiar: 0, revisar: 0 };
  for (const a of alertas || []) {
    if (!a || estadoAlerta(a, ahora) === 'silenciada') continue;
    // «rojo» es el color de la base (v_alertas.color); la tabla usa «red» para las clases del chip: dos vocabularios, no unificar.
    if (a.tipo === 'limite' || a.color === 'rojo') c.cambiar++; else c.revisar++;
  }
  return c;
}

// Partes del recuadro «× N para cambiar · ◎ N para revisar», cada una con su color y su símbolo: el texto dice lo mismo que el color
// (RN-20). «Amarillo» es la clase orange, la de PRESENTACION_ALERTA. Una cifra en cero no se muestra: «× 2 para cambiar» sin
// «0 para revisar», y el rojo queda para lo que hay que cambiar. Vacío si no hay nada que contar, así el recuadro no aparece.
export function partesRecuadro(alertas, ahora = Date.now()) {
  const { cambiar, revisar } = conteoRecuadro(alertas, ahora);
  const { simbolo, accion, color } = presentacionAlerta({ tipo: 'limite' });
  const partes = [];
  if (cambiar) partes.push({ color, simbolo, texto: `${cambiar} para ${accion.toLowerCase()}` });
  if (revisar) partes.push({ color: 'orange', simbolo: SIMBOLO_REVISAR, texto: `${revisar} para revisar` });
  return partes;
}

// Tiempo desde que la alerta quedó abierta, en español («hace 3 días»). `ahora` va como parámetro para probarlo sin el reloj.
// Sin fecha, «—», como el resto de los datos ausentes.
export function tiempoRelativo(iso, ahora = Date.now()) {
  const t = ts(iso);
  if (t === null) return '—';
  const min = Math.floor((ahora - t) / 60000);
  if (min < 1) return 'hace un momento';
  if (min < 60) return `hace ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `hace ${h} h`;
  const d = Math.floor(h / 24);
  return d === 1 ? 'hace 1 día' : `hace ${d} días`;
}

export function hastaSilencio(dias = DIAS_SILENCIO, ahora = Date.now()) {
  return new Date(ahora + dias * 86400000).toISOString();
}

export function validarNota(raw) {
  const nota = String(raw ?? '').trim();
  if (!nota) return { ok: false, error: 'Falta la nota de resolución' };
  if (nota.length > NOTA_MAX) return { ok: false, error: `La nota admite hasta ${NOTA_MAX} caracteres` };
  return { ok: true, nota };
}

export function traducirErrorAlerta(err) {
  const code = err && err.code;
  if (code === '42501') return 'Sin permiso para esta alerta';
  if (code === '55000') return 'La alerta ya estaba resuelta. Actualizar la lista.';
  if (code === '22023' || code === '23514' || code === '22004') return 'Datos inválidos. Revisar los valores.';
  return 'No se pudo completar la operación';
}

// «Para cambiar» es lo que está en desgaste límite; el resto, «para revisar» (igual que el recuadro de Inicio).
export const esParaCambiar = a => a.tipo === 'limite' || a.color === 'rojo';
// Valor del filtro por problema: '' todos, 'sev:cambiar' | 'sev:revisar' por urgencia, o un tipo.
export function filtrarPorProblema(alertas, valor = '') {
  if (!valor) return [...(alertas || [])];
  if (valor === 'sev:cambiar') return (alertas || []).filter(esParaCambiar);
  if (valor === 'sev:revisar') return (alertas || []).filter(a => !esParaCambiar(a));
  return (alertas || []).filter(a => a.tipo === valor);
}

const clavePosicion = a => (a.posicion === null || a.posicion === undefined ? 0 : Number(a.posicion));
const masVieja = (a, b) => String(a.abierta_at || '').localeCompare(String(b.abierta_at || ''));

// orden: 'vehiculo' junta las alertas de cada coche (primero los que más neumáticos tienen para cambiar); 'antiguas' por fecha.
export function ordenarParaAtender(alertas, orden = 'vehiculo') {
  const lista = [...(alertas || [])];
  if (orden === 'antiguas') return lista.sort(masVieja);
  const grupos = new Map();
  for (const a of lista) {
    const g = grupos.get(a.vehiculo_id) || grupos.set(a.vehiculo_id, { filas: [], cambiar: 0, nombre: String(a.vehiculo_nombre ?? '') }).get(a.vehiculo_id);
    g.filas.push(a);
    if (esParaCambiar(a)) g.cambiar++;
  }
  return [...grupos.values()]
    .sort((x, y) => y.cambiar - x.cambiar || y.filas.length - x.filas.length || x.nombre.localeCompare(y.nombre, 'es', { numeric: true }))
    .flatMap(g => g.filas.sort((a, b) => Number(esParaCambiar(b)) - Number(esParaCambiar(a)) || clavePosicion(a) - clavePosicion(b)));
}

