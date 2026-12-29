// «Trabajos»: tres pestañas del mismo ítem. Esta semana (RN-18, plan_de_trabajo) e Inspecciones (RN-19, inspecciones_dia:
// las mediciones de un día contra la anterior de cada cubierta, con marca de revisada)
// y Del mes (vehiculos_inspeccionados, la misma consulta que expone la API). Solo para los roles de la empresa.
import { db } from '../core/supabase.js';
import { html, setHtml, joinHtml } from '../core/html.js';
import { showToast, userError } from '../core/ui.js';
import { chip, estadoVacio, estadoCarga, estadoError, filaEstado } from '../core/componentes.js';
import { datos, abrirConLaFila } from '../core/filas.js';
import { isClienteMode, currentClienteId } from '../core/auth.js';
import { registerView, switchView, actualizarPantalla } from '../core/nav.js';
import { registerActions } from '../core/actions.js';
import { contextoListo, hayFiltroSeccional, sucursalSeleccionada, nombreSucursal } from '../core/seccional.js';
import { enSucursal, AYUDA_TODAS_SUCURSALES } from '../domain/seccional.js';
import { etiquetaCoche } from '../domain/coche.js';
import { ESTADOS, wearStatus, umbralesEstado } from '../domain/estado-desgaste.js';
import { umbralesDe } from '../domain/vehiculo-diagrama.js';
import { nombrePosicion } from '../domain/posicion.js';
import { tipoLayout } from '../domain/distribucion.js';
import { fmtFecha, fmtMm, plural } from '../domain/formato.js';
import {
  pestanaVecina, presentacionAccion, datoAccion, lunesDeLaSemana, bajada, textoBajada, datosInspeccion,
} from '../domain/trabajos.js';

const $ = id => document.getElementById(id);
const POR_PAGINA = 200;
const MAX_PAGINAS = 10;
const sucursal = () => (hayFiltroSeccional() ? Number(sucursalSeleccionada()) : null);
const vacio = (texto) => (hayFiltroSeccional()
  ? estadoVacio(enSucursal(texto, nombreSucursal(sucursalSeleccionada())), AYUDA_TODAS_SUCURSALES)
  : estadoVacio(texto));

// ── Esta semana ──
let pedido = 0; // descarta la respuesta de una carga que ya fue reemplazada (cambio de sucursal)

function nombreVehiculo(v, args) {
  return html`<button type="button" class="alert-veh" data-action="verVehiculo" data-args="${JSON.stringify(args)}">${etiquetaCoche(v)}</button>`;
}

function filaAccion(vehiculo, tipo, a) {
  const p = presentacionAccion(a.accion);
  const conPos = a.posicion !== null && a.posicion !== undefined;
  const dato = datoAccion(a);
  return html`<li>${chip(p.color, p.texto, p.simbolo)}
    <button type="button" class="trab-pos" data-action="verVehiculo" data-args="${JSON.stringify(conPos ? [vehiculo, a.posicion] : [vehiculo])}">${conPos ? nombrePosicion(a.posicion, tipo) : 'Ver vehículo'}</button>
    ${dato ? html`<span class="trab-dato">${dato}</span>` : ''}</li>`;
}

async function cargarSemana() {
  const mio = ++pedido;
  const caja = $('trab-lista');
  $('trab-semana').textContent = `Semana del ${lunesDeLaSemana()}`;
  setHtml(caja, estadoCarga('Cargando trabajos…'));
  await contextoListo();
  const filas = [];
  let totales = null, hayMas = false;
  for (let pagina = 1; pagina <= MAX_PAGINAS; pagina++) {
    const { data, error } = await db.rpc('plan_de_trabajo', { p_cliente_id: currentClienteId, p_sucursal_id: sucursal(), p_limite: POR_PAGINA, p_pagina: pagina });
    if (mio !== pedido) return;
    if (error) { console.error(error); setHtml(caja, estadoError('', 'trabajosRecargar')); return; }
    totales = data.totales; filas.push(...data.vehiculos); hayMas = data.hay_mas;
    if (!hayMas) break;
  }
  // La distribución solo mejora el nombre de la posición: si falla, se usa el nombre genérico.
  const vs = await db.from('vehiculos').select('id,tipo_ruedas,distribucion').eq('cliente_id', currentClienteId);
  if (mio !== pedido) return;
  const tipos = new Map((vs.data || []).map(v => [v.id, tipoLayout(v)]));
  $('trab-total').textContent = `${plural(totales.acciones, 'trabajo')} en ${plural(totales.vehiculos_con_acciones, 'vehículo')}${hayMas ? ' (lista incompleta)' : ''}`;
  setHtml(caja, filas.length
    ? joinHtml(filas.map(v => html`<section class="trab-card" data-vehiculo="${v.vehiculo_id}">
        <h3 class="trab-titulo">${nombreVehiculo(v.vehiculo, [v.vehiculo_id])}${v.patente ? html` <span class="dash-fleet-pat">${v.patente}</span>` : ''}</h3>
        <ul class="trab-acciones">${joinHtml(v.acciones.map(a => filaAccion(v.vehiculo_id, tipos.get(v.vehiculo_id), a)))}</ul>
      </section>`))
    : vacio('Sin trabajos pendientes'));
}

