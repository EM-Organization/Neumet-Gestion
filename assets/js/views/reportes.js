// Reportes: exportación CSV de mediciones y reporte imprimible (flota o vehículo), por cliente/vehículo y rango de fechas.
import { db } from '../core/supabase.js';
import { html, setHtml, joinHtml } from '../core/html.js';
import { showToast, userError } from '../core/ui.js';
import { isClienteMode, currentClienteId } from '../core/auth.js';
import { puedeVerCostos } from './costos.js';
import { filasCpk, cpkCsv, fmtMonto, MUESTRA_MINIMA, GRUPOS, NOTA_CPK_BASE, NOTA_SUCURSAL_SELECTOR, ELEGIR_CLIENTE } from '../domain/costos.js';
import { fmtNum } from '../domain/formato.js';
import { registerView } from '../core/nav.js';
import { ACTIONS } from '../core/actions.js';
import { PAGE_SIZE, MAX_ROWS, medicionesCsv, resumenFlota, filasDeEstado, rangoFechas, safeFilename, fetchAll } from '../domain/reportes.js';
import { printDoc } from './report.js';
import { contextoListo, hayFiltroSeccional, sucursalSeleccionada, filtrarConsulta, filtrarFilas } from '../core/seccional.js';
import { fmtMm } from '../domain/formato.js';
import { etiquetaCoche } from '../domain/coche.js';
import { ESTADOS } from '../domain/estado-desgaste.js';
import * as asistente from './asistente-reportes.js';
import * as seguimiento from './seguimiento.js';
import * as memoria from './asistente-memoria.js';
import * as precio from './precio-referencia.js';

const $ = id => document.getElementById(id);
const COLOR = {
  nuevo: '#1a7f37', pocoDesgaste: '#1a7f37', mayorDesgaste: '#b25000', limite: '#c0392b', desconocido: '#8e8e93', null: '#8e8e93'
};
const MAYUS = id => ESTADOS[id].texto.toUpperCase();
const LABEL = {
  nuevo: MAYUS('bueno'), pocoDesgaste: MAYUS('poco'), mayorDesgaste: MAYUS('mayor'), limite: MAYUS('limite'), desconocido: MAYUS('sinDatos'), null: ESTADOS.sinDatos.texto
};
let busy = false;
let cpkRows = [];            // última respuesta de cpk_por_grupo (para el CSV)
let cpkGrupo = 'marca';
let nombresClientes = new Map();

function setProgress(msg, warn = false) {
  const el = $('rep-progress');
  el.textContent = msg;
  el.classList.toggle('warn', warn);
}

function fillSelect(sel, first, items) {
  setHtml(sel, joinHtml([html`<option value="">${first}</option>`, ...items.map(i => html`<option value="${i.id}">${i.label}</option>`)]));
}

async function loadVehiculos() {
  const cid = isClienteMode() ? currentClienteId : $('rep-cliente').value;
  await contextoListo();
  let q = filtrarConsulta(db.from('vehiculos').select('id,nombre,patente,cliente_id').order('nombre'));
  if (cid) q = q.eq('cliente_id', cid);
  const { data, error } = await q;
  if (error) { showToast(userError(error), true); return; }
  opcionesVehiculo = (data || []).map(v => ({ id: v.id, label: v.patente ? `${etiquetaCoche(v.nombre)} (${v.patente})` : etiquetaCoche(v.nombre) }));
  $('rep-vehiculo-buscar').value = '';
  fillSelect($('rep-vehiculo'), 'Todos los vehículos', opcionesVehiculo);
}

let opcionesVehiculo = [];
const claveBuscar = t => String(t).toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
// Con una sola coincidencia queda elegida: escribir el coche y exportar.
function filtrarVehiculosReporte() {
  const q = claveBuscar($('rep-vehiculo-buscar').value);
  const hallados = q ? opcionesVehiculo.filter(o => claveBuscar(o.label).includes(q)) : opcionesVehiculo;
  fillSelect($('rep-vehiculo'), hallados.length ? 'Todos los vehículos' : 'Sin coincidencias', hallados);
  if (q && hallados.length === 1) $('rep-vehiculo').value = String(hallados[0].id);
  ACTIONS.repVehiculoChange($('rep-vehiculo').value);
}

