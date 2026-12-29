// Centro de alertas: la alerta única «Neumático crítico» (v_alertas) con acciones (reconocer, silenciar, resolver, ver
// vehículo). La RLS limita lo visible por rol; las transiciones van por RPC (alerta_reconocer, alerta_silenciar,
// alerta_resolver) que autorizan en la base. El nivel crítico ya no se edita aquí: vive solo en Empresa > Umbrales.
import { tipoLayout } from '../domain/distribucion.js';
import { db } from '../core/supabase.js';
import { html, setHtml, joinHtml } from '../core/html.js';
import { showToast, userError, relDate } from '../core/ui.js';
import { chip, estadoVacio, estadoCarga, estadoError, filaEstado, miniVehiculo } from '../core/componentes.js';
import { fmtNum, fmtFecha, fmtFechaHora, plural, comaDecimal } from '../domain/formato.js';
import { isClienteMode, esAdmin, esAdminEmpresa } from '../core/auth.js';
import { registerView, reloadActiveView, switchView, actualizarPantalla } from '../core/nav.js';
import { registerActions, runAction } from '../core/actions.js';
import { menuMas } from '../core/menu-mas.js';
import { fetchAll, PAGE_SIZE } from '../domain/reportes.js';
import { contextoListo, filtrarFilas, filtrarConsulta, hayFiltroSeccional, sucursalSeleccionada, nombreSucursal } from '../core/seccional.js';
import { enSucursal, AYUDA_TODAS_SUCURSALES } from '../domain/seccional.js';
import { filtrarAlertas } from '../domain/flota.js';
import {
  estadoAlerta, etiquetaEstadoAlerta, contarPorEstadoAlerta, filtrarPorEstadoAlerta, hastaSilencio, validarNota,
  traducirErrorAlerta, DIAS_SILENCIO, CHIP_ESTADO_ALERTA, presentacionAlerta, detalleAlerta, tiempoRelativo,
  esParaCambiar, filtrarPorProblema, ordenarParaAtender, PRESENTACION_ALERTA,
} from '../domain/alertas.js';
import { etiquetaCoche } from '../domain/coche.js';
import { nombrePosicion, modeloMini, agruparPorVehiculo } from '../domain/posicion.js';

const $ = id => document.getElementById(id);
const MAX_FILAS = 10000;
const POR_TANDA = 100;
let visibles = POR_TANDA;
const chipEstado = e => chip(CHIP_ESTADO_ALERTA[e][0], etiquetaEstadoAlerta(e), CHIP_ESTADO_ALERTA[e][1]);
// Un solo filtro por estado, con chips de una sola elección. Arranca en «Abiertas»: es lo que hay que atender.
let estadoSel = 'abierta';
// Aparte de los select: sus opciones llegan con los datos, después de restaurar los filtros.
let tipoSel = '', clienteSel = '';
const ETIQUETA_FILTRO = { '': 'Todas', abierta: 'Abiertas', reconocida: 'Reconocidas', silenciada: 'Silenciadas' };
let alertas = [];
let clientes = [];
let tipos = new Map(); // tipo_ruedas por vehículo (chasis y nombre de la posición)
let porVeh = new Map(); // v_estado_neumaticos por vehículo: colores del mini vehículo (sin datos si no cargó)
let pendiente = null; // alerta que se está resolviendo
let ocupado = false;

function filtros() {
  return {
    estado: estadoSel,
    tipo: tipoSel,
    clienteId: isClienteMode() ? '' : clienteSel,
  };
}

// Vehículo y posición en una celda de dos líneas: el mini vehículo con la rueda resaltada a la izquierda; a la derecha, el
// vehículo (enlace a su ficha) con su matrícula y, debajo, el nombre de la posición. Una alerta del vehículo entero no
// lleva mini ni posición.
function celdaVehiculo(a, cli, repetido, delGrupo) {
  const conRueda = a.posicion !== null && a.posicion !== undefined;
  const mini = conRueda ? miniVehiculo(modeloMini(porVeh.get(a.vehiculo_id), { destacadas: [a.posicion], tipo: tipos.get(a.vehiculo_id) })) : '';
  return html`<div class="pos-mini alert-vp ${repetido ? 'alert-mismo' : ''}">${mini}<div>
    <button type="button" class="alert-veh" data-action="verVehiculo" data-args="${JSON.stringify(argPosicion(a))}">${etiquetaCoche(a.vehiculo_nombre)}</button>${a.patente ? html` <span class="dash-fleet-pat">${a.patente}</span>` : ''}
    ${conRueda ? html`<div class="alert-pos">${nombrePosicion(a.posicion, tipos.get(a.vehiculo_id))}</div>` : ''}${cli ? html`<div class="flota-cliente">${cli}</div>` : ''}${delGrupo > 1 ? html`<div class="alert-grupo">${plural(delGrupo, 'alerta')}</div>` : ''}
  </div></div>`;
}