// ── Inspecciones ──
let fecha = null; // null = el último día con mediciones
let inspecciones = [];
let guardando = false;

function tarjetaInspeccion(v) {
  const tipo = tipoLayout(v);
  const revisada = !!v.revisada_at;
  return html`<section class="trab-card" data-vehiculo="${v.vehiculo_id}">
    <div class="trab-cab">
      <div>
        <h3 class="trab-titulo">${nombreVehiculo(v.nombre, [v.vehiculo_id])}${v.patente ? html` <span class="dash-fleet-pat">${v.patente}</span>` : ''}</h3>
        <div class="trab-dato">${datos(datosInspeccion(v))}</div>
      </div>
      ${revisada
    ? html`<div class="trab-marca">${chip('green', 'Revisada', '✓')} <button type="button" class="btn ghost" data-action="inspeccionMarcar" data-args="${JSON.stringify([v.vehiculo_id, false])}">Deshacer</button></div>`
    : html`<button type="button" class="btn" data-action="inspeccionMarcar" data-args="${JSON.stringify([v.vehiculo_id, true])}">Marcar revisada</button>`}
    </div>
    <details><summary>Ver posiciones</summary>
      <div class="trab-pos-tabla"><table class="trab-tabla">
        <thead><tr><th scope="col">Posición</th><th scope="col" class="num">Anterior</th><th scope="col" class="num">Actual</th><th scope="col" class="num">Cambio</th></tr></thead>
        <tbody>${joinHtml(v.posiciones.map(p => html`<tr>
          <td>${nombrePosicion(p.posicion, tipo)}${p.sospechosa ? html` ${chip('orange', 'A revisar', '◎')}` : ''}</td>
          <td class="num">${p.antes_at ? html`<span class="trab-dato">${fmtFecha(p.antes_at)}</span> ` : ''}${fmtMm(p.mm_antes)}</td>
          <td class="num">${fmtMm(p.mm)}</td>
          <td class="num">${textoBajada(bajada(p))}</td></tr>`))}</tbody>
      </table></div>
    </details>
  </section>`;
}

function pintarInspecciones() {
  const pendientes = inspecciones.filter(v => !v.revisada_at).length;
  $('insp-total').textContent = inspecciones.length
    ? `${plural(inspecciones.length, 'vehículo')}, ${pendientes ? `${pendientes} sin revisar` : 'todo revisado'}` : '';
  setHtml($('insp-lista'), inspecciones.length
    ? joinHtml(inspecciones.map(tarjetaInspeccion))
    : vacio('Sin mediciones en esta fecha'));
}

async function cargarInspecciones() {
  const mio = ++pedido;
  setHtml($('insp-lista'), estadoCarga('Cargando inspecciones…'));
  await contextoListo();
  const { data, error } = await db.rpc('inspecciones_dia', { p_cliente_id: currentClienteId, p_fecha: fecha, p_sucursal_id: sucursal() });
  if (mio !== pedido) return;
  if (error) { console.error(error); setHtml($('insp-lista'), estadoError('', 'trabajosRecargar')); return; }
  $('insp-fecha').value = data.fecha;
  inspecciones = data.vehiculos;
  pintarInspecciones();
}

async function marcar(vehiculoId, revisada) {
  if (guardando) return;
  guardando = true;
  try {
    const { error } = await db.rpc('inspeccion_revisar', { p_vehiculo_id: Number(vehiculoId), p_fecha: $('insp-fecha').value, p_revisada: !!revisada });
    if (error) { showToast(userError(error), true); return; }
    // Sin aviso: la tarjeta cambia a la vista y el total se anuncia. Se actualiza en el lugar: recargar reordenaría la lista bajo el cursor.
    const v = inspecciones.find(x => x.vehiculo_id === Number(vehiculoId));
    if (v) v.revisada_at = revisada ? new Date().toISOString() : null;
    pintarInspecciones();
  } finally { guardando = false; }
}

