// Calidad de las mediciones: lista «Mediciones a revisar» (Inicio › Mediciones a revisar) y acciones Invalidar / Marcar como válida.
// El sistema solo marca mediciones como sospechosas (trigger de la base, nunca rechaza ni borra); una persona decide.
// Las invalidadas no cuentan en estados, tasas ni alertas, pero se conservan y se muestran atenuadas y tachadas.
// Toda la escritura pasa por las RPC medicion_invalidar y medicion_revalidar (autorización en la base: otro cliente u
// otra sucursal reciben «permiso denegado»). `listaCalidad` la reutiliza el detalle del vehículo.
// Corregir (F8 ola 4): corrige a mano las tres huellas de una medición en revisión (medicion_corregir). La medición
// queda válida con las huellas nuevas y el motivo; el antes y el después quedan en audit_log.
// Acciones: calidad-invalidar (id), calidad-revalidar (id), calidad-confirmar, calidad-cerrar, calidad-filtro,
// calidad-corregir (id), calidad-corregir-confirmar, calidad-corregir-cerrar, calidad-corregir-motivo (codigo).
import { tipoLayout } from '../domain/distribucion.js';
import { db } from '../core/supabase.js';
import { html, setHtml, joinHtml, safeCls } from '../core/html.js';
import { showToast, userError } from '../core/ui.js';
import { chip, estadoVacio, estadoCarga, estadoError } from '../core/componentes.js';
import { registerView, reloadActiveView, actualizarPantalla } from '../core/nav.js';
import { registerActions } from '../core/actions.js';
import { esAdmin, onLogout } from '../core/auth.js';
import { contextoListo, filtrarFilas } from '../core/seccional.js';
import { fmtFechaHora, fmtNum, plural } from '../domain/formato.js';
import { etiquetaCoche } from '../domain/coche.js';
import { nombrePosicion } from '../domain/posicion.js';
import {
  MAX_LISTA, etiquetaCalidad, simboloCalidad, soloObservadas, contarObservadas, valoresHuellas, validarMotivo,
  traducirErrorCalidad, validarCorreccion, sinCambios, traducirErrorCorreccion,
} from '../domain/calidad.js';
import { motivosDelTipo, TIPO_MOTIVO, MOTIVO_OTRO } from '../domain/motivos.js';
import { cargarMotivosCliente } from '../core/motivos.js';

const $ = id => document.getElementById(id);
export const SEL_CALIDAD = 'id,vehiculo_id,cliente_id,posicion,idneumatico,mm1,mm2,mm3,promedio,created_at,calidad,calidad_motivo,calidad_at,corregida_at,vehiculos(nombre,patente,tipo_ruedas,distribucion)';
const CLS = { sospechosa: 'orange', invalidada: 'gray' };

let filas = [];       // observadas del alcance del usuario (sospechosas e invalidadas)
const mostradas = new Map(); // id → fila de la última lista pintada: los diálogos se abren también desde el detalle del vehículo
let filtro = 'sospechosa';
let pendiente = null; // id de la medición que se está invalidando
let corr = null;      // { id, medicion, catalogo } de la corrección en curso
let ocupado = false;

// Campo del modal de corrección -> id en index.html, para llevar el foco al primer dato a revisar.
const CAMPO_CORRECCION = { mm1: 'corr-mm1', mm2: 'corr-mm2', mm3: 'corr-mm3', motivoCodigo: 'corr-motivo', motivoTexto: 'corr-motivo-texto' };
// Códigos que traducirErrorCorreccion explica al operario. Cualquier otro es un fallo inesperado y se registra en consola.
const CODIGOS_CORRECCION = ['42501', 'P0002', '22023', '22004', '23514'];

const coche = r => etiquetaCoche((r.vehiculos || {}).nombre || '');
const huellas = r => html`${valoresHuellas(r).map(h => html`<span>${h.zona} ${h.valor}</span> `)}`;
// Qué medición se está tocando: vehículo, posición y huellas (subtítulo de los dos diálogos).
const identificar = r => html`${[coche(r), nombrePosicion(r.posicion, tipoLayout(r.vehiculos || {}))].filter(Boolean).join(', ')}<span class="cal-valores">${huellas(r)}</span>`;

