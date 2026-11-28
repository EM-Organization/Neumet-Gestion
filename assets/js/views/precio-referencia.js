// Precio de referencia de un neumático nuevo (docs/23 RN-23), en Reportes: lo fija el perfil global de la empresa y lo
// usa el reporte del período para el ahorro por recauchutado. La base decide quién escribe (precio_referencia_fijar).
import { db } from '../core/supabase.js';
import { html, setHtml, joinHtml } from '../core/html.js';
import { userError, showToast } from '../core/ui.js';
import { esAdminEmpresa, currentClienteId, onLogout } from '../core/auth.js';
import { parseMonto, opcionesMoneda, monedaInicial } from '../domain/costos.js';

const $ = id => document.getElementById(id);
const error = texto => { const el = $('rep-precio-error'); el.textContent = texto || ''; el.classList.toggle('show', !!texto); };
let generacion = 0;
let guardando = false;

function pintar(monto, moneda) {
  const valor = monedaInicial(moneda);
  setHtml($('rep-precio-moneda'), joinHtml(opcionesMoneda(valor).map(m => html`<option value="${m}">${m}</option>`)));
  $('rep-precio-moneda').value = valor;
  $('rep-precio-monto').value = monto === null || monto === undefined ? '' : String(monto).replace('.', ',');
}

export async function cargar() {
  const ver = esAdminEmpresa();
  $('rep-precio-card').hidden = !ver;
  if (!ver) return;
  const gen = ++generacion;
  error('');
  const [precio, cliente] = await Promise.all([
    db.from('precios_referencia').select('monto,moneda').eq('cliente_id', currentClienteId).maybeSingle(),
    db.from('clientes').select('moneda_default').eq('id', currentClienteId).maybeSingle(),
  ]);
  if (gen !== generacion) return;
  const fallo = precio.error || cliente.error;
  if (fallo) { userError(fallo); error('No se pudo cargar el precio de referencia. Actualizar para reintentar.'); return; }
  pintar(precio.data?.monto, precio.data?.moneda || cliente.data?.moneda_default);
}

async function guardar() {
  if (guardando) return;
  const texto = $('rep-precio-monto').value.trim();
  let monto = null; // vacío: se quita el precio
  if (texto) {
    const m = parseMonto(texto);
    if (!m.ok) { error(m.error); $('rep-precio-monto').focus(); return; }
    monto = m.valor;
  }
  error('');
  guardando = true;
  $('rep-precio-guardar').disabled = true;
  const gen = generacion;
  const { error: fallo } = await db.rpc('precio_referencia_fijar',
    { p_cliente_id: currentClienteId, p_monto: monto, p_moneda: $('rep-precio-moneda').value });
  guardando = false;
  $('rep-precio-guardar').disabled = false;
  if (gen !== generacion) return;
  if (fallo) {
    if (fallo.code !== '23514') userError(fallo);
    error(fallo.code === '23514' ? 'El monto no es válido.' : 'No se pudo guardar. Reintentar.');
    return;
  }
  showToast(monto === null ? 'Precio de referencia quitado' : 'Precio de referencia guardado');
}

onLogout(() => { generacion++; $('rep-precio-card').hidden = true; $('rep-precio-monto').value = ''; error(''); });

export function init() {
  $('rep-precio-form').addEventListener('submit', e => { e.preventDefault(); guardar(); });
}
