// Asistente de reportes (docs/24 §2 y §6): un campo para preguntar sobre la flota, la respuesta con su fuente y los reportes listos (1 clic).
//
// Diseño de concurrencia (docs/13 §1.b). Arreglo: una pregunta a la vez y un contador de generación.
// - Doble envío (doble Enter, Enter + clic, dos clics en un reporte listo): `enCurso` ignora los envíos mientras hay una
//   pregunta en vuelo; además el campo y los botones quedan deshabilitados. `e.repeat` (Enter mantenido) no envía.
// - Cambio de cliente con una respuesta en vuelo: `clienteCambio()` sube `generacion`, aborta la petición, vacía la
//   conversación y libera `enCurso`. Una respuesta que llega con una generación vieja se descarta sin pintar ni mostrar errores.
// - Fallo a mitad: la pregunta queda «Sin respuesta», no entra a los turnos que se envían y «Volver a intentar» la reenvía.
// - Respuesta que nunca llega: AbortController a los 130 s (el servidor corta a los 110 s), mismo manejo que un error de red.
// - Progreso: los pasos que llegan se pintan solo si la generación sigue vigente.
// - «Deshacer» un cambio de memoria: un solo envío por cambio (`deshaciendo`); si la conversación cambió, no se pinta.
// - Volver a Reportes (p. ej. desde un enlace del informe): el load() conserva el cliente elegido y llama a
//   `refrescar()`, que no toca la conversación; si ese cliente ya no existe, `reiniciar()` la vacía sin tocar el campo.
// - Cierre de sesión: se vacía todo, para que la sesión siguiente no vea la conversación anterior.
// - Operaciones simultáneas: la vista de Reportes de abajo no comparte estado con el chat.
import { db } from '../core/supabase.js';
import { SUPABASE_URL, SUPABASE_KEY } from '../core/config.js';
import { html, setHtml, joinHtml } from '../core/html.js';
import { isClienteMode, currentClienteId, onLogout } from '../core/auth.js';
import { runAction } from '../core/actions.js';
import { userError } from '../core/ui.js';
import { puedeVerCostos } from './costos.js';
import { safeFilename } from '../domain/reportes.js';
import {
  REPORTES_LISTOS, TEXTO_ELEGIR_CLIENTE, normalizarRespuesta, mensajeError, preguntaReporte,
  reportesVisibles, recortarHistorial, turnosCompletados, tablaACsv, leerLineaProgreso, textoCambioMemoria, errorMemoria,
} from '../domain/asistente.js';
import { pintarBloques } from './asistente-bloques.js';
import { descargarInforme, imprimirInforme, bajarArchivo } from './asistente-informe.js';
import { abrirMemoria } from './asistente-memoria.js';

const $ = id => document.getElementById(id);
const TIEMPO_MAXIMO_MS = 130000;
const TEXTO_CONSULTANDO = 'Consultando datos';
// El ejemplo del campo no nombra costos cuando el perfil no los ve (sucursal): una pregunta que no puede hacer confunde.
const EJEMPLO_CON_COSTOS = 'Por ejemplo: costo por km por marca';
// Ambos ejemplos entran en dos líneas del campo a 390 px (el campo tiene dos filas).
const EJEMPLO_SIN_COSTOS = 'Por ejemplo: neumáticos para cambiar';
// Preguntas de un clic: se envían tal como se leen. La de costos solo para quien los ve.
const PREGUNTAS_EJEMPLO = [
  { texto: 'Neumáticos para cambiar', costos: false },
  { texto: 'Vehículos sin neumático asignado o sin medición', costos: false },
  { texto: 'Plan de trabajo de la semana', costos: false },
  { texto: 'Costo por km por marca', costos: true },
];

let conversacion = [];   // {pregunta, respuesta: {bloques, fuentes, ...} | null, fallida}; solo de la sesión, nunca en localStorage
let enCurso = false;
let generacion = 0;
let controlador = null;  // AbortController de la pregunta en vuelo
let estadoTexto = '';    // lo que dice #asis-estado además de «Elegir un cliente.»
let reintento = null;    // entrada fallida que «Volver a intentar» reenvía
let tablas = [];         // tablas de la última pintura: data-asis-csv="<n>" apunta a tablas[n]
let deshaciendo = false;