// Lista de mediciones con observaciones. `conVehiculo`: encabezar cada fila con el coche (lista general). Esa lista ya
// está filtrada por estado, así que el distintivo solo va en el detalle del vehículo, donde se mezclan los dos.
// Las invalidadas van atenuadas y con los valores tachados; el estado se dice también con texto y símbolo.
export function listaCalidad(rows, { conVehiculo = false, tipos = null } = {}) {
  soloObservadas(rows).forEach(r => mostradas.set(String(r.id), r));
  return html`<ul class="cal-lista">${joinHtml(soloObservadas(rows).map(r => {
    const veh = r.vehiculos || {};
    const posicion = nombrePosicion(r.posicion, (tipos && tipos.get(r.vehiculo_id)) || tipoLayout(veh));
    const inval = r.calidad === 'invalidada';
    return html`<li class="cal-fila cal-${safeCls(r.calidad)}">
      <div class="cal-datos"><div class="cal-cab">${conVehiculo ? html`<span class="cal-donde">${coche(r)}</span> <span>${posicion}</span> ` : html`<span class="cal-donde">${posicion}</span> `}<span class="cal-fecha">${fmtFechaHora(r.created_at)}</span>${conVehiculo ? '' : chip(CLS[r.calidad] || 'gray', etiquetaCalidad(r.calidad), simboloCalidad(r.calidad))}</div>
      <div class="cal-valores${inval ? ' tachado' : ''}">${huellas(r)}</div>
      ${r.calidad_motivo ? html`<div class="cal-motivo">${inval ? 'Motivo: ' : ''}${r.calidad_motivo}</div>` : ''}</div>
      ${esAdmin() ? '' : html`<div class="cal-acciones">
        ${inval ? '' : html`<button type="button" class="btn" data-action="calidad-corregir" data-args="${JSON.stringify([r.id])}">Corregir</button>`}
        ${inval ? '' : html`<button type="button" class="btn ghost" data-action="calidad-invalidar" data-args="${JSON.stringify([r.id])}">Invalidar</button>`}
        <button type="button" class="btn${inval ? '' : ' ghost'}" data-action="calidad-revalidar" data-args="${JSON.stringify([r.id])}">Marcar como válida</button>
      </div>`}</li>`;
  }))}</ul>`;
}

// ── Lista general ────────────────────────────────────────────────────────────────────────────────────────────────
function pintar() {
  const c = contarObservadas(filas);
  const sel = $('cal-filtro');
  if (sel) {
    setHtml(sel, html`<option value="sospechosa">${`En revisión (${c.sospechosas})`}</option><option value="invalidada">${`Invalidadas (${c.invalidadas})`}</option>`);
    sel.value = filtro;
  }
  const lista = filas.filter(r => r.calidad === filtro);
  const vacio = filtro === 'sospechosa' ? 'Sin mediciones por revisar' : 'Sin mediciones invalidadas';
  const tope = lista.length > MAX_LISTA ? html`<p class="inicio-meta">Se muestran las ${MAX_LISTA} más recientes de ${plural(lista.length, 'medición', 'mediciones')}.</p>` : '';
  setHtml($('cal-contenido'), lista.length ? html`${listaCalidad(lista.slice(0, MAX_LISTA), { conVehiculo: true })}${tope}` : estadoVacio(vacio));
}

export async function load() {
  const cont = $('cal-contenido');
  await contextoListo();
  setHtml(cont, estadoCarga('Cargando…'));
  const { data, error } = await db.from('mediciones').select(SEL_CALIDAD).in('calidad', ['sospechosa', 'invalidada'])
    .order('created_at', { ascending: false }).limit(1000);
  if (error) { console.error(error); setHtml(cont, estadoError('', 'calidad-recargar')); return; }
  filas = soloObservadas(filtrarFilas(data || []));
  pintar();
}

// ── Invalidar con motivo ─────────────────────────────────────────────────────────────────────────────────────────
function cerrar() { $('modal-calidad').classList.remove('show'); pendiente = null; }

function abrirInvalidar(id) {
  if (esAdmin()) return; // el equipo Neumet no opera dentro de una empresa (docs/17 P1)
  const r = mostradas.get(String(id)) || null;
  pendiente = Number(id);
  setHtml($('cal-sub'), r ? identificar(r) : html``);
  $('cal-motivo').value = '';
  $('cal-error').textContent = '';
  $('cal-confirmar').disabled = false;
  $('modal-calidad').classList.add('show');
}

// Guarda de rol: defensa en profundidad (el botón no se ofrece al equipo Neumet y la RPC lo rechaza); ningún test la cubre.
async function confirmarInvalidar() {
  if (pendiente === null || ocupado || esAdmin()) return;
  const v = validarMotivo($('cal-motivo').value);
  if (!v.ok) { $('cal-error').textContent = v.error; return; }
  ocupado = true; $('cal-confirmar').disabled = true;
  try {
    const { error } = await db.rpc('medicion_invalidar', { p_medicion_id: pendiente, p_motivo: v.motivo });
    if (error) throw error;
    cerrar();
    showToast('Medición invalidada');
    reloadActiveView();
  } catch (e) {
    console.error(e);
    const msg = traducirErrorCalidad(e);
    $('cal-error').textContent = msg;
    if ($('cal-confirmar')) $('cal-confirmar').disabled = false;
  } finally { ocupado = false; }
}

async function revalidar(id) {
  if (ocupado || esAdmin()) return;
  ocupado = true;
  try {
    const { error } = await db.rpc('medicion_revalidar', { p_medicion_id: Number(id) });
    if (error) throw error;
    showToast('Medición marcada como válida');
    reloadActiveView();
  } catch (e) {
    console.error(e);
    showToast(traducirErrorCalidad(e), true);
  } finally { ocupado = false; }
}