export async function load() {
  setProgress('');
  seguimiento.reiniciar();
  if (!isClienteMode()) {
    const { data, error } = await db.from('clientes').select('id,nombre').order('nombre');
    if (error) { showToast(userError(error), true); return; }
    nombresClientes = new Map((data || []).map(c => [String(c.id), c.nombre]));
    // El cliente elegido se conserva al volver (p. ej. desde un enlace del informe), y con él la conversación.
    const elegido = $('rep-cliente').value;
    fillSelect($('rep-cliente'), 'Todos los clientes', (data || []).map(c => ({ id: c.id, label: c.nombre })));
    if (elegido && nombresClientes.has(elegido)) $('rep-cliente').value = elegido;
    if ($('rep-cliente').value === elegido) asistente.refrescar();
    else asistente.reiniciar();
  } else {
    asistente.refrescar();
  }
  await loadVehiculos();
  $('rep-ver-vehiculo').hidden = true;
  await Promise.all([cargarCpk(), precio.cargar()]);
}

// ---- Costo por km (cpk_por_grupo): solo administrador y perfil global; el perfil de sucursal no ve costos ----------
const CPK_GRUPO_LABEL = Object.fromEntries(GRUPOS.map(g => [g.id, g.label]));

async function cargarCpk() {
  const card = $('rep-cpk-card');
  const ver = puedeVerCostos();
  card.hidden = !ver;
  if (!ver) return;
  const grupo = $('rep-cpk-grupo').value || 'marca';
  const desde = $('rep-cpk-desde').value || null;
  const hasta = $('rep-cpk-hasta').value || null;
  const cont = $('rep-cpk-tabla');
  if (desde && hasta && desde > hasta) {
    cpkRows = []; $('rep-cpk-csv').disabled = true;
    setHtml(cont, html`<p class="rep-cpk-nota">La fecha «desde» debe ser anterior o igual a «hasta».</p>`);
    return;
  }
  const cid = isClienteMode() ? null : ($('rep-cliente').value || null);
  // El administrador sin cliente elegido no consulta: agregar toda la flota es lento y mezcla clientes.
  if (!isClienteMode() && !cid) {
    cpkRows = []; $('rep-cpk-csv').disabled = true;
    setHtml(cont, html`<p class="rep-cpk-nota">${ELEGIR_CLIENTE}</p>`);
    return;
  }
  setHtml(cont, html`<p class="rep-cpk-nota">Cargando…</p>`);
  const { data, error } = await db.rpc('cpk_por_grupo', { p_grupo: grupo, p_desde: desde, p_hasta: hasta, p_cliente_id: cid });
  if (error) {
    cpkRows = []; $('rep-cpk-csv').disabled = true;
    setHtml(cont, html`<p class="rep-cpk-nota">No se pudo cargar el costo por km. Reintentar.</p>`);
    showToast(userError(error), true);
    return;
  }
  cpkRows = data || [];
  cpkGrupo = grupo;
  $('rep-cpk-csv').disabled = !cpkRows.length;
  renderCpk();
}