// Argumentos de verVehiculo: el vehículo y, si la alerta es de una rueda, su posición.
const argPosicion = a => (a.posicion === null || a.posicion === undefined ? [a.vehiculo_id] : [a.vehiculo_id, a.posicion]);

// El equipo Neumet no opera dentro de una empresa (docs/17 P1), y una alerta sin id no tiene sobre qué actuar.
const puedeGestionar = a => !esAdmin() && a.alerta_id !== null && a.alerta_id !== undefined;

// Una sola acción visible por fila: Reconocer, y solo si la alerta está abierta (una silenciada no se reconoce). Silenciar,
// resolver y ver el vehículo van en «Más», que solo ofrece lo que el rol puede hacer.
function menuAcciones(a, estado) {
  const items = [];
  if (puedeGestionar(a)) {
    items.push(estado === 'silenciada'
      ? { label: 'Quitar silencio', action: 'alertasQuitarSilencio', args: [a.alerta_id] }
      : { label: `Silenciar ${DIAS_SILENCIO} días`, action: 'alertasSilenciar', args: [a.alerta_id] },
    { label: 'Resolver', action: 'alertasResolver', args: [a.alerta_id] });
  }
  items.push({ label: 'Ver vehículo', action: 'verVehiculo', args: argPosicion(a) });
  return menuMas({ etiqueta: `Más acciones de la alerta de ${etiquetaCoche(a.vehiculo_nombre)}`, items });
}

function fila(a, mostrarCliente, repetido, delGrupo) {
  const cli = mostrarCliente ? (clientes.find(c => String(c.cliente_id) === String(a.cliente_id)) || {}).nombre : '';
  const estado = estadoAlerta(a);
  // El tipo lo pinta presentacionAlerta: rojo solo para el límite y siempre con texto y símbolo (docs/14). El umbral no se
  // repite aquí: va una vez, en el párrafo de ayuda de la tabla.
  const tipo = presentacionAlerta(a);
  const dato = comaDecimal(detalleAlerta(a));
  // El estado solo se muestra cuando la alerta no está abierta: la abierta es el caso normal y no necesita rótulo.
  const estadoHtml = estado === 'abierta' ? '' : html`<div class="alerta-estado">${chipEstado(estado)}${estado === 'silenciada' ? html`<div class="flota-cliente">Hasta ${fmtFecha(a.silenciada_hasta)}</div>` : ''}</div>`;
  const reconocer = puedeGestionar(a) && estado === 'abierta'
    ? html`<button type="button" class="btn stk-btn" data-action="alertasReconocer" data-args="${JSON.stringify([a.alerta_id])}">Reconocer</button>`
    : '';
  return html`<tr class="${repetido ? 'alert-sigue' : ''}" data-severidad="${a.severidad}" data-tipo="${a.tipo}" data-estado="${estado}" data-vehiculo="${a.vehiculo_id}" data-posicion="${a.posicion ?? ''}">
    <td data-label="Vehículo y posición">${celdaVehiculo(a, cli, repetido, delGrupo)}</td>
    <td data-label="Problema"><span class="alerta-tipo">${chip(tipo.color, tipo.etiqueta, tipo.simbolo)}</span>${dato ? html` <span class="alerta-dato">${dato}</span>` : ''}${estadoHtml}</td>
    <td data-label="Abierta" title="${fmtFechaHora(a.abierta_at)}">${tiempoRelativo(a.abierta_at)}</td>
    <td class="alert-acc" data-label="Acciones">${reconocer}${menuAcciones(a, estado)}</td>
  </tr>`;
}

