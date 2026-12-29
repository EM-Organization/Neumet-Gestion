// «Memoria del asistente» (docs/24 §6): lo que el asistente recuerda de la empresa. Se ve, se edita, se borra, se
// restaura y se vacía. Es un modal para no perder la conversación; la base decide quién puede (RPC asistente_memoria_*).
//
// Concurrencia (docs/13 §1.b): una escritura a la vez (`ocupado` deshabilita los botones y descarta el doble envío) y
// un contador de generación: lo que llega después de cerrar, de abrir otra empresa o de cerrar sesión no se pinta.
import { db } from '../core/supabase.js';
import { html, setHtml, joinHtml } from '../core/html.js';
import { userError } from '../core/ui.js';
import { ACTIONS } from '../core/actions.js';
import { onLogout } from '../core/auth.js';
import { fmtFecha } from '../domain/formato.js';
import { TIPOS_MEMORIA, errorMemoria } from '../domain/asistente.js';

const $ = id => document.getElementById(id);
const COLUMNAS = 'id,tipo,texto,estado,autor,editada_at,vence_at';

let cliente = null;
let entradas = [];
let editando = null;    // id de la entrada en edición
let ocupado = false;
let vaciando = false;   // «Vaciar memoria» ya se pulsó una vez y espera la segunda
let generacion = 0;

const nombreTipo = id => TIPOS_MEMORIA.find(t => t.id === id)?.texto ?? 'Otro';
const aviso = texto => { $('asis-mem-aviso').textContent = texto || ''; };

function filaActiva(e) {
  if (e.id === editando) {
    return html`<tr><td>${nombreTipo(e.tipo)}</td><td colspan="3"><form class="asis-mem-form" data-mem-form="${e.id}">
      <input type="text" id="asis-mem-texto" maxlength="300" value="${e.texto}" aria-label="Texto de la entrada" autocomplete="off"/>
      <button type="submit" class="btn primary">Guardar</button>
      <button type="button" class="btn ghost" data-mem-borrar="${e.id}">Borrar</button>
      <button type="button" class="btn ghost" data-mem-cancelar>Cancelar</button></form></td></tr>`;
  }
  const vence = e.vence_at ? `, vence el ${fmtFecha(`${e.vence_at}T12:00:00`)}` : '';
  return html`<tr><td>${nombreTipo(e.tipo)}</td><td>${e.texto}</td><td>${e.autor || '—'}<span class="seg-sub">${fmtFecha(e.editada_at)}${vence}</span></td>
    <td><button type="button" class="btn ghost" data-mem-editar="${e.id}">Editar</button></td></tr>`;
}

const tabla = filas => html`<div class="asis-tabla"><table class="ciclo-tabla"><thead><tr><th scope="col">Tipo</th><th scope="col">Entrada</th><th scope="col">Último cambio</th><th scope="col"><span class="sr-only">Acción</span></th></tr></thead><tbody>${filas}</tbody></table></div>`;

function pintar() {
  const activas = entradas.filter(e => e.estado === 'activa');
  const borradas = entradas.filter(e => e.estado === 'borrada');
  const abierta = !!$('asis-mem-borradas')?.open;
  setHtml($('asis-mem-lista'), joinHtml([
    activas.length ? tabla(activas.map(filaActiva))
      : html`<p class="asis-mem-vacia">Sin entradas. Se agregan al pedirle al asistente que recuerde algo.</p>`,
    borradas.length ? html`<details id="asis-mem-borradas"${abierta ? html` open` : ''}><summary>Borradas (${borradas.length})</summary>${tabla(borradas.map(e => html`<tr><td>${nombreTipo(e.tipo)}</td><td>${e.texto}</td><td>${e.autor || '—'}<span class="seg-sub">${fmtFecha(e.editada_at)}</span></td><td><button type="button" class="btn ghost" data-mem-restaurar="${e.id}">Restaurar</button></td></tr>`))}</details>` : '',
  ]));
  $('asis-mem-vaciar').disabled = ocupado || !activas.length;
  $('asis-mem-lista').querySelectorAll('button, input').forEach(el => { el.disabled = ocupado; });
}