function renderCpk() {
  const filas = filasCpk(cpkRows);
  const cont = $('rep-cpk-tabla');
  if (!filas.length) {
    setHtml(cont, html`<p class="rep-cpk-nota">Sin costos registrados. Usar «Registrar costo» en el panel de la rueda.</p>`);
    return;
  }
  const etiqueta = (f, raw) => (cpkGrupo === 'sucursal' && !isClienteMode() && raw.cliente_id !== null && raw.cliente_id !== undefined
    ? `${f.clave} · ${nombresClientes.get(String(raw.cliente_id)) || ''}` : f.clave);
  const cuerpo = joinHtml(filas.map((f, i) => html`<tr>
    <td data-label="${CPK_GRUPO_LABEL[cpkGrupo]}">${etiqueta(f, cpkRows[i])}</td>
    <td data-label="Neumáticos"><span class="rep-cpk-celda"><span class="mono-cell">${fmtNum(f.n)}</span>${f.muestraBaja ? html` <span class="rep-cpk-muestra" title="Menos de ${MUESTRA_MINIMA} neumáticos">◌ Muestra baja</span>` : ''}${f.sinKm ? html`<span class="rep-cpk-sub">${fmtNum(f.sinKm)} sin km confiables</span>` : ''}</span></td>
    <td class="mono-cell" data-label="Km">${fmtNum(f.km)} km</td>
    <td class="mono-cell" data-label="Costo">${fmtMonto(f.costo, f.moneda)}</td>
    <td class="mono-cell" data-label="Costo por km">${f.textoCpk}</td></tr>`));
  const abierta = !!cont.querySelector('details')?.open; // reagrupar no cierra lo que ya se abrió
  setHtml(cont, html`<details class="rep-cpk-detalle"><summary>Ver tabla</summary><div class="rep-cpk-scroll"><table class="ciclo-tabla rep-cpk-tabla"><thead><tr><th scope="col">${CPK_GRUPO_LABEL[cpkGrupo]}</th><th scope="col">Neumáticos</th><th scope="col">Km</th><th scope="col">Costo</th><th scope="col">Costo por km</th></tr></thead><tbody>${cuerpo}</tbody></table></div>
    <p class="rep-cpk-nota">${NOTA_CPK_BASE}</p>${hayFiltroSeccional() && cpkGrupo !== 'sucursal' ? html`<p class="rep-cpk-nota">${NOTA_SUCURSAL_SELECTOR}</p>` : ''}</details>`);
  cont.querySelector('details').open = abierta;
}

function exportCpkCsv() {
  if (!cpkRows.length) return;
  download(cpkCsv(cpkRows), safeFilename(['neumet-costo-por-km', cpkGrupo, new Date().toISOString().slice(0, 10)], 'csv'));
  showToast(`CSV exportado (${cpkRows.length} filas)`);
}

// Lee TODAS las mediciones del alcance elegido por lotes de PAGE_SIZE con range(); tope MAX_ROWS con aviso.
async function fetchMediciones() {
  const rango = rangoFechas($('rep-desde').value, $('rep-hasta').value);
  if (rango.error) { showToast(rango.error, true); return null; }
  const cid = isClienteMode() ? currentClienteId : $('rep-cliente').value;
  const vid = $('rep-vehiculo').value;
  const page = (from, to) => {
    // Con una sucursal elegida se filtra por el vehículo (join interno) en el servidor.
    const porSeccional = hayFiltroSeccional();
    let q = db.from('mediciones')
      .select(porSeccional
        ? 'id,created_at,vehiculo_id,posicion,idneumatico,mm1,mm2,mm3,promedio,vehiculos!inner(nombre,patente,sucursal_id)'
        : 'id,created_at,vehiculo_id,posicion,idneumatico,mm1,mm2,mm3,promedio,vehiculos(nombre,patente)');
    // Las mediciones invalidadas se conservan en la base pero no entran en el reporte (igual que en estados y alertas).
    q = q.neq('calidad', 'invalidada');
    if (porSeccional) q = q.eq('vehiculos.sucursal_id', sucursalSeleccionada());
    if (cid) q = q.eq('cliente_id', cid);
    if (vid) q = q.eq('vehiculo_id', vid);
    if (rango.desde) q = q.gte('created_at', rango.desde);
    if (rango.hasta) q = q.lt('created_at', rango.hasta);
    return q.order('created_at', { ascending: false }).order('id', { ascending: false }).range(from, to);
  };
  const res = await fetchAll(page, { pageSize: PAGE_SIZE, max: MAX_ROWS, onProgress: n => setProgress(`Descargando mediciones… ${n} filas`) });
  if (res.error) { showToast(userError(res.error), true); setProgress(''); return null; }
  if (res.truncated) {
    const msg = `Se alcanzó el tope de ${MAX_ROWS} filas: el resultado está incompleto. Acotar el rango de fechas o el vehículo.`;
    setProgress(msg, true); showToast(msg, true);
  } else setProgress(`${res.rows.length} filas descargadas`);
  return res;
}