// La fila entera abre la ficha de su vehículo, con la rueda de la alerta preseleccionada. El oyente va en el tbody y no con
// data-action en el <tr>: capturaría también los clics de «Más». Los botones, enlaces, el menú «Más» y los campos hacen lo suyo.
function abrirFila(e) {
  if (e.target.closest('button, a, [data-menu-mas], input')) return;
  const tr = e.target.closest('tr[data-vehiculo]');
  if (!tr) return;
  const pos = tr.dataset.posicion;
  runAction('verVehiculo', pos ? [Number(tr.dataset.vehiculo), Number(pos)] : [Number(tr.dataset.vehiculo)]);
}

export function render() {
  const f = filtros();
  // Los chips cuentan con el filtro de cliente aplicado, pero sin el de estado.
  const base = filtrarAlertas(alertas, { clienteId: f.clienteId });
  const c = contarPorEstadoAlerta(base);
  // «Todas» sigue disponible; cuenta con el filtro de cliente, como los demás chips.
  setHtml($('alert-chips'), joinHtml(['', 'abierta', 'reconocida', 'silenciada'].map(e => {
    const on = e === f.estado;
    const n = e ? c[e] : base.length;
    // Un cero no informa nada: el filtro queda disponible sin la cifra.
    return html`<button type="button" class="alert-chip ${on ? 'active' : ''}" aria-pressed="${String(on)}" data-action="alertasEstado" data-args="${JSON.stringify([e])}">${ETIQUETA_FILTRO[e]}${n ? ` ${fmtNum(n)}` : ''}</button>`;
  })));
  const delEstado = filtrarPorEstadoAlerta(base, f.estado);
  pintarTipos(delEstado, f.tipo);
  const orden = $('alert-orden').value;
  const lista = ordenarParaAtender(filtrarPorProblema(delEstado, f.tipo), orden);
  $('alert-count').textContent = plural(lista.length, 'alerta');
  const porVehiculo = new Map();
  lista.forEach(a => porVehiculo.set(a.vehiculo_id, (porVehiculo.get(a.vehiculo_id) || 0) + 1));
  const agrupado = orden === 'vehiculo';
  const aLaVista = lista.slice(0, visibles);
  const resto = lista.length - aLaVista.length;
  $('alert-mas').hidden = resto <= 0;
  $('alert-mas').textContent = resto > 0 ? `Ver ${fmtNum(Math.min(resto, POR_TANDA))} más (quedan ${fmtNum(resto)})` : '';
  const mostrarCliente = !isClienteMode() && !f.clienteId;
  setHtml($('alert-tbody'), lista.length
    ? joinHtml(aLaVista.map((a, i) => {
      const repetido = agrupado && i > 0 && aLaVista[i - 1].vehiculo_id === a.vehiculo_id;
      return fila(a, mostrarCliente, repetido, agrupado && !repetido ? porVehiculo.get(a.vehiculo_id) : 0);
    }))
    : filaEstado(4, alertas.length
      ? estadoVacio('Ninguna alerta coincide con el filtro')
      : hayFiltroSeccional() ? estadoVacio(enSucursal('Sin alertas de desgaste límite abiertas', nombreSucursal(sucursalSeleccionada())), AYUDA_TODAS_SUCURSALES)
      : estadoVacio('Sin alertas de desgaste límite abiertas')));
}

// Filtro por problema, con la cantidad de cada uno dentro del estado elegido. El elegido no desaparece al quedar en cero.
function pintarTipos(lista, elegido) {
  const n = new Map();
  lista.forEach(a => n.set(a.tipo, (n.get(a.tipo) || 0) + 1));
  const cambiar = lista.filter(esParaCambiar).length;
  if (elegido && !elegido.startsWith('sev:') && !n.has(elegido)) n.set(elegido, 0);
  const etiqueta = t => presentacionAlerta({ tipo: t }).etiqueta;
  const tipos = [...n.keys()].sort((x, y) => (x === 'limite' ? -1 : y === 'limite' ? 1 : etiqueta(x).localeCompare(etiqueta(y), 'es')));
  setHtml($('alert-tipo'), joinHtml([html`<option value="">Todos los problemas</option>`,
    html`<option value="sev:cambiar">Para cambiar (${fmtNum(cambiar)})</option>`,
    html`<option value="sev:revisar">Para revisar (${fmtNum(lista.length - cambiar)})</option>`,
    ...tipos.map(t => html`<option value="${t}">${etiqueta(t)} (${fmtNum(n.get(t))})</option>`)]));
  $('alert-tipo').value = elegido;
}