// El administrador interno elige cliente en el selector de Reportes; los usuarios de cliente siempre pueden preguntar.
const puedePreguntar = () => isClienteMode() || !!$('rep-cliente').value;
const clienteId = () => (isClienteMode() ? null : Number($('rep-cliente').value));

function hoyIso() {
  const d = new Date();
  const dos = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}`;
}

// Lee la respuesta por líneas: cada «paso» avisa por dónde va y la línea «fin» trae el resultado.
async function leerProgreso(res, alPaso) {
  const lector = res.body.getReader();
  const decodificador = new TextDecoder();
  let resto = '';
  for (;;) {
    const { value, done } = await lector.read();
    resto += done ? `${decodificador.decode()}\n` : decodificador.decode(value, { stream: true });
    const lineas = resto.split('\n');
    resto = lineas.pop();
    for (const linea of lineas) {
      const dato = leerLineaProgreso(linea);
      if (dato?.paso) alPaso(dato.paso);
      else if (dato?.fin) return dato.fin;
    }
    // Se cortó antes del resultado: se informa como fallo de red.
    if (done) return { status: 0, body: null };
  }
}

// Pedido a la Edge Function asistente-reportes (docs/24 §5). Nunca lanza: un fallo de red o de sesión queda como status 0 o 401.
async function pedir(cuerpo, signal, alPaso) {
  let status = 0, body = null;
  try {
    const { data: { session } } = await db.auth.getSession();
    if (!session) return { status: 401, body: null };
    const res = await fetch(`${SUPABASE_URL}/functions/v1/asistente-reportes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}`, apikey: SUPABASE_KEY },
      body: JSON.stringify({ ...cuerpo, progreso: true }),
      signal,
    });
    // Los rechazos previos al trabajo (límite, sesión) llegan como JSON común.
    if (res.headers?.get('content-type')?.includes('ndjson')) return await leerProgreso(res, alPaso);
    status = res.status;
    body = await res.json();
  } catch { /* red, corte por tiempo o respuesta que no es JSON: se informa como error */ }
  return { status, body };
}

function pintarControles() {
  const habilitado = puedePreguntar() && !enCurso;
  $('asis-pregunta').disabled = !habilitado;
  $('asis-enviar').disabled = !habilitado;
  $('asis-pregunta').placeholder = puedeVerCostos() ? EJEMPLO_CON_COSTOS : EJEMPLO_SIN_COSTOS;
  document.querySelectorAll('.asis-listos button, [data-asis-preguntar]').forEach(b => { b.disabled = !habilitado; });
  $('asis-memoria').disabled = !puedePreguntar();
}

function pintarListos() {
  const ids = reportesVisibles(puedeVerCostos());
  const botones = ids.map(id => {
    const reporte = REPORTES_LISTOS.find(r => r.id === id);
    return html`<button type="button" class="btn" data-reporte="${id}">${reporte.titulo}</button>`;
  });
  setHtml($('asis-listos'), joinHtml(botones));
  const ejemplos = PREGUNTAS_EJEMPLO.filter(p => !p.costos || puedeVerCostos());
  setHtml($('asis-ejemplos'), joinHtml(ejemplos.map(p => html`<button type="button" class="btn" data-ejemplo="${p.texto}">${p.texto}</button>`)));
}

function pintarEstado() {
  const mensaje = puedePreguntar() ? estadoTexto : TEXTO_ELEGIR_CLIENTE;
  const boton = reintento ? html` <button type="button" class="btn ghost" data-asis-reintentar>Volver a intentar</button>` : '';
  // Sin mensaje queda vacío de verdad, para no reservar un renglón (.asis-estado:empty).
  setHtml($('asis-estado'), mensaje || reintento ? html`<span>${mensaje}</span>${boton}` : html``);
}

const botonPregunta = texto => html`<button type="button" class="btn" data-asis-preguntar="${texto}">${texto}</button>`;

function pintarMemoria(memoria, turno) {
  const cambios = memoria.cambios.map((c, i) => html`<p class="asis-memoria-cambio"><span>${c.deshecho ? 'Cambio de memoria deshecho.' : textoCambioMemoria(c)}</span>${!c.deshecho && c.id && c.accion !== 'rechazada'
    ? html` <button type="button" class="btn ghost" data-asis-deshacer="${turno}:${i}">Deshacer</button>` : ''}</p>`);
  const usada = memoria.usada.length
    ? html`<details class="asis-memoria-usada"><summary>Se usó la memoria (${memoria.usada.length})</summary><ul>${memoria.usada.map(m => html`<li>${m.texto}</li>`)}</ul></details>`
    : '';
  return joinHtml([...cambios, usada]);
}

// La repregunta y las sugerencias solo se ofrecen en la última respuesta: en las anteriores ya no tienen contexto.
function pintarRespuesta(respuesta, turno, ultima) {
  const csv = datos => {
    const n = tablas.length;
    tablas.push(datos);
    return html`<button type="button" class="btn ghost" data-asis-csv="${n}">Descargar CSV</button>`;
  };
  const { aclaracion, sugerencias } = respuesta;
  const esInforme = respuesta.bloques.some(b => b.tipo !== 'parrafo');
  return html`<div class="asis-respuesta">${pintarBloques(respuesta, { interactivo: true, csv })}
    ${esInforme ? html`<div class="asis-exportar"><button type="button" class="btn" data-asis-informe="${turno}">Descargar informe</button><button type="button" class="btn ghost" data-asis-pdf="${turno}">Imprimir o guardar PDF</button></div>` : ''}
    ${aclaracion ? html`<div class="asis-opciones" role="group" aria-label="${aclaracion.pregunta}"><p>${aclaracion.pregunta}</p>${ultima ? aclaracion.opciones.map(botonPregunta) : ''}</div>` : ''}
    ${pintarMemoria(respuesta.memoria, turno)}
    ${ultima && sugerencias.length ? html`<div class="asis-opciones" role="group" aria-label="Seguir preguntando">${sugerencias.map(botonPregunta)}</div>` : ''}</div>`;
}

function pintarHistorial() {
  tablas = [];
  const turnos = conversacion.map((e, i) => html`<p class="asis-pregunta-hecha">${e.titulo || e.pregunta}${e.fallida ? html` <span class="asis-sin-respuesta">Sin respuesta</span>` : ''}</p>${e.respuesta ? pintarRespuesta(e.respuesta, i, i === conversacion.length - 1) : ''}`);
  setHtml($('asis-historial'), joinHtml(turnos));
}

// Los botones se crean antes de habilitarlos: pintarControles los recorre al final.
function pintarTodo() {
  pintarListos();
  pintarHistorial();
  pintarEstado();
  pintarControles();
}

function descargarCsv(n) {
  const t = tablas[n];
  if (!t) return;
  bajarArchivo(tablaACsv(t.columnas, t.filas), safeFilename(['neumet-asistente', new Date().toISOString().slice(0, 10)], 'csv'), 'text/csv');
}

function exportar(turno, imprimir) {
  const e = conversacion[turno];
  if (!e?.respuesta) return;
  const datos = { titulo: e.respuesta.titulo || e.titulo || 'Informe de la flota', pregunta: e.titulo || e.pregunta };
  if (!imprimir) descargarInforme(e.respuesta, datos);
  else if (!imprimirInforme(e.respuesta, datos)) {
    estadoTexto = 'El navegador bloqueó la ventana de impresión: permitir las ventanas emergentes o descargar el informe.';
    pintarEstado();
  }
}

async function deshacer(clave) {
  const [turno, i] = clave.split(':').map(Number);
  const cambio = conversacion[turno]?.respuesta?.memoria.cambios[i];
  if (!cambio || cambio.deshecho || deshaciendo) return;
  const gen = generacion;
  deshaciendo = true;
  const { error } = await db.rpc('asistente_memoria_restaurar',
    { p_cliente_id: isClienteMode() ? currentClienteId : clienteId(), p_id: cambio.id });
  deshaciendo = false;
  if (gen !== generacion) return;
  if (error) {
    const mensaje = errorMemoria(error);
    if (!mensaje) userError(error);
    estadoTexto = mensaje || 'No se pudo deshacer el cambio. Reintentar.';
  } else {
    cambio.deshecho = true;
    estadoTexto = '';
  }
  pintarTodo();
}

// `titulo` es lo que se lee en la conversación cuando el texto enviado lleva instrucciones para el modelo (reportes listos).
async function preguntar(texto, titulo = null) {
  const pregunta = String(texto ?? '').trim();
  if (!pregunta || enCurso || !puedePreguntar()) return;
  const gen = generacion;
  const historial = recortarHistorial(turnosCompletados(conversacion));
  const entrada = { pregunta, titulo, respuesta: null, fallida: false };
  conversacion.push(entrada);
  enCurso = true;
  reintento = null;
  estadoTexto = TEXTO_CONSULTANDO;
  $('asis-pregunta').value = '';
  pintarTodo();

  controlador = new AbortController();
  const corte = setTimeout(() => controlador.abort(), TIEMPO_MAXIMO_MS);
  const alPaso = paso => {
    if (gen !== generacion) return;
    estadoTexto = `${paso}…`;
    pintarEstado();
  };
  const { status, body } = await pedir({ pregunta, historial, cliente_id: clienteId() }, controlador.signal, alPaso)
    .finally(() => clearTimeout(corte));

  // Cambió el cliente mientras se esperaba: esta respuesta ya no corresponde a la pantalla (clienteCambio la descartó).
  if (gen !== generacion) return;
  enCurso = false;
  controlador = null;
  const respuesta = status === 200 ? normalizarRespuesta(body) : null;
  if (respuesta) {
    entrada.respuesta = respuesta;
    estadoTexto = '';
  } else {
    // Un 200 sin forma usable cuenta como fallo de red: se pide reintentar, como en cualquier otro error no clasificado.
    const error = mensajeError(status === 200 ? 0 : status, body && body.error);
    entrada.fallida = true;
    estadoTexto = error.texto;
    reintento = error.reintentar ? entrada : null;
  }
  pintarTodo();
  if (!$('asis-pregunta').disabled) $('asis-pregunta').focus({ preventScroll: true });
}

function reintentar() {
  if (!reintento || enCurso) return;
  const fallida = reintento;
  conversacion = conversacion.filter(e => e !== fallida);
  reintento = null;
  preguntar(fallida.pregunta, fallida.titulo);
}

// Enter envía; Shift+Enter deja el salto de línea. Enter mantenido (e.repeat) no envía otra vez.
function alTeclear(e) {
  if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
  e.preventDefault();
  if (e.repeat) return;
  preguntar($('asis-pregunta').value);
}

// Atributo del botón pulsado -> qué hace.
const CLICS = [
  ['reporte', (v, b) => preguntar(preguntaReporte(v, hoyIso()), b.textContent)],
  ['ejemplo', v => preguntar(v)],
  ['asisPreguntar', v => preguntar(v)],
  ['asisCsv', v => descargarCsv(Number(v))],
  ['asisInforme', v => exportar(Number(v), false)],
  ['asisPdf', v => exportar(Number(v), true)],
  ['asisDeshacer', v => deshacer(v)],
  ['asisVehiculo', v => runAction('verVehiculo', [Number(v)])],
  ['asisQuema', v => runAction('verStockQuema', [v])],
  ['asisReintentar', () => reintentar()],
];

function alPulsar(e) {
  const boton = e.target.closest('button');
  if (!boton) return;
  if (boton.id === 'asis-memoria') { abrirMemoria(isClienteMode() ? currentClienteId : clienteId()); return; }
  const clic = CLICS.find(([atributo]) => boton.dataset[atributo] !== undefined);
  if (clic) clic[1](boton.dataset[clic[0]], boton);
}

// Vacía la conversación y descarta lo que esté en vuelo, sin tocar el campo.
function descartarConversacion() {
  generacion++;
  if (controlador) controlador.abort();
  controlador = null;
  enCurso = false;
  conversacion = [];
  reintento = null;
  estadoTexto = '';
  pintarTodo();
}

// Lo llama ACTIONS.repClienteChange: el cliente cambió, así que lo que había en vuelo, la conversación y lo escrito ya no sirven.
export function clienteCambio() {
  descartarConversacion();
  $('asis-pregunta').value = '';
}

// Lo llama el load() de Reportes cuando el cliente que estaba elegido ya no está en el selector. Lo escrito se conserva.
export function reiniciar() {
  descartarConversacion();
}

// Lo llama el load() de Reportes cuando el cliente no cambió: ajusta lo habilitado y los textos, sin tocar el campo ni la conversación.
export function refrescar() {
  pintarTodo();
}

onLogout(() => {
  clienteCambio();
  $('rep-cliente').value = '';
});

export function init() {
  $('asis-form').addEventListener('submit', e => { e.preventDefault(); preguntar($('asis-pregunta').value); });
  $('asis-pregunta').addEventListener('keydown', alTeclear);
  $('rep-asistente').addEventListener('click', alPulsar);
}