// ── Corregir huellas ─────────────────────────────────────────────────────────────────────────────────────────────
// Valores de la medición en el formato del campo (coma decimal). Sin dato, el campo queda vacío para que lo escriba el operario.
const campoMm = v => (v === null || v === undefined || v === '' ? '' : fmtNum(v, 1));

function cerrarCorregir() { $('modal-corregir').classList.remove('show'); corr = null; }

function cambiarMotivoCorreccion(codigo) {
  $('corr-motivo-texto-wrap').style.display = codigo === MOTIVO_OTRO ? '' : 'none';
}

function errorCorreccion(msg, idCampo) {
  $('corr-error').textContent = msg;
  if (idCampo && $(idCampo)) $(idCampo).focus();
}

// Motivos y huellas se leen al abrir: el catálogo del cliente de la medición, no el de la sesión.
async function abrirCorregir(id) {
  if (esAdmin() || ocupado) return;
  const r = mostradas.get(String(id)) || null;
  if (!r) return;
  ocupado = true;
  try {
    const motivos = await cargarMotivosCliente(r.cliente_id);
    if (!motivos) { showToast('No se pudieron cargar los motivos. Reintentar', true); return; }
    corr = { id: Number(id), medicion: r, catalogo: motivos.catalogo };
    setHtml($('corr-sub'), identificar(r));
    setHtml($('corr-motivo'), joinHtml([
      html`<option value="">Elegir motivo</option>`,
      motivosDelTipo(corr.catalogo, TIPO_MOTIVO.corregir).map(m => html`<option value="${m.codigo}">${m.etiqueta}</option>`)
    ]));
    $('corr-mm1').value = campoMm(r.mm1);
    $('corr-mm2').value = campoMm(r.mm2);
    $('corr-mm3').value = campoMm(r.mm3);
    $('corr-motivo').value = '';
    $('corr-motivo-texto').value = '';
    cambiarMotivoCorreccion('');
    $('corr-error').textContent = '';
    $('corr-confirmar').disabled = false;
    $('modal-corregir').classList.add('show');
  } finally { ocupado = false; }
}

// Guarda de rol: la RPC también lo rechaza (42501). Sin cambios en las huellas no se llama a la base.
async function confirmarCorregir() {
  if (!corr || ocupado || esAdmin()) return;
  const v = validarCorreccion({
    medicionId: corr.id, mm1: $('corr-mm1').value, mm2: $('corr-mm2').value, mm3: $('corr-mm3').value,
    motivoCodigo: $('corr-motivo').value, motivoTexto: $('corr-motivo-texto').value,
  }, corr.catalogo);
  if (!v.ok) { errorCorreccion(v.error, CAMPO_CORRECCION[v.campo]); return; }
  if (sinCambios(corr.medicion, v.args)) { errorCorreccion('Sin cambios en las huellas', 'corr-mm1'); return; }
  ocupado = true; $('corr-confirmar').disabled = true;
  try {
    const { error } = await db.rpc('medicion_corregir', v.args);
    if (error) throw error;
    cerrarCorregir();
    showToast('Medición corregida');
    reloadActiveView();
  } catch (e) {
    if (!CODIGOS_CORRECCION.includes(e && e.code)) console.error(e);
    const msg = traducirErrorCorreccion(e);
    errorCorreccion(msg);
    $('corr-confirmar').disabled = false;
  } finally { ocupado = false; }
}

registerActions({
  'calidad-corregir': id => abrirCorregir(id),
  'calidad-corregir-confirmar': () => confirmarCorregir(),
  'calidad-corregir-cerrar': () => cerrarCorregir(),
  'calidad-corregir-motivo': codigo => cambiarMotivoCorreccion(codigo),
  'calidad-invalidar': id => abrirInvalidar(id),
  'calidad-revalidar': id => revalidar(id),
  'calidad-confirmar': () => confirmarInvalidar(),
  'calidad-cerrar': () => cerrar(),
  'calidad-filtro': valor => { filtro = valor === 'invalidada' ? 'invalidada' : 'sospechosa'; pintar(); actualizarPantalla(); },
  'calidad-recargar': () => load(),
});

onLogout(() => { mostradas.clear(); filas = []; });

// Cuelga de Inicio: el aviso de Inicio lleva aquí.
registerView('calidad', 'Mediciones a revisar', load, { menu: 'inicio', pantalla: { estado: () => ({ filtro }), restaurar: e => { filtro = e.filtro === 'invalidada' ? 'invalidada' : 'sospechosa'; } } });
export function init() {
  // Enter mantenido (e.repeat) no vuelve a enviar la corrección: como en Rotar y Cambiar.
  $('corregir-form').addEventListener('submit', e => { e.preventDefault(); confirmarCorregir(); });
  $('corregir-form').addEventListener('keydown', e => { if (e.key === 'Enter' && e.repeat) e.preventDefault(); });
}
