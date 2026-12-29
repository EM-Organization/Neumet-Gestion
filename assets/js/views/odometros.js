// «Cargar odómetros»: todos los vehículos en una lista; escribir los km, Enter guarda y pasa al siguiente.
// Guarda con vehiculo_registrar_odometro, que autoriza en la base.
import { db } from '../core/supabase.js';
import { html, setHtml, joinHtml } from '../core/html.js';
import { userError } from '../core/ui.js';
import { isClienteMode, currentClienteId } from '../core/auth.js';
import { registerActions } from '../core/actions.js';
import { contextoListo, filtrarConsulta } from '../core/seccional.js';
import { validarLectura, filtrarYOrdenar } from '../domain/odometros.js';
import { etiquetaCoche } from '../domain/coche.js';
import { fmtNum, fmtFecha, plural } from '../domain/formato.js';

const $ = id => document.getElementById(id);
let vehiculos = [];
let guardados = 0;
const porConfirmar = new Map(); // id -> texto ya advertido

const anterior = v => (v.odometro_km === null || v.odometro_km === undefined ? 'Sin registrar'
  : `${fmtNum(v.odometro_km)} km${v.odometro_actualizado_at ? ` al ${fmtFecha(v.odometro_actualizado_at)}` : ''}`);

function pintar() {
  const lista = filtrarYOrdenar(vehiculos, $('odo-buscar').value);
  setHtml($('odo-lista'), lista.length ? joinHtml(lista.map(v => html`<li class="odo-fila" data-vehiculo="${v.id}">
      <label for="odo-${v.id}"><span>${etiquetaCoche(v.nombre)}</span> <span class="odo-matricula">${v.patente || ''}</span> <span class="seg-sub" data-anterior>${anterior(v)}</span></label>
      <input type="text" inputmode="numeric" id="odo-${v.id}" autocomplete="off" placeholder="km"/>
      <span class="odo-estado" role="status"></span></li>`))
    : html`<li class="seg-sub">Ningún vehículo coincide.</li>`);
}

async function guardar(input) {
  const fila = input.closest('[data-vehiculo]');
  const v = vehiculos.find(x => String(x.id) === fila.dataset.vehiculo);
  const estado = fila.querySelector('.odo-estado');
  if (!v || !input.value.trim() || input.disabled) return false;
  const r = validarLectura(v.odometro_km, input.value, porConfirmar.get(v.id) === input.value);
  if (!r.ok) {
    if (r.confirmar) porConfirmar.set(v.id, input.value);
    estado.textContent = r.error;
    return false;
  }
  input.disabled = true;
  estado.textContent = 'Guardando…';
  const { error } = await db.rpc('vehiculo_registrar_odometro', { p_vehiculo_id: v.id, p_odometro_km: r.valor });
  input.disabled = false;
  if (error) { estado.textContent = userError(error); return false; }
  porConfirmar.delete(v.id);
  v.odometro_km = r.valor;
  v.odometro_actualizado_at = new Date().toISOString();
  input.value = '';
  fila.querySelector('[data-anterior]').textContent = anterior(v);
  estado.textContent = '✓ Guardado';
  guardados++;
  $('odo-resumen').textContent = plural(guardados, 'guardado', 'guardados');
  return true;
}

registerActions({
  async odometrosAbrir() {
    if (!isClienteMode()) return;
    guardados = 0; porConfirmar.clear(); vehiculos = [];
    $('odo-buscar').value = ''; $('odo-resumen').textContent = '';
    setHtml($('odo-lista'), html`<li class="seg-sub">Cargando…</li>`);
    $('modal-odometros').classList.add('show');
    await contextoListo();
    const { data, error } = await filtrarConsulta(db.from('vehiculos')
      .select('id,nombre,patente,odometro_km,odometro_actualizado_at,activo').eq('cliente_id', currentClienteId).order('nombre'));
    if (error) { setHtml($('odo-lista'), html`<li class="seg-sub">${userError(error)}</li>`); return; }
    vehiculos = (data || []).filter(v => v.activo !== false);
    pintar();
    $('odo-buscar').focus();
  },
  odometrosCerrar() { $('modal-odometros').classList.remove('show'); },
});

export function init() {
  $('odo-buscar').addEventListener('input', pintar);
  $('odo-lista').addEventListener('keydown', async e => {
    if (e.key !== 'Enter' || !(e.target instanceof HTMLInputElement)) return;
    e.preventDefault();
    const fila = e.target.closest('[data-vehiculo]');
    if (await guardar(e.target)) fila.nextElementSibling?.querySelector('input')?.focus();
  });
  // Desde el buscador, Enter lleva al primer coche que coincide.
  $('odo-buscar').addEventListener('keydown', e => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    $('odo-lista').querySelector('input')?.focus();
  });
}
