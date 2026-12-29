// Flota con prioridades: vehículos ordenados por severidad (semáforo ok/bajo/crítico) y KPIs de flota.
// Datos: vistas SQL v_estado_neumaticos y v_resumen_flota_cliente (security_invoker: RLS decide qué ve cada rol).
import { db } from '../core/supabase.js';
import { html, setHtml, joinHtml, safeCls } from '../core/html.js';
import { showToast, userError, relDate } from '../core/ui.js';
import { chipEstado, estadoVacio, estadoCarga, estadoError } from '../core/componentes.js';
import { abrirConLaFila } from '../core/filas.js';
import { fmtNum, fmtMm } from '../domain/formato.js';
import { ESTADOS } from '../domain/estado-desgaste.js';
import { isClienteMode } from '../core/auth.js';
import { registerView, actualizarPantalla } from '../core/nav.js';
import { registerActions } from '../core/actions.js';
import { fetchAll, PAGE_SIZE } from '../domain/reportes.js';
import { contextoListo, hayFiltroSeccional, filtrarFilas } from '../core/seccional.js';
import { resumenDesdeFilas } from '../domain/seccional.js';
import { nombrePosicion } from '../domain/posicion.js';
import {
  agruparVehiculos, filtrarVehiculos, kpisFlota, ESTADO_LABEL,
} from '../domain/flota.js';
import { etiquetaCoche } from '../domain/coche.js';

const $ = id => document.getElementById(id);
const MAX_FILAS = 20000;
let estadoRows = [];
let resumen = [];
let vehiculos = [];
let clienteSel = ''; // aparte del select: sus opciones llegan con los datos, después de restaurar los filtros

function kpiCard(valor, etiqueta, cls = '') {
  return html`<div class="dash-kpi-card ${cls}"><div><div class="dash-kpi-val">${fmtNum(valor)}</div><div class="dash-kpi-label">${etiqueta}</div></div></div>`;
}

function renderKpis(filtros) {
  const k = kpisFlota(estadoRows, resumen, filtros.clienteId);
  setHtml($('flota-kpis'), joinHtml([
    kpiCard(k.vehiculos, 'Vehículos activos'),
    kpiCard(k.limite, ESTADOS.limite.texto, k.limite > 0 ? 'alert' : ''),
    kpiCard(k.mayor_desgaste, ESTADOS.mayor.texto),
    kpiCard(k.sin_medir, 'Neumáticos sin medir'),
    kpiCard(k.alertas, 'Alertas activas', k.alertas > 0 ? 'alert' : ''),
  ]));
}

function card(v, mostrarCliente) {
  const arg = JSON.stringify([v.vehiculo_id]);
  const clienteNombre = mostrarCliente ? (resumen.find(r => String(r.cliente_id) === String(v.cliente_id)) || {}).nombre : '';
  return html`<div class="dash-fleet-card flota-card ${'sev-' + safeCls(v.semaforo)}" data-vehiculo="${v.vehiculo_id}" data-semaforo="${v.semaforo}">
    <div class="dash-fleet-name"><button type="button" class="alert-veh flota-link" data-action="verVehiculo" data-args="${arg}">${etiquetaCoche(v.nombre)}</button>${v.patente ? html`<span class="dash-fleet-pat">${v.patente}</span>` : ''}</div>
    <div>${chipEstado(v.semaforo)}</div>
    ${clienteNombre ? html`<div class="flota-cliente">${clienteNombre}</div>` : ''}
    <div class="dash-fleet-stats">
      ${v.n_desgaste_limite ? html`<span class="flota-n red">${v.n_desgaste_limite} límite</span>` : ''}
      ${v.n_mayor_desgaste ? html`<span class="flota-n">${v.n_mayor_desgaste} mayor</span>` : ''}
      ${v.n_poco_desgaste ? html`<span class="flota-n">${v.n_poco_desgaste} poco</span>` : ''}
      ${v.n_nuevo ? html`<span class="flota-n">${v.n_nuevo} ${ESTADOS.bueno.texto.toLowerCase()}</span>` : ''}
      ${v.n_desconocido ? html`<span class="flota-n">${v.n_desconocido} ${ESTADOS.sinDatos.texto.toLowerCase()}</span>` : ''}
    </div>
    <div class="flota-meta">
      ${v.min_mm === null ? '' : html`<div>Más gastado: ${nombrePosicion(v.peor_posicion).toLowerCase()}, ${fmtMm(v.min_mm)}</div>`}
      ${v.n_sin_medir ? html`<div>${v.n_sin_medir} sin medir</div>` : ''}${v.n_irregular ? html`<div>${v.n_irregular} con desgaste irregular</div>` : ''}
      <div>Última medición: ${v.ultima_medicion_at ? relDate(v.ultima_medicion_at) : 'nunca'}</div>
    </div>
  </div>`;
}

