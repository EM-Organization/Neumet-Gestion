// Reportes › «Neumáticos montados»: km recorridos y proyección hasta el umbral de retiro, con CSV e imprimible.
// Los datos salen de seguimiento_montados (la RLS limita el alcance); el cálculo, de domain/seguimiento.js.
import { db } from '../core/supabase.js';
import { html, setHtml, joinHtml } from '../core/html.js';
import { showToast, userError } from '../core/ui.js';
import { isClienteMode, currentClienteId } from '../core/auth.js';
import { ACTIONS } from '../core/actions.js';
import { contextoListo, hayFiltroSeccional, sucursalSeleccionada } from '../core/seccional.js';
import { safeFilename } from '../domain/reportes.js';
import { fmtNum, fmtMm, plural } from '../domain/formato.js';
import { etiquetaCoche } from '../domain/coche.js';
import { ESTADOS } from '../domain/estado-desgaste.js';
import {
  analizar, filtrarSeguimiento, marcasDe, resumenSeguimiento, seguimientoCsv, tipoTexto,
} from '../domain/seguimiento.js';
import { kmDudoso } from '../domain/quema.js';
import { printDoc } from './report.js';

const $ = id => document.getElementById(id);
const EN_PANTALLA = 100;
let filas = null; // null = todavía no pedido
let pedido = 0;

const km = v => (v === null ? '—' : `${fmtNum(v)} km`);
const revisar = v => (kmDudoso(v) ? html`<span class="seg-sub">Km a verificar</span>` : '');
const acumulados = f => (f.kmAcumulados === null ? '—' : html`<div>${f.kmAcumuladosMinimo ? 'al menos ' : ''}${km(f.kmAcumulados)}${revisar(f.kmAcumulados)}</div>`);
const proyeccion = f => (f.kmProyectados === null
  ? html`<span class="seg-falta">${ESTADOS.sinDatos.texto} suficientes. Falta: ${f.falta.join(', ')}.</span>`
  : html`Restan ${km(f.kmRestantes)}<span class="seg-sub">Vida total ${km(f.kmProyectados)}</span>`);

const elegidas = () => filtrarSeguimiento(filas || [], { texto: $('seg-texto').value, marca: $('seg-marca').value, tipo: $('seg-tipo').value });

function tabla(lista) {
  return html`<table class="ciclo-tabla seg-tabla"><thead><tr><th scope="col">Vehículo y posición</th><th scope="col">Neumático</th><th scope="col">Tipo</th>
    <th scope="col" class="num">Huella inicial / actual</th><th scope="col" class="num">Km vida actual</th><th scope="col" class="num">Km acumulados</th><th scope="col">Proyección</th></tr></thead>
    <tbody>${joinHtml(lista.map(f => html`<tr>
      <td data-label="Vehículo y posición"><div>${etiquetaCoche(f.vehiculo)}${f.patente ? html` <span class="dash-fleet-pat">${f.patente}</span>` : ''}<span class="seg-sub">${f.posicionTexto}</span></div></td>
      <td data-label="Neumático"><div>${[f.marca, f.modelo, f.medida].filter(Boolean).join(' ') || '—'}<span class="seg-sub">${f.numero_quema ? `Quema ${f.numero_quema}` : 'Sin número de quema'}</span></div></td>
      <td data-label="Tipo">${tipoTexto(f)}</td>
      <td class="num" data-label="Huella inicial / actual">${fmtMm(f.inicial)} / ${fmtMm(f.actual)}</td>
      <td class="num" data-label="Km vida actual">${km(f.kmVida)}</td>
      <td class="num" data-label="Km acumulados">${acumulados(f)}</td>
      <td data-label="Proyección"><div>${proyeccion(f)}</div></td></tr>`))}</tbody></table>`;
}

function textoResumen(r) {
  const faltan = r.faltan.map(([m, n]) => `${m} en ${fmtNum(n)}`).join(', ');
  return `${plural(r.total, 'neumático montado', 'neumáticos montados')}, ${fmtNum(r.conProyeccion)} con proyección${faltan ? `. Falta: ${faltan}.` : ''}`;
}

function pintar() {
  if (filas === null) return;
  const lista = elegidas();
  $('seg-resumen').textContent = textoResumen(resumenSeguimiento(lista));
  setHtml($('seg-lista'), lista.length
    ? html`<div class="rep-cpk-scroll">${tabla(lista.slice(0, EN_PANTALLA))}</div>${lista.length > EN_PANTALLA
      ? html`<p class="rep-cpk-nota">Se muestran ${EN_PANTALLA} de ${fmtNum(lista.length)}. El CSV y el reporte imprimible incluyen todos.</p>` : ''}`
    : html`<p class="rep-cpk-nota">Ningún neumático montado coincide con el filtro.</p>`);
}

// Pide los datos una vez; los filtros trabajan sobre lo ya cargado.
async function cargar() {
  if (filas !== null) return true;
  const mio = ++pedido;
  await contextoListo();
  const cid = isClienteMode() ? currentClienteId : $('rep-cliente').value;
  if (!cid) { showToast('Elegir un cliente', true); return false; }
  $('seg-resumen').textContent = 'Cargando…';
  const { data, error } = await db.rpc('seguimiento_montados', {
    p_cliente_id: Number(cid), p_sucursal_id: hayFiltroSeccional() ? Number(sucursalSeleccionada()) : null, p_vehiculo_id: null,
  });
  if (mio !== pedido) return false;
  if (error) { $('seg-resumen').textContent = ''; showToast(userError(error), true); return false; }
  filas = (data || []).map(analizar);
  const marca = $('seg-marca').value;
  setHtml($('seg-marca'), joinHtml([html`<option value="">Todas las marcas</option>`, ...marcasDe(filas).map(m => html`<option value="${m}">${m}</option>`)]));
  $('seg-marca').value = marca;
  return true;
}

async function ver() { if (await cargar()) pintar(); }

async function exportar() {
  if (!await cargar()) return;
  pintar();
  const lista = elegidas();
  const blob = new Blob([seguimientoCsv(lista)], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = safeFilename(['neumet-montados', new Date().toISOString().slice(0, 10)], 'csv');
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  showToast(`CSV exportado (${lista.length} filas)`);
}

async function imprimir() {
  if (!await cargar()) return;
  pintar();
  const lista = elegidas();
  printDoc(html`<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><title>Neumáticos montados</title>
<style>body{font-family:'IBM Plex Sans',-apple-system,BlinkMacSystemFont,sans-serif;color:#383424;font-size:13px;margin:24px}h1{font-size:20px}table{border-collapse:collapse;width:100%}th,td{border:1px solid #ccc;padding:4px;text-align:left;vertical-align:top}.seg-sub{display:block;color:#666}.num{text-align:right}</style></head><body>
<h1>Neumáticos montados: km y proyección</h1><p>${textoResumen(resumenSeguimiento(lista))}</p>${tabla(lista)}</body></html>`);
}

// Al volver a Reportes o cambiar de sucursal, lo cargado deja de valer.
export function reiniciar() {
  filas = null; pedido++;
  if (!$('seg-lista')) return;
  $('seg-resumen').textContent = '';
  setHtml($('seg-lista'), html``);
}

export function init() {
  ACTIONS.segVer = ver;
  ACTIONS.segCsv = exportar;
  ACTIONS.segImprimir = imprimir;
  $('seg-texto').addEventListener('input', pintar);
  $('seg-marca').addEventListener('change', pintar);
  $('seg-tipo').addEventListener('change', pintar);
}
