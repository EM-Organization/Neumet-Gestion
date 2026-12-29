// Dibujo de los bloques de un informe del asistente (docs/24 §5): plantillas del panel, nunca HTML del modelo.
// `interactivo` agrega lo que solo tiene sentido en pantalla (enlaces y descargas); sin él sale el archivo y la impresión.
import { html, joinHtml } from '../core/html.js';
import { ANCHO, COLORES, FORMAS, trazoBarra, disposicionBarras, disposicionLineas, disposicionDispersion } from '../domain/asistente-grafico.js';
import { ESTADO_SEMAFORO, datosDeGrafico, textoFuente, fmtValor } from '../domain/asistente.js';

// = --n-oscuro, --n-oliva y --n-gris: el informe descargado no puede leer las variables del panel.
const TINTA = '#383424', TENUE = '#615A3F', GRILLA = '#EBEBEB';
const recortar = (t, n) => (t.length > n ? `${t.slice(0, n - 1)}…` : t);

function marca(forma, x, y, color, r = 4) {
  const comun = html`fill="${color}" stroke="#ffffff" stroke-width="2"`;
  if (forma === 'cuadrado') return html`<rect x="${x - r}" y="${y - r}" width="${r * 2}" height="${r * 2}" ${comun}/>`;
  if (forma === 'triangulo') return html`<path d="M${x} ${y - r - 1}L${x + r + 1} ${y + r}H${x - r - 1}Z" ${comun}/>`;
  if (forma === 'rombo') return html`<path d="M${x} ${y - r - 1}L${x + r + 1} ${y}L${x} ${y + r + 1}L${x - r - 1} ${y}Z" ${comun}/>`;
  return html`<circle cx="${x}" cy="${y}" r="${r}" ${comun}/>`;
}

function barras(b) {
  const d = disposicionBarras(b);
  const filas = d.filas.map(f => {
    const detalle = f.barras.map(x => `${b.series[x.serie].nombre}: ${fmtValor(x.valor)}`).join('; ') || 'Sin dato';
    return html`<g><title>${f.etiqueta}. ${detalle}</title><rect x="0" y="${f.y}" width="${ANCHO}" height="${d.altoFila}" fill="transparent"/>
<text x="${d.margenEtiqueta - 8}" y="${f.centro + 4}" text-anchor="end" font-size="13" fill="${TINTA}">${recortar(f.etiqueta, 26)}</text>
${f.barras.map(x => html`<path d="${trazoBarra(x.x0, x.x1, x.y, d.grueso)}" fill="${COLORES[x.serie]}"/>${d.rotular
    ? html`<text x="${x.valor < 0 ? x.x1 - 6 : x.x1 + 6}" y="${x.y + d.grueso - 2}" text-anchor="${x.valor < 0 ? 'end' : 'start'}" font-size="13" fill="${TENUE}">${fmtValor(x.valor)}</text>`
    : ''}`)}</g>`;
  });
  return html`<svg viewBox="0 0 ${ANCHO} ${d.alto}" width="100%" role="img" aria-label="${b.titulo}">${filas}<line x1="${d.base}" y1="0" x2="${d.base}" y2="${d.alto}" stroke="${TENUE}" stroke-width="1"/></svg>`;
}

const grillaY = d => d.marcasY.map(m => html`<line x1="${d.izquierda}" y1="${m.y}" x2="${ANCHO - d.derecha}" y2="${m.y}" stroke="${GRILLA}" stroke-width="1"/><text x="${d.izquierda - 8}" y="${m.y + 4}" text-anchor="end" font-size="13" fill="${TENUE}">${fmtValor(m.valor)}</text>`);
const tituloX = (b, d) => html`<text x="${(ANCHO + d.izquierda) / 2}" y="${d.alto - 6}" text-anchor="middle" font-size="13" fill="${TENUE}">${b.ejeX}</text>`;

function lineas(b) {
  const d = disposicionLineas(b);
  // Una franja por columna: el detalle aparece sin tener que acertar al punto.
  const franjas = d.columnas.map((c, i) => html`<rect x="${c.x - d.paso / 2}" y="${d.arriba}" width="${d.paso}" height="${d.alto - d.arriba - d.abajo}" fill="transparent"><title>${c.etiqueta}. ${b.series.map(s => `${s.nombre}: ${s.valores[i] === null ? 'Sin dato' : fmtValor(s.valores[i])}`).join('; ')}</title></rect>`);
  return html`<svg viewBox="0 0 ${ANCHO} ${d.alto}" width="100%" role="img" aria-label="${b.titulo}">${grillaY(d)}
${d.columnas.filter(c => c.rotulo).map(c => html`<text x="${c.x}" y="${d.alto - d.abajo + 18}" text-anchor="middle" font-size="13" fill="${TENUE}">${recortar(c.etiqueta, 14)}</text>`)}
${d.series.map(s => html`<path d="${s.trazo}" fill="none" stroke="${COLORES[s.serie]}" stroke-width="2" stroke-linejoin="round"/>${s.puntos.map(p => marca(FORMAS[s.serie], p.x, p.y, COLORES[s.serie]))}`)}
${franjas}${tituloX(b, d)}</svg>`;
}