function filtros() {
  return {
    clienteId: isClienteMode() ? '' : clienteSel,
    estado: $('flota-estado').value,
    q: $('flota-q').value,
  };
}

export function render() {
  const f = filtros();
  renderKpis(f);
  const lista = filtrarVehiculos(vehiculos, f);
  const mostrarCliente = !isClienteMode() && !f.clienteId;
  if (!lista.length) {
    setHtml($('flota-grid'), vehiculos.length
      ? estadoVacio('Ningún vehículo coincide con los filtros')
      : estadoVacio('Sin vehículos con neumáticos', '', { label: 'Ver vehículos', action: 'irA', args: ['vehiculos'], primaria: true }));
    return;
  }
  setHtml($('flota-grid'), joinHtml(lista.map(v => card(v, mostrarCliente))));
}

function fillClientes() {
  const sel = $('flota-cliente');
  if (!sel || isClienteMode()) return;
  setHtml(sel, joinHtml([html`<option value="">Todos los clientes</option>`,
    ...resumen.map(r => html`<option value="${r.cliente_id}">${r.nombre}</option>`)]));
  sel.value = clienteSel;
}

export async function load() {
  $('flota-msg').textContent = '';
  setHtml($('flota-grid'), estadoCarga('Cargando la flota…'));
  await contextoListo();
  const filtrando = hayFiltroSeccional();
  const [est, res, al] = await Promise.all([
    fetchAll((from, to) => db.from('v_estado_neumaticos').select('*').order('vehiculo_id').order('posicion').range(from, to),
      { pageSize: PAGE_SIZE, max: MAX_FILAS }),
    db.from('v_resumen_flota_cliente').select('*').order('nombre'),
    // Con una sucursal elegida el resumen del servidor (por cliente) no sirve: se recalcula con las alertas filtradas.
    filtrando ? fetchAll((from, to) => db.from('v_alertas').select('*').order('vehiculo_id').order('posicion').order('tipo').range(from, to),
      { pageSize: PAGE_SIZE, max: MAX_FILAS }) : Promise.resolve({ rows: [], error: null }),
  ]);
  if (est.error || res.error || al.error) { console.error(est.error || res.error || al.error); setHtml($('flota-grid'), estadoError('', 'loadFlota')); return; }
  estadoRows = filtrando ? filtrarFilas(est.rows) : est.rows;
  resumen = res.data || [];
  if (filtrando) {
    const alF = filtrarFilas(al.rows);
    const base = resumen[0] || {};
    resumen = [resumenDesdeFilas(estadoRows, alF, { clienteId: base.cliente_id ?? null, nombre: base.nombre || '' })];
  }
  vehiculos = agruparVehiculos(estadoRows);
  fillClientes();
  $('flota-msg').textContent = est.truncated ? `Se muestran las primeras ${MAX_FILAS} posiciones: la lista está incompleta.` : '';
  render();
}

registerActions({ loadFlota: () => load() });

export function init() {
  const url = new URLSearchParams(location.search);
  if (url.get('vista') === 'flota') pantalla.restaurar({ cliente: url.get('cliente'), estado: url.get('estado') });
  $('flota-cliente').addEventListener('change', e => { clienteSel = e.target.value; render(); actualizarPantalla(); });
  $('flota-estado').addEventListener('change', () => { render(); actualizarPantalla(); });
  $('flota-q').addEventListener('input', render);
  $('flota-q').addEventListener('change', actualizarPantalla);
  abrirConLaFila($('flota-grid'), '.flota-card', '.flota-link');
}

// Filtros que sobreviven a la recarga y a «atrás» (core/nav.js). La matrícula buscada no va en la dirección.
const pantalla = {
  estado: () => ({ cliente: clienteSel, estado: $('flota-estado').value, q: $('flota-q').value }),
  restaurar: e => {
    clienteSel = e.cliente || '';
    $('flota-estado').value = Object.hasOwn(ESTADO_LABEL, e.estado) ? e.estado : '';
    $('flota-q').value = e.q || '';
  },
  query: e => `?${new URLSearchParams({ vista: 'flota', ...(e?.cliente && { cliente: e.cliente }), ...(e?.estado && { estado: e.estado }) })}`,
};
registerView('flota', 'Estado de la flota', load, { pantalla });