// ── Del mes ──
let mes = ''; // vacío = el mes actual
// Solo lo que pide acción se marca (mayor desgaste y límite): el resto queda como dato.
function celdaMinimo(mm, th) {
  const id = wearStatus(mm, th);
  if (id !== 'limite' && id !== 'mayor') return html`<span class="trab-mm">${fmtMm(mm)}</span>`;
  return html`<span class="badge ${id === 'limite' ? 'red' : 'orange'}" title="${ESTADOS[id].texto}"><span aria-hidden="true">${ESTADOS[id].simbolo}</span> ${fmtMm(mm)}<span class="sr-only">, ${ESTADOS[id].texto}</span></span>`;
}
async function cargarMes() {
  const mio = ++pedido;
  const tbody = $('mes-tbody');
  $('mes-total').textContent = '';
  setHtml(tbody, filaEstado(5, estadoCarga('Cargando vehículos…')));
  await contextoListo();
  const filas = [];
  let data = null;
  for (let pagina = 1; pagina <= MAX_PAGINAS; pagina++) {
    const r = await db.rpc('vehiculos_inspeccionados', { p_cliente_id: currentClienteId, p_mes: mes || null, p_pagina: pagina, p_por_pagina: POR_PAGINA, p_sucursal_id: sucursal() });
    if (mio !== pedido) return;
    if (r.error) { console.error(r.error); setHtml(tbody, filaEstado(5, estadoError('', 'trabajosRecargar'))); return; }
    data = r.data; filas.push(...data.vehiculos);
    if (filas.length >= data.total_vehiculos || !data.vehiculos.length) break;
  }
  // Umbrales de la empresa; si no cargan, los de defecto.
  const u = await db.from('v_estado_neumaticos').select('umbral_bajo_mm,umbral_critico_mm,umbral_retiro_mm').limit(1);
  if (mio !== pedido) return;
  const th = umbralesEstado(umbralesDe(u.data?.[0]));
  $('mes-mes').value = data.mes;
  $('mes-total').textContent = `${plural(data.total_vehiculos, 'vehículo')}${filas.length < data.total_vehiculos ? ' (lista incompleta)' : ''}`;
  setHtml(tbody, filas.length
    ? joinHtml(filas.map(v => html`<tr data-vehiculo="${v.id}">
        <td>${nombreVehiculo(v.numero_coche || v.matricula, [Number(v.id)])}${v.numero_coche && v.matricula ? html` <span class="dash-fleet-pat">${v.matricula}</span>` : ''}</td>
        <td>${v.sucursal || '—'}</td>
        <td>${fmtFecha(v.ultima_inspeccion)}</td>
        <td class="num">${v.cantidad_inspecciones}</td>
        <td class="num">${celdaMinimo(v.mm_minimo, th)}</td></tr>`))
    : filaEstado(5, vacio('Sin vehículos inspeccionados en el mes')));
}
const loadMes = () => (isClienteMode() ? cargarMes() : undefined);

export function load() {
  return isClienteMode() ? cargarSemana() : undefined;
}
const loadInspecciones = () => (isClienteMode() ? cargarInspecciones() : undefined);

registerActions({
  inspeccionMarcar: marcar,
  trabajosRecargar: () => {
    if ($('view-inspecciones').classList.contains('active')) loadInspecciones();
    else if ($('view-inspeccionados').classList.contains('active')) loadMes();
    else load();
  },
});

export function init() {
  document.querySelectorAll('[data-trab-tabs]').forEach(tablist => {
    const ir = destino => {
      switchView(destino);
      document.querySelector(`#view-${destino} [role="tab"][data-trab-tab="${destino}"]`)?.focus();
    };
    tablist.addEventListener('click', e => {
      const tab = e.target.closest('[role="tab"]');
      if (tab && tab.getAttribute('aria-selected') !== 'true') ir(tab.dataset.trabTab);
    });
    tablist.addEventListener('keydown', e => {
      const otra = pestanaVecina(e.target.closest('[role="tab"]')?.dataset.trabTab, e.key);
      if (!otra) return;
      e.preventDefault();
      ir(otra);
    });
  });
  const url = new URLSearchParams(location.search);
  if (url.get('vista') === 'inspecciones') pantallaDia.restaurar({ fecha: url.get('fecha') });
  if (url.get('vista') === 'inspeccionados') pantallaMes.restaurar({ mes: url.get('mes') });
  $('mes-mes').addEventListener('change', () => { mes = $('mes-mes').value; actualizarPantalla(); loadMes(); });
  $('insp-fecha').addEventListener('change', e => { fecha = e.target.value || null; actualizarPantalla(); loadInspecciones(); });
  abrirConLaFila($('trab-lista'), '.trab-acciones li', '.trab-pos');
  abrirConLaFila($('mes-tbody'), 'tr', '.alert-veh');
}

// El día y el mes elegidos sobreviven a la recarga y a «atrás» (core/nav.js).
const pantallaDia = {
  estado: () => ({ fecha }),
  restaurar: e => { fecha = /^\d{4}-\d{2}-\d{2}$/.test(e.fecha) ? e.fecha : null; },
  query: e => `?vista=inspecciones${e?.fecha ? `&fecha=${e.fecha}` : ''}`,
};
const pantallaMes = {
  estado: () => ({ mes }),
  restaurar: e => { mes = /^\d{4}-\d{2}$/.test(e.mes) ? e.mes : ''; },
  query: e => `?vista=inspeccionados${e?.mes ? `&mes=${e.mes}` : ''}`,
};
registerView('trabajos', 'Trabajos', load);
registerView('inspecciones', 'Inspecciones', loadInspecciones, { menu: 'trabajos', pantalla: pantallaDia });
registerView('inspeccionados', 'Vehículos inspeccionados', loadMes, { menu: 'trabajos', pantalla: pantallaMes });