// Neumáticos montados hoy (la misma fuente que Inicio), del alcance elegido.
async function fetchEstado() {
  const cid = isClienteMode() ? currentClienteId : $('rep-cliente').value;
  const vid = $('rep-vehiculo').value;
  const res = await fetchAll((from, to) => {
    let q = db.from('v_estado_neumaticos').select('*');
    if (cid) q = q.eq('cliente_id', cid);
    if (vid) q = q.eq('vehiculo_id', vid);
    return q.order('vehiculo_id').order('posicion').range(from, to);
  }, { pageSize: PAGE_SIZE, max: MAX_ROWS });
  if (res.error) { showToast(userError(res.error), true); setProgress(''); return null; }
  setProgress('');
  return { rows: filasDeEstado(filtrarFilas(res.rows)), truncated: res.truncated };
}

async function run(btnId, fn, fuente = fetchMediciones) {
  if (busy) return;
  busy = true;
  const btns = ['rep-csv-btn', 'rep-print-btn'].map($);
  btns.forEach(b => { b.disabled = true; });
  try {
    const res = await fuente();
    if (!res) return;
    if (!res.rows.length) { setProgress('No hay mediciones para ese alcance y rango', true); showToast('No hay mediciones para el alcance elegido', true); return; }
    fn(res);
  } catch (e) { showToast(userError(e), true); }
  finally { busy = false; btns.forEach(b => { b.disabled = false; }); }
}

function scopeNames() {
  const sel = (id) => { const s = $(id); return s.value ? s.options[s.selectedIndex].textContent : ''; };
  return { cliente: isClienteMode() ? '' : sel('rep-cliente'), vehiculo: sel('rep-vehiculo') };
}