async function cargar() {
  const gen = generacion;
  const { data, error } = await db.from('asistente_memoria').select(COLUMNAS).eq('cliente_id', cliente).order('id', { ascending: false }).limit(200);
  if (gen !== generacion) return;
  if (error) { userError(error); aviso('No se pudo cargar la memoria. Cerrar y volver a abrir.'); return; }
  entradas = data || [];
  pintar();
}

export async function abrirMemoria(clienteId) {
  generacion++;
  cliente = clienteId;
  entradas = []; editando = null; ocupado = false;
  aviso('');
  pedirVaciar(false);
  setHtml($('asis-mem-lista'), html`<p class="asis-mem-vacia">Cargando…</p>`);
  $('asis-mem-vaciar').disabled = true;
  $('modal-memoria').classList.add('show');
  await cargar();
}

function cerrar() {
  generacion++;
  ocupado = false;
  $('modal-memoria').classList.remove('show');
}

async function escribir(funcion, args, hecho) {
  if (ocupado) return;
  const gen = generacion;
  ocupado = true;
  pedirVaciar(false);
  aviso('');
  // El texto escrito queda en el campo si la base lo rechaza: solo se deshabilita, no se repinta.
  $('asis-mem-lista').querySelectorAll('button, input').forEach(el => { el.disabled = true; });
  $('asis-mem-vaciar').disabled = true;
  const { error } = await db.rpc(funcion, { p_cliente_id: cliente, ...args });
  if (gen !== generacion) return;
  ocupado = false;
  if (error) {
    const mensaje = errorMemoria(error);
    if (!mensaje) userError(error);
    aviso(mensaje || 'No se pudo guardar. Reintentar.');
    $('asis-mem-lista').querySelectorAll('button, input').forEach(el => { el.disabled = false; });
    $('asis-mem-vaciar').disabled = !entradas.some(e => e.estado === 'activa');
    return;
  }
  editando = null;
  aviso(hecho);
  await cargar();
}

function guardar(id) {
  const entrada = entradas.find(e => e.id === id);
  const texto = $('asis-mem-texto').value.trim();
  if (!entrada) return;
  if (texto === entrada.texto) { editando = null; pintar(); return; }
  escribir('asistente_memoria_guardar',
    { p_tipo: entrada.tipo, p_texto: texto, p_id: id, p_origen: 'persona', p_vence: entrada.vence_at }, 'Entrada guardada.');
}

// La confirmación va en la misma ventana, sin abrir otra encima. Cualquier otra acción la descarta.
function pedirVaciar(si) {
  vaciando = si;
  $('asis-mem-vaciar').textContent = si ? 'Vaciar todas las entradas' : 'Vaciar memoria';
  $('asis-mem-vaciar').classList.toggle('danger', si);
}

function vaciar(e) {
  if (ocupado || e.detail > 1) return; // el segundo clic de un doble clic no confirma
  if (!vaciando) {
    pedirVaciar(true);
    aviso('Se borran todas las entradas de la empresa. Quedan en «Borradas» y se pueden restaurar.');
    return;
  }
  escribir('asistente_memoria_borrar', { p_id: null, p_origen: 'persona' }, 'Memoria vaciada.');
}

function alPulsar(e) {
  const boton = e.target.closest('button');
  if (!boton) return;
  if (vaciando) { pedirVaciar(false); aviso(''); }
  const { memEditar, memBorrar, memRestaurar, memCancelar } = boton.dataset;
  if (memEditar) { editando = Number(memEditar); aviso(''); pintar(); $('asis-mem-texto').focus(); }
  else if (memCancelar !== undefined) { editando = null; aviso(''); pintar(); }
  else if (memBorrar) escribir('asistente_memoria_borrar', { p_id: Number(memBorrar), p_origen: 'persona' }, 'Entrada borrada. Se puede restaurar en «Borradas».');
  else if (memRestaurar) escribir('asistente_memoria_restaurar', { p_id: Number(memRestaurar) }, 'Entrada restaurada.');
}

ACTIONS.cerrarMemoria = cerrar;
onLogout(() => { cerrar(); cliente = null; entradas = []; setHtml($('asis-mem-lista'), html``); });

export function init() {
  $('asis-mem-lista').addEventListener('click', alPulsar);
  $('asis-mem-lista').addEventListener('submit', e => { e.preventDefault(); guardar(Number(e.target.dataset.memForm)); });
  $('asis-mem-vaciar').addEventListener('click', vaciar);
}
