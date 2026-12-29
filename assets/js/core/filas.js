// Piezas de las filas y tarjetas que abren algo, compartidas por Inicio, Flota, Trabajos y el buscador.
import { html, joinHtml } from './html.js';

// Varios datos en un renglón, separados por espacio y no por puntos. El « · » queda solo para el lector de pantalla, que sin él
// leería los datos pegados.
export const datos = partes => html`<span class="datos">${joinHtml(partes.filter(Boolean).map((p, i) => html`<span>${i ? html`<span class="sr-only"> · </span>` : ''}${p}</span>`))}</span>`;

// Toda la fila hace lo mismo que su botón principal. El oyente va en el contenedor, que no se repinta; los demás controles de la
// fila hacen lo suyo y el botón sigue siendo el camino con teclado. Seleccionar texto con el ratón no abre nada.
export function abrirConLaFila(contenedor, fila, boton) {
  contenedor.addEventListener('click', e => {
    if (e.target.closest('button, a, input, summary') || String(globalThis.getSelection?.() ?? '')) return;
    e.target.closest(fila)?.querySelector(boton)?.click();
  });
}