function fillFiltros() {
  const sel = $('alert-cliente');
  if (sel && !isClienteMode()) {
    setHtml(sel, joinHtml([html`<option value="">Todos los clientes</option>`,
      ...clientes.map(r => html`<option value="${r.cliente_id}">${r.nombre}</option>`)]));
    sel.value = clienteSel;
  }
}

// Aviso para el administrador de empresa. El texto va desde aquí porque el HTML todavía trae el de la versión anterior
// (solo «desgaste límite»); al corregir el HTML, esta asignación sobra.
const AVISO_UMBRALES = 'Los umbrales de las alertas se ajustan en Empresa > Umbrales.';
const pintarAviso = () => {
  const aviso = $('alert-umbral-aviso');
  aviso.textContent = AVISO_UMBRALES;
  aviso.hidden = !esAdminEmpresa();
};

let carga = 0, claveCargada = null;
export async function load() {
  const mia = ++carga;
  $('alert-msg').textContent = '';
  await contextoListo();
  if (mia !== carga) return;
  // Al actualizar la misma sucursal la lista se queda; si cambió, se borran filas y cifras de la anterior.
  const clave = hayFiltroSeccional() ? String(sucursalSeleccionada()) : '';
  if (clave !== claveCargada) {
    $('alert-count').textContent = '';
    setHtml($('alert-chips'), html``);
    setHtml($('alert-tbody'), filaEstado(4, estadoCarga('Cargando alertas…')));
  }
  const [al, res, est, vtp] = await Promise.all([
    fetchAll((from, to) => db.from('v_alertas').select('*').order('vehiculo_id').order('posicion').range(from, to),
      { pageSize: PAGE_SIZE, max: MAX_FILAS }),
    isClienteMode() ? Promise.resolve({ data: [], error: null }) : db.from('v_resumen_flota_cliente').select('cliente_id,nombre').order('nombre'),
    // Solo para colorear el mini vehículo: si falla, las ruedas salen sin datos y la lista sigue funcionando.
    fetchAll((from, to) => db.from('v_estado_neumaticos').select('*').order('vehiculo_id').order('posicion').range(from, to), { pageSize: PAGE_SIZE, max: MAX_FILAS * 2 }),
    fetchAll((from, to) => filtrarConsulta(db.from('vehiculos').select('id,tipo_ruedas,distribucion')).order('id').range(from, to), { pageSize: PAGE_SIZE, max: MAX_FILAS * 2 }),
  ]);
  if (mia !== carga) return;
  pintarAviso(); // antes del retorno por error: el aviso no depende de que la lista cargue
  if (al.error || res.error) { console.error(al.error || res.error); claveCargada = null; setHtml($('alert-tbody'), filaEstado(4, estadoError('', 'loadAlertas'))); return; }
  claveCargada = clave;
  alertas = filtrarFilas(al.rows);
  tipos = vtp.error ? new Map() : new Map(vtp.rows.map(v => [v.id, tipoLayout(v)]));
  porVeh = est.error ? new Map() : agruparPorVehiculo(est.rows);
  clientes = res.data || [];
  fillFiltros();
  $('alert-msg').textContent = al.truncated ? `Se muestran las primeras ${MAX_FILAS} alertas: la lista está incompleta.` : '';
  render();
}

// Ejecuta una RPC de transición y recarga; los errores se traducen (42501, alerta ya resuelta, datos inválidos).
async function transicion(fn, params, aviso) {
  if (ocupado || esAdmin()) return false;
  ocupado = true;
  try {
    const { error } = await db.rpc(fn, params);
    if (error) throw error;
    showToast(aviso);
    return true;
  } catch (e) {
    console.error(e);
    showToast(traducirErrorAlerta(e), true);
    return false;
  } finally { ocupado = false; }
}