function download(text, filename) {
  const blob = new Blob([text], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function exportCsv() {
  return run('rep-csv-btn', ({ rows }) => {
    const n = scopeNames();
    download(medicionesCsv(rows), safeFilename(['neumet', n.cliente, n.vehiculo, new Date().toISOString().slice(0, 10)], 'csv'));
    showToast(`CSV exportado (${rows.length} filas)`);
  });
}

const fmtDate = s => s ? new Date(s).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '—';

function buildDoc(rows, truncated, actual) {
  const r = resumenFlota(rows);
  const n = scopeNames();
  const titulo = n.vehiculo ? `Vehículo: ${n.vehiculo}` : `Flota${n.cliente ? ': ' + n.cliente : ''}`;
  const kpi = (cls, num, label) => html`<div class="kpi ${cls}"><div class="kpi-n">${num}</div><div class="kpi-l">${label}</div></div>`;
  const porVeh = joinHtml(r.vehiculos.map(v => html`<tr><td>${etiquetaCoche(v.nombre)}</td><td>${v.patente || '—'}</td><td>${v.neumaticos}</td><td>${v.nuevo}</td><td>${v.pocoDesgaste}</td><td>${v.mayorDesgaste}</td><td>${v.limite}</td><td>${v.desconocido}</td></tr>`));
  const detalle = joinHtml(r.neumaticos.map(t => html`<tr>
    <td>${etiquetaCoche(t.nombre)}</td><td>${t.patente || '—'}</td><td>Pos. ${t.posicion ?? '—'}</td><td>${t.idneumatico ?? '—'}</td>
    <td style="font-weight:700;color:${COLOR[t.estado]}">${LABEL[t.estado]}</td><td>${fmtMm(t.minimo)}</td><td>${fmtMm(t.promedio)}</td><td>${fmtDate(t.created_at)}</td></tr>`));
  return html`<!DOCTYPE html>
<html lang="es"><head><meta charset="UTF-8"/><link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@400;700&display=swap" rel="stylesheet"><title>Reporte NEUMET · ${titulo}</title>
<style>
  *{box-sizing:border-box;margin:0;padding:0}
  body{font-family:'IBM Plex Sans',-apple-system,BlinkMacSystemFont,sans-serif;color:#383424;padding:40px;font-size:16px}
  @media print{body{padding:20px}}
  .header{padding-bottom:20px;border-bottom:2px solid #383424;margin-bottom:24px}
  .brand{font-size:20px;font-weight:700}.brand span{color:#615A3F}
  .meta{font-size:13px;color:#615A3F;margin-top:6px;line-height:1.7}
  .warn{background:#fdecea;border:1px solid #c0392b;color:#c0392b;padding:10px;border-radius:8px;margin-bottom:16px;font-weight:700}
  .kpis{display:flex;gap:16px;margin:20px 0}
  .kpi{flex:1;border:1px solid #e5e5ea;border-radius:10px;padding:12px;text-align:center}
  .kpi-n{font-size:20px;font-weight:700}.kpi-l{font-size:13px;color:#615A3F}
  .kpi.nuevo .kpi-n,.kpi.poco .kpi-n{color:#1a7f37}.kpi.mayor .kpi-n{color:#b25000}.kpi.limite .kpi-n{color:#c0392b}
  h3{font-size:13px;text-transform:uppercase;color:#615A3F;margin:22px 0 10px}
  table{width:100%;border-collapse:collapse;font-size:16px}
  th{background:#EBEBEB;padding:8px 10px;text-align:left;font-size:13px;text-transform:uppercase;color:#615A3F}
  td{padding:8px 10px;border-bottom:1px solid #f2f2f2}
  .footer{margin-top:28px;padding-top:12px;border-top:1px solid #e5e5ea;font-size:13px;color:#615A3F}
</style></head><body>
<div class="header"><div class="brand">NEU<span>MET</span></div>
<div class="meta"><strong>${titulo}</strong><br>${actual ? 'Neumáticos montados hoy' : 'Última medición de cada posición en el rango'} · Generado el ${fmtDate(new Date().toISOString())}</div></div>
${truncated ? html`<div class="warn">Datos incompletos: se alcanzó el tope de ${MAX_ROWS} mediciones.</div>` : ''}
<div class="kpis">${kpi('total', r.neumaticos.length, 'Neumáticos')}${kpi('nuevo', r.nuevo, `${ESTADOS.bueno.texto} (≥8mm)`)}${kpi('poco', r.pocoDesgaste, `${ESTADOS.poco.texto} (5–7.9mm)`)}${kpi('mayor', r.mayorDesgaste, `${ESTADOS.mayor.texto} (3–4.9mm)`)}${kpi('limite', r.limite, `${ESTADOS.limite.texto} (<3mm)`)}</div>
${n.vehiculo ? '' : html`<h3>Resumen por vehículo</h3><table><thead><tr><th>Vehículo</th><th>Matrícula</th><th>Neumáticos</th><th>${ESTADOS.bueno.texto}</th><th>${ESTADOS.poco.texto}</th><th>${ESTADOS.mayor.texto}</th><th>${ESTADOS.limite.texto}</th><th>${ESTADOS.sinDatos.texto}</th></tr></thead><tbody>${porVeh}</tbody></table>`}
<h3>Estado por neumático</h3>
<table><thead><tr><th>Vehículo</th><th>Matrícula</th><th>Posición</th><th>ID neumático</th><th>Estado</th><th>Mínimo (decide el estado)</th><th>Promedio (informativo)</th><th>Última medición</th></tr></thead><tbody>${detalle}</tbody></table>
<div class="footer">NEUMET · Sistema de gestión de neumáticos</div>
</body></html>`;
}

function printReport() {
  const actual = !$('rep-desde').value && !$('rep-hasta').value;
  return run('rep-print-btn', ({ rows, truncated }) => { printDoc(buildDoc(rows, truncated, actual)); },
    actual ? fetchEstado : fetchMediciones);
}

ACTIONS.repExportCsv = exportCsv;
ACTIONS.repPrint = printReport;
ACTIONS.repClienteChange = async v => { asistente.clienteCambio(); seguimiento.reiniciar(); await loadVehiculos(); ACTIONS.repVehiculoChange(''); await cargarCpk(); };
ACTIONS.repCpkCargar = () => cargarCpk();
ACTIONS.repCpkCsv = exportCpkCsv;
ACTIONS.repVehiculoChange = v => { $('rep-ver-vehiculo').hidden = !v; };
ACTIONS.repVerVehiculo = () => { const v = $('rep-vehiculo').value; if (v) ACTIONS.verVehiculo(v); };
registerView('reportes', 'Reportes', load);

export function init() { asistente.init();
  seguimiento.init();
  $('rep-vehiculo-buscar').addEventListener('input', filtrarVehiculosReporte);
  memoria.init();
  precio.init(); /* el resto va por data-action / data-change */ }