function dispersion(b) {
  const d = disposicionDispersion(b);
  return html`<svg viewBox="0 0 ${ANCHO} ${d.alto}" width="100%" role="img" aria-label="${b.titulo}">${grillaY(d)}
${d.marcasX.map(m => html`<text x="${m.x}" y="${d.alto - d.abajo + 18}" text-anchor="middle" font-size="13" fill="${TENUE}">${fmtValor(m.valor)}</text>`)}
${d.series.map(s => s.puntos.map(p => html`<g><title>${b.etiquetas[p.indice]}. ${b.series[s.serie].nombre}: ${fmtValor(p.valor)}</title><circle cx="${p.x}" cy="${p.y}" r="10" fill="transparent"/>${marca(FORMAS[s.serie], p.x, p.y, COLORES[s.serie])}</g>`))}
${tituloX(b, d)}</svg>`;
}

const DIBUJO = { barras, lineas, dispersion };

function leyenda(b) {
  // Con una sola serie alcanza el título.
  if (b.series.length < 2) return b.clase === 'barras' ? '' : html`<p class="asis-eje">${b.series[0].nombre}</p>`;
  return html`<ul class="asis-leyenda">${b.series.map((s, i) => html`<li><svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">${b.clase === 'barras'
    ? html`<rect width="12" height="12" rx="2" fill="${COLORES[i]}"/>`
    : marca(FORMAS[i], 6, 6, COLORES[i])}</svg> ${s.nombre}</li>`)}</ul>`;
}

// Columna de la fila que lleva cada enlace: la que nombra al vehículo o la que muestra el número de quema.
function columnaVehiculo(columnas) {
  const i = ['Vehículo', 'Patente', 'N.º interno'].map(c => columnas.indexOf(c)).find(x => x >= 0);
  return i ?? -1;
}

function tabla({ columnas, filas, vehiculos = [], cubiertas = [] }, interactivo) {
  const col = columnaVehiculo(columnas);
  const celda = (valor, fila, i) => {
    if (!interactivo) return valor;
    if (i === col && vehiculos[fila]) return html`<button type="button" class="asis-enlace" data-asis-vehiculo="${vehiculos[fila]}" title="Ver vehículo">${valor}</button>`;
    if (cubiertas[fila] && valor === cubiertas[fila]) return html`<button type="button" class="asis-enlace" data-asis-quema="${valor}" title="Ver neumático en Stock">${valor}</button>`;
    return valor;
  };
  return html`<div class="asis-tabla"><table class="ciclo-tabla"><thead><tr>${columnas.map(c => html`<th scope="col">${c}</th>`)}</tr></thead><tbody>${filas.map((f, n) => html`<tr>${f.map((v, i) => html`<td>${celda(v, n, i)}</td>`)}</tr>`)}</tbody></table></div>`;
}

const pie = fuente => (fuente ? html`<p class="asis-fuente">${textoFuente(fuente)}</p>` : '');
const encabezado = t => (t ? html`<h4 class="asis-bloque-titulo">${t}</h4>` : '');

// `csv(datos)` registra una tabla descargable y devuelve su botón.
const BLOQUE = {
  titulo: b => html`<h3 class="asis-titulo">${b.texto}</h3>`,
  parrafo: b => html`<p>${b.texto}</p>`,
  tabla: (b, o) => html`<section class="asis-bloque">${encabezado(b.titulo)}${tabla(b, o.interactivo)}${pie(b.fuente)}${o.interactivo ? o.csv(b) : ''}</section>`,
  cifra: b => html`<section class="asis-bloque asis-cifra"><span class="asis-cifra-etiqueta">${b.etiqueta}</span><strong class="asis-cifra-valor">${b.valor}</strong>${pie(b.fuente)}</section>`,
  grafico: (b, o) => {
    const datos = datosDeGrafico(b);
    // En el archivo los datos quedan a la vista: al imprimir no se puede desplegar nada.
    return html`<section class="asis-bloque">${encabezado(b.titulo)}${leyenda(b)}<div class="asis-grafico">${DIBUJO[b.clase](b)}</div><details class="asis-datos"${o.interactivo ? '' : html` open`}><summary>Ver datos</summary>${tabla(datos, false)}</details>${pie(b.fuente)}${o.interactivo ? o.csv(datos) : ''}</section>`;
  },
  semaforo: b => html`<section class="asis-bloque">${encabezado(b.titulo)}<ul class="asis-semaforo">${b.elementos.map(e => {
    const s = ESTADO_SEMAFORO[e.estado];
    return html`<li class="asis-sem-${e.estado}"><span class="asis-sem-estado"><span aria-hidden="true">${s.simbolo}</span> ${s.texto}</span> <span>${e.etiqueta}</span>${e.valor ? html` <strong>${e.valor}</strong>` : ''}</li>`;
  })}</ul></section>`,
  acciones: (b, o) => html`<section class="asis-bloque">${encabezado(b.titulo)}<ol class="asis-acciones">${b.elementos.map(e => html`<li><span>${e.texto}</span>${o.interactivo && e.vehiculoId ? html` <button type="button" class="btn ghost" data-asis-vehiculo="${e.vehiculoId}">Ver vehículo</button>` : ''}</li>`)}</ol></section>`,
};

export function pintarBloques(respuesta, { interactivo = false, csv = () => '' } = {}) {
  const cuerpo = respuesta.bloques.map(b => BLOQUE[b.tipo](b, { interactivo, csv }));
  // Si ningún bloque dice de dónde sale, se listan las consultas al final.
  const sueltas = respuesta.bloques.some(b => b.fuente) ? [] : respuesta.fuentes;
  return joinHtml([...cuerpo, ...sueltas.map(pie)]);
}