registerActions({
  alertasEstado(e) {
    estadoSel = e;
    visibles = POR_TANDA;
    render();
    actualizarPantalla();
  },
  // Desde Inicio: abre Alertas en «Abiertas», aunque antes se hubiera elegido otro filtro.
  alertasVerAbiertas() {
    estadoSel = 'abierta';
    visibles = POR_TANDA;
    switchView('alertas');
  },
  async alertasReconocer(id) {
    if (await transicion('alerta_reconocer', { p_alerta_id: Number(id), p_nota: null }, 'Alerta reconocida')) reloadActiveView();
  },
  async alertasSilenciar(id) {
    if (await transicion('alerta_silenciar', { p_alerta_id: Number(id), p_hasta: hastaSilencio(), p_motivo: null }, `Alerta silenciada ${DIAS_SILENCIO} días`)) reloadActiveView();
  },
  async alertasQuitarSilencio(id) {
    if (await transicion('alerta_silenciar', { p_alerta_id: Number(id), p_hasta: null, p_motivo: null }, 'Silencio quitado')) reloadActiveView();
  },
  alertasResolver(id) {
    if (esAdmin()) return;
    const a = alertas.find(x => String(x.alerta_id) === String(id));
    pendiente = Number(id);
    $('alerta-sub').textContent = a ? [etiquetaCoche(a.vehiculo_nombre), comaDecimal(detalleAlerta(a))].filter(Boolean).join(' · ') : '';
    $('alerta-nota').value = '';
    $('alerta-error').textContent = '';
    $('alerta-confirmar').disabled = false;
    $('modal-alerta').classList.add('show');
  },
  alertasCerrarResolver() { $('modal-alerta').classList.remove('show'); pendiente = null; },
  async alertasConfirmarResolver() {
    if (pendiente === null || esAdmin()) return;
    const v = validarNota($('alerta-nota').value);
    if (!v.ok) { $('alerta-error').textContent = v.error; return; }
    if (await transicion('alerta_resolver', { p_alerta_id: pendiente, p_nota: v.nota }, 'Alerta resuelta')) {
      $('modal-alerta').classList.remove('show'); pendiente = null; reloadActiveView();
    }
  },
  loadAlertas: () => load(),
  alertasMas: () => { visibles += POR_TANDA; render(); },
});

export function init() {
  // Cambiar de cliente vuelve al filtro «Abiertas».
  const desdeArriba = () => { visibles = POR_TANDA; render(); actualizarPantalla(); };
  const url = new URLSearchParams(location.search);
  if (url.get('vista') === 'alertas') pantalla.restaurar(Object.fromEntries(url));
  $('alert-cliente').addEventListener('change', e => { clienteSel = e.target.value; estadoSel = 'abierta'; tipoSel = ''; desdeArriba(); });
  $('alert-tipo').addEventListener('change', e => { tipoSel = e.target.value; desdeArriba(); });
  $('alert-orden').addEventListener('change', desdeArriba);
  $('alert-tbody').addEventListener('click', abrirFila);
  $('alerta-nota').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); $('alerta-confirmar').click(); } });
}

// Filtros que sobreviven a la recarga y a «atrás» (core/nav.js). «Abiertas» y «Agrupadas por vehículo» son lo normal: no van en la dirección.
const pantalla = {
  estado: () => ({ estado: estadoSel || 'todas', tipo: tipoSel, cliente: clienteSel, orden: $('alert-orden').value }),
  restaurar: e => {
    estadoSel = e.estado === 'todas' ? '' : Object.hasOwn(CHIP_ESTADO_ALERTA, e.estado) ? e.estado : 'abierta';
    tipoSel = /^sev:(cambiar|revisar)$/.test(e.tipo) || Object.hasOwn(PRESENTACION_ALERTA, e.tipo) ? e.tipo : '';
    clienteSel = e.cliente || '';
    $('alert-orden').value = e.orden === 'antiguas' ? 'antiguas' : 'vehiculo';
    visibles = POR_TANDA;
  },
  query: e => `?${new URLSearchParams({
    vista: 'alertas', ...(e && e.estado !== 'abierta' && { estado: e.estado }), ...(e?.tipo && { tipo: e.tipo }),
    ...(e?.cliente && { cliente: e.cliente }), ...(e?.orden === 'antiguas' && { orden: e.orden }),
  })}`,
};
registerView('alertas', 'Alertas', load, { pantalla });
