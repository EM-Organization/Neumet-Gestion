// Neumáticos › Stock › «Ver detalle»: datos, mediciones e historial de un neumático. Solo lectura; la RLS limita lo visible.
import { db } from '../core/supabase.js';
import { html, setHtml, joinHtml } from '../core/html.js';
import { userError } from '../core/ui.js';
import { registerActions } from '../core/actions.js';
import { TIPO_LABEL, textoNota } from '../domain/ciclo-vida.js';
import { fmtNum, fmtFecha, fmtMm } from '../domain/formato.js';
import { huellaMinima } from '../domain/desgaste.js';
import { codigoSinQuema } from '../domain/quema.js';
import { etiquetaBanda } from '../domain/recauchutado.js';
import { etiquetaCoche } from '../domain/coche.js';

const $ = id => document.getElementById(id);
let pedido = 0;

const dato = (t, v) => (v === null || v === undefined || v === '' ? '' : html`<div><dt>${t}</dt><dd>${v}</dd></div>`);

function datos(c, extra) {
  return html`<dl class="neu-datos">${joinHtml([
    dato('Número de quema', c.numero_quema || 'Sin cargar'), dato('Código', codigoSinQuema(c)), dato('Condición', extra.condicion), dato('Vida', etiquetaBanda(c.vida)),
    dato('Ubicación', extra.ubicacion), dato('Medida', c.medida), dato('DOT', c.dot),
    dato('Profundidad inicial', c.profundidad_inicial_mm === null || c.profundidad_inicial_mm === undefined ? 'Sin cargar' : fmtMm(c.profundidad_inicial_mm)),
    dato('Fecha de compra', c.fecha_compra ? fmtFecha(new Date(`${c.fecha_compra}T00:00:00`)) : ''), dato('Precio', extra.precio),
    dato('Proveedor', c.proveedor), dato('Factura', c.factura), dato('Soporte', c.soporte), dato('Km totales', extra.km), dato('Costo por km', extra.cpk),
  ])}</dl>`;
}

const nombreDe = (vehiculos, id) => {
  const v = vehiculos.get(id);
  return v ? etiquetaCoche(v.nombre) : 'Vehículo no disponible';
};

export async function abrirDetalleNeumatico(c, extra) {
  const mio = ++pedido;
  $('neu-det-titulo').textContent = [c.marca || 'Sin marca', c.modelo].filter(Boolean).join(' ');
  setHtml($('neu-det-cuerpo'), html`${datos(c, extra)}<p class="seg-sub">Cargando historial…</p>`);
  $('modal-neumatico').classList.add('show');
  const [ev, med] = await Promise.all([
    db.from('eventos_neumatico').select('vehiculo_id,tipo,notas,odometro_km,created_at').eq('neumatico_id', c.id).order('created_at', { ascending: false }).limit(100),
    c.idneumatico
      ? db.from('mediciones').select('vehiculo_id,mm1,mm2,mm3,created_at,calidad').eq('idneumatico', c.idneumatico).order('created_at', { ascending: false }).limit(50)
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (mio !== pedido) return;
  const error = ev.error || med.error;
  if (error) { setHtml($('neu-det-cuerpo'), html`${datos(c, extra)}<p class="seg-sub">${userError(error)}</p>`); return; }
  const eventos = ev.data || [];
  const mediciones = (med.data || []).filter(m => m.calidad !== 'invalidada');
  const ids = [...new Set([...eventos, ...mediciones].map(x => x.vehiculo_id).filter(Boolean))];
  const v = ids.length ? await db.from('vehiculos').select('id,nombre').in('id', ids) : { data: [] };
  if (mio !== pedido) return;
  const vehiculos = new Map((v.data || []).map(x => [x.id, x]));
  setHtml($('neu-det-cuerpo'), html`${datos(c, extra)}
    <h4>Mediciones</h4>${mediciones.length ? html`<table class="ciclo-tabla"><thead class="th-natural"><tr><th scope="col">Fecha</th><th scope="col">Vehículo</th><th scope="col" class="num">Huella mínima</th></tr></thead><tbody>${
      joinHtml(mediciones.map(m => html`<tr><td data-label="Fecha">${fmtFecha(m.created_at)}</td><td data-label="Vehículo">${m.vehiculo_id ? nombreDe(vehiculos, m.vehiculo_id) : '—'}</td><td data-label="Huella mínima" class="num">${fmtMm(huellaMinima(m))}</td></tr>`))}</tbody></table>`
    : html`<p class="seg-sub">Sin mediciones registradas.</p>`}
    <h4>Historial</h4>${eventos.length ? html`<table class="ciclo-tabla"><thead class="th-natural"><tr><th scope="col">Fecha</th><th scope="col">Movimiento</th><th scope="col">Vehículo</th><th scope="col" class="num">Odómetro</th></tr></thead><tbody>${
      joinHtml(eventos.map(e => html`<tr><td data-label="Fecha">${fmtFecha(e.created_at)}</td><td data-label="Movimiento"><span>${TIPO_LABEL[e.tipo] || e.tipo}${e.notas ? html`<span class="seg-sub">${textoNota(e.notas)}</span>` : ''}</span></td><td data-label="Vehículo">${e.vehiculo_id ? nombreDe(vehiculos, e.vehiculo_id) : '—'}</td><td data-label="Odómetro" class="num">${e.odometro_km !== null && e.odometro_km !== undefined ? `${fmtNum(e.odometro_km)} km` : '—'}</td></tr>`))}</tbody></table>`
    : html`<p class="seg-sub">Sin movimientos registrados.</p>`}`);
}

registerActions({
  neumaticoDetalleCerrar() { pedido++; $('modal-neumatico').classList.remove('show'); },
});
