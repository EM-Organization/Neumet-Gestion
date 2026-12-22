// Componentes de UI compartidos por todas las vistas: chip de estado, estados vacío/carga/error y fila de tabla con estado.
// Reglas: el estado nunca se comunica solo con color (siempre hay texto + símbolo), y todo estado vacío o de error
// explica qué hacer. Los textos van en español claro.
import { html } from './html.js';
import { ESTADOS } from '../domain/estado-desgaste.js';

// Chip de estado: color + símbolo + texto. cls = green | orange | red | gray (clases .badge de styles.css).
export function chip(cls, texto, simbolo = '●') {
  return html`<span class="badge ${cls}"><span aria-hidden="true">${simbolo}</span> ${texto}</span>`;
}

const ESTADO_NEUMATICO = {
  nuevo: { cls: 'green', lbl: ESTADOS.bueno.texto, sim: ESTADOS.bueno.simbolo },
  poco_desgaste: { cls: 'blue', lbl: ESTADOS.poco.texto, sim: ESTADOS.poco.simbolo },
  mayor_desgaste: { cls: 'orange', lbl: ESTADOS.mayor.texto, sim: ESTADOS.mayor.simbolo },
  desgaste_limite: { cls: 'red', lbl: ESTADOS.limite.texto, sim: ESTADOS.limite.simbolo },
  desconocido: { cls: 'gray', lbl: ESTADOS.sinDatos.texto, sim: '–' },
};
export const SIMBOLO_ESTADO_NEUMATICO = Object.fromEntries(Object.entries(ESTADO_NEUMATICO).map(([k, v]) => [k, v.sim]));
// Estado de un neumático o vehículo: nuevo / poco_desgaste / mayor_desgaste / desgaste_limite / desconocido
// (cualquier otro valor se muestra como desconocido). El símbolo y el texto acompañan al color (docs/14 §5).
export function chipEstado(estado) {
  const e = ESTADO_NEUMATICO[estado] || ESTADO_NEUMATICO.desconocido;
  return chip(e.cls, e.lbl, e.sim);
}

const boton = a => html`<button type="button" class="btn ${a.primaria ? 'primary' : ''}" data-action="${a.action}" data-args="${JSON.stringify(a.args || [])}">${a.label}</button>`;

// Estado vacío: qué pasa + qué hacer. accion = { label, action, args?, primaria? } (opcional).
export function estadoVacio(titulo, ayuda, accion) {
  return html`<div class="empty-state"><div class="empty-title">${titulo}</div>${ayuda ? html`<div class="empty-sub">${ayuda}</div>` : ''}${accion ? html`<div class="empty-action">${boton(accion)}</div>` : ''}</div>`;
}

export function estadoCarga(texto = 'Cargando…') {
  return html`<div class="loading-state" role="status"><div class="spinner" aria-hidden="true"></div>${texto}</div>`;
}

// Estado de error con acción de reintentar: reintentar = nombre de la acción (data-action) que vuelve a cargar la vista.
export function estadoError(mensaje, reintentar) {
  return html`<div class="empty-state error-state" role="alert"><div class="empty-title">No se pudieron cargar los datos</div><div class="empty-sub">${mensaje || (globalThis.navigator?.onLine === false ? 'Revisar la conexión y reintentar.' : 'Reintentar. Si el problema sigue, avisar a Neumet.')}</div>${reintentar ? html`<div class="empty-action">${boton({ label: 'Reintentar', action: reintentar, primaria: true })}</div>` : ''}</div>`;
}

// Mini vehículo (SVG liviano): ruedas coloreadas por desgaste y las señaladas con trazo oscuro. El nombre de la
// posición va siempre en texto junto al dibujo; el aria-label describe el dibujo. `modelo` = modeloMini().
export function miniVehiculo(modelo) {
  const { chasis: c } = modelo;
  const n = v => Math.round(v * 10) / 10;
  const ruedas = [...modelo.ruedas].sort((a, b) => Number(a.destacada) - Number(b.destacada));
  return html`<svg class="mini-veh" viewBox="${`${n(modelo.x0)} 0 ${n(modelo.ancho)} ${n(modelo.alto)}`}" role="img" aria-label="${modelo.aria}" focusable="false">
    <rect class="mv-chasis" x="${n(c.x)}" y="${n(c.y)}" width="${n(c.ancho)}" height="${n(c.alto)}" rx="10"/>
    ${ruedas.map(r => html`<rect class="mv-rueda${r.destacada ? ' mv-dest' : ''}${r.ausente ? ' mv-aus' : r.fill ? '' : ' mv-sd'}" x="${n(r.x)}" y="${n(r.y)}" width="${n(r.ancho)}" height="${n(r.alto)}" rx="6"${r.fill ? html` fill="${r.fill}"` : ''}/>`)}
  </svg>`;
}

// Fila de tabla que ocupa todas las columnas (vacío, carga o error dentro de un <tbody>).
export function filaEstado(columnas, contenido) {
  return html`<tr><td colspan="${columnas}">${contenido}</td></tr>`;
}
