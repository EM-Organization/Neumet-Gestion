import { db } from '../core/supabase.js';
import { html, setHtml, joinHtml } from '../core/html.js';
import { showToast, setStatus, userError } from '../core/ui.js';
import { enSucursal, AYUDA_TODAS_SUCURSALES } from '../domain/seccional.js';
import { chip, chipEstado, estadoVacio, estadoError, estadoCarga } from '../core/componentes.js';
import { isClienteMode, currentClienteId, esAdminEmpresa } from '../core/auth.js';
import { registerView, actualizarPantalla } from '../core/nav.js';
import { ACTIONS, registerActions } from '../core/actions.js';
import { contextoListo, filtrarConsulta, filtrarFilas, listaSucursales, sucursalSeleccionada, refrescarSucursales, hayFiltroSeccional, nombreSucursal } from '../core/seccional.js';
import { fetchAll, PAGE_SIZE } from '../domain/reportes.js';
import { agruparVehiculos, estadoRank } from '../domain/flota.js';
import { buscarVehiculos, coincidenciaExacta } from '../domain/vehiculo-busqueda.js';
import { fmtNum, plural } from '../domain/formato.js';
import { etiquetaCoche } from '../domain/coche.js';
import { validarVehiculoNuevo, mensajeErrorGestion } from '../domain/sucursales.js';
import { OTRA_DISTRIBUCION, textoRuedas } from '../domain/distribucion.js';
import { pintarDistribucion, valorDistribucion, marcarDistribucion } from '../core/distribucion-tarjetas.js';
import { abrirDetalle } from './vehiculo-detalle.js';
import { ESTADOS } from '../domain/estado-desgaste.js';

const $=id=>document.getElementById(id);
let vehiculos=[], resumenes=new Map(), resumenesListos=false, estadoPendiente=false, cargaFallida=false;
// Solo lectura para el equipo Neumet (docs/17 PR 9). El administrador de la empresa agrega vehículos desde aquí (RPC
// vehiculo_crear; la base rechaza al resto) y los mueve entre sucursales en Sucursales (menú Empresa).

// Sin búsqueda, la lista espera el estado de los neumáticos (consulta pesada) para ordenar por urgencia.
// Con búsqueda, pinta en cuanto llegan las filas: el estado se agrega cuando llega, sin reordenar.
let cargaId=0, sucursalCargada='';
export async function loadVehiculos(){
  const mi=++cargaId;
  setStatus(true);
  await contextoListo();
  if(mi!==cargaId) return;
  const sel=hayFiltroSeccional()?sucursalSeleccionada():'';
  if(sel!==sucursalCargada&&isClienteMode()){
    sucursalCargada=sel;
    document.getElementById('veh-contador').textContent='Cargando…';
    setHtml(document.getElementById('veh-lista'), html`<li>${estadoCarga()}</li>`);
  }
  const {rows,error}=await fetchAll((from,to)=>{
    let q=filtrarConsulta(db.from('vehiculos')
      .select('id,nombre,patente,numero,tipo_ruedas,distribucion,activo,cliente_id,sucursal_id,fecha_compra,ultimo_servicio,notas,clientes(nombre)')
      .order('nombre').order('id').range(from,to));
    if(isClienteMode()) q=q.eq('cliente_id',currentClienteId);
    return q;
  },{pageSize:PAGE_SIZE,max:50000});
  if(mi!==cargaId) return;
  // Llegar aquí implica carga vigente (la guarda de arriba). Un error deja de esperar el estado: si no, «Cargando…» quedaría pegado
  // al buscar sin texto, porque una carga anterior (A) seguía con estadoPendiente=true.
  if(error){
    estadoPendiente=false; cargaFallida=true; setStatus(false); console.error(error);
    document.getElementById('veh-contador').textContent='';
    setHtml(document.getElementById('veh-lista'), estadoError('','loadVehiculos')); return;
  }
  vehiculos=rows; cargaFallida=false;
  resumenes=new Map(); resumenesListos=false; estadoPendiente=isClienteMode();
  setStatus(true);
  const filterSel=document.getElementById('filter-cliente-veh');
  const clientSet=new Map();
  vehiculos.forEach(v=>{ if(v.clientes) clientSet.set(v.cliente_id, v.clientes.nombre); });
  const elegido=clientePendiente??filterSel.value; // repintar las opciones no debe perder el filtro elegido
  clientePendiente=null;
  setHtml(filterSel, joinHtml([html`<option value="">Todos los clientes</option>`, [...clientSet.entries()].map(([id,n])=>html`<option value="${id}">${n}</option>`)]));
  filterSel.value=elegido&&clientSet.has(Number(elegido))?String(elegido):'';
  renderVehiculos();
  if(isClienteMode()){
    const est=await fetchAll((from,to)=>db.from('v_estado_neumaticos').select('*').order('vehiculo_id').order('posicion').range(from,to),{pageSize:PAGE_SIZE,max:20000});
    if(mi!==cargaId) return;
    estadoPendiente=false;
    if(est.error){ renderVehiculos(); return; } // sin estado se muestra la lista por nombre, sin chips
    resumenes=new Map(agruparVehiculos(filtrarFilas(est.rows)).map(g=>[g.vehiculo_id,g]));
    resumenesListos=true;
    renderVehiculos();
  }
}

// Con neumáticos en límite o mayor desgaste, un chip por estado con su cantidad (como en el detalle); si no, el estado del vehículo.
function chipsVehiculo(g){
  if(!g) return resumenesListos?chip('gray','Sin neumáticos','–'):'';
  const p=[];
  if(g.n_desgaste_limite) p.push(chip('red',`${fmtNum(g.n_desgaste_limite)} ${ESTADOS.limite.texto}`,ESTADOS.limite.simbolo));
  if(g.n_mayor_desgaste) p.push(chip('orange',`${fmtNum(g.n_mayor_desgaste)} ${ESTADOS.mayor.texto}`,ESTADOS.mayor.simbolo));
  return p.length?joinHtml(p):chipEstado(g.semaforo);
}

// Cliente: lista compacta de resultados (solo lectura) con chip de estado; click abre el detalle.
function renderLista(){
  const lista=document.getElementById('veh-lista');
  const q=document.getElementById('search-vehiculos').value;
  // Tras un error, buscar o borrar la búsqueda no debe pintar las filas de una carga anterior ni quitar el botón Reintentar.
  if(cargaFallida){ document.getElementById('veh-contador').textContent=''; setHtml(lista, estadoError('','loadVehiculos')); return; }
  // El orden por urgencia depende del estado de los neumáticos: sin búsqueda no se pinta antes de tenerlo (evita el reordenamiento al llegar).
  // Mientras espera, el contador dice «Cargando…» y no un total de una carga anterior.
  if(estadoPendiente&&!q.trim()){ document.getElementById('veh-contador').textContent='Cargando…'; setHtml(lista, html`<li>${estadoCarga()}</li>`); return; }
  const activos=vehiculos.filter(v=>v.activo!==false);
  let res=buscarVehiculos(activos,q);
  // El filtro por estado necesita el estado cargado; mientras tanto no oculta nada.
  const estado=document.getElementById('filter-estado-veh').value;
  if(estado&&resumenesListos) res=res.filter(v=>(resumenes.get(v.id)?.semaforo||'sinNeumaticos')===estado);
  // Sin búsqueda: los más urgentes primero.
  const porNumero=document.getElementById('veh-orden').value==='numero';
  if(porNumero) res=[...res].sort((a,b)=>String(a.nombre).localeCompare(String(b.nombre),'es',{numeric:true}));
  else if(!q.trim()) res=res.sort((a,b)=>{ const ga=resumenes.get(a.id), gb=resumenes.get(b.id); return (ga?activosOrden(ga):9)-(gb?activosOrden(gb):9) || String(a.nombre).localeCompare(String(b.nombre),'es'); });
  document.getElementById('veh-contador').textContent=activos.length?(q.trim()||estado?`${plural(res.length,'coincidencia','coincidencias')} de ${activos.length}`:plural(activos.length,'vehículo','vehículos')):'';
  if(!res.length){
    setHtml(lista, html`<li>${activos.length
      ?estadoVacio('Ningún vehículo coincide',estado?'Elegir «Todos los estados» o revisar la búsqueda.':'Revisar la matrícula o el número de coche.')
      :hayFiltroSeccional()?estadoVacio(enSucursal('Sin vehículos',nombreSucursal(sucursalSeleccionada())),AYUDA_TODAS_SUCURSALES)
      :estadoVacio('Sin vehículos registrados')}</li>`);
    return;
  }
  setHtml(lista, joinHtml(res.map(v=>{
    const suc=hayFiltroSeccional()?'':nombreSucursal(v.sucursal_id);
    return html`<li><button type="button" class="veh-fila" data-action="verVehiculoDetalle" data-args="${JSON.stringify([v.id])}">
      <span class="veh-fila-main"><span class="veh-fila-nombre">${etiquetaCoche(v.nombre)}</span>
        <span class="veh-fila-meta">${v.patente||'Sin matrícula'}</span></span>
      ${suc?html`<span class="veh-fila-sucursal">${suc}</span>`:''}
      <span class="veh-fila-estado">${chipsVehiculo(resumenes.get(v.id))}</span></button></li>`;
  })));
}
const activosOrden=g=>estadoRank(g.semaforo);

function renderVehiculos(){
  const cli=isClienteMode();
  document.getElementById('filter-cliente-veh').style.display=cli?'none':'';
  if(cli){ renderLista(); return; }
  const q=document.getElementById('search-vehiculos').value;
  const cid=document.getElementById('filter-cliente-veh').value;
  const tbody=document.getElementById('tbody-vehiculos');
  let filtered=buscarVehiculos(vehiculos,q).filter(v=>!cid||String(v.cliente_id)===cid);
  if(!filtered.length){
    setHtml(tbody, html`<tr><td colspan="7"><div class="empty-state"><div class="empty-title">Sin resultados</div><div class="empty-sub">Cambiar la búsqueda o el filtro</div></div></td></tr>`);
    return;
  }
  setHtml(tbody, joinHtml(filtered.map(v=>{
    const clientNom=v.clientes?v.clientes.nombre:'—';
    // Lo normal (activo) va en texto; el chip queda para la excepción.
    const estadoBadge=v.activo?'Activo':chip('gray','Inactivo','–');
    return html`<tr class="veh-fila-tabla" data-vid="${v.id}">
      <td><div class="name-cell">${etiquetaCoche(v.nombre)}</div></td>
      <td class="mono-cell">${v.patente?v.patente:'—'}</td>
      <td>${clientNom}</td>
      <td>${textoRuedas(v)}</td>
      <td>${estadoBadge}</td>
      <td class="id-cell">#${v.id}</td>
      <td><div class="actions">
        <button type="button" class="btn" data-va="detalle" data-vid="${v.id}" aria-label="Detalle de ${etiquetaCoche(v.nombre)}">Detalle</button>
        <button type="button" class="btn" data-va="ciclo" data-vid="${v.id}" title="Odómetro y ciclo de vida" aria-label="Ciclo de vida de ${etiquetaCoche(v.nombre)}">Ciclo de vida</button>
      </div></td>
    </tr>`;
  })));
  tbody.querySelectorAll('button[data-va]').forEach(btn=>{
    btn.addEventListener('click',()=>{
      const id=parseInt(btn.dataset.vid);
      if(btn.dataset.va==='detalle') abrirDetalle(id);
      else if(btn.dataset.va==='ciclo') ACTIONS.openCicloVida(id);
    });
  });
  // Toda la fila abre el detalle; los botones de la fila siguen haciendo lo suyo (y son el camino con teclado).
  tbody.querySelectorAll('tr[data-vid]').forEach(tr=>{
    tr.addEventListener('click',e=>{ if(!e.target.closest('button')) abrirDetalle(Number(tr.dataset.vid)); });
  });
}

const errNuevo=msg=>{ $('veh-nuevo-error').textContent=msg||''; };
// El tipo de ruedas solo se pide para «Otra»: con una distribución del catálogo la base lo deriva.
const mostrarTipoRuedas=()=>{ $('veh-nuevo-tipo-campo').hidden=valorDistribucion($('veh-nuevo-distribucion'))!==OTRA_DISTRIBUCION; };

registerActions({
  vehiculoAgregarAbrir(){
    if(!esAdminEmpresa()) return;
    ['veh-nuevo-numero','veh-nuevo-patente'].forEach(id=>{ $(id).value=''; });
    // Sin distribución preseleccionada: elegirla es obligatorio, y un valor por defecto llevaría a medir el neumático equivocado.
    marcarDistribucion($('veh-nuevo-distribucion'),''); $('veh-nuevo-ruedas').value='10'; mostrarTipoRuedas();
    $('veh-nuevo-cargar').checked=true; // lo habitual es cargar los neumáticos al crear el vehículo
    errNuevo('');
    // Sucursal por defecto: la que está elegida en la barra superior (si hay una).
    setHtml($('veh-nuevo-sucursal'), joinHtml([html`<option value="">Sin sucursal</option>`,
      listaSucursales().map(s=>html`<option value="${s.id}">${s.nombre}</option>`)]));
    $('veh-nuevo-sucursal').value=sucursalSeleccionada();
    $('modal-veh-nuevo').classList.add('show');
  },
  vehiculoAgregarCerrar(){ $('modal-veh-nuevo').classList.remove('show'); },
  async vehiculoAgregarGuardar(){
    if(!esAdminEmpresa()) return; // defensa en profundidad: el botón no se ofrece y la RPC rechaza igual
    const r=validarVehiculoNuevo({ numero:$('veh-nuevo-numero').value, patente:$('veh-nuevo-patente').value,
      distribucion:valorDistribucion($('veh-nuevo-distribucion')), tipoRuedas:$('veh-nuevo-ruedas').value, sucursalId:$('veh-nuevo-sucursal').value });
    if(!r.ok){ errNuevo(r.error); return; }
    const btn=$('veh-nuevo-guardar'), txt=btn.textContent;
    if(btn.disabled) return; // Enter repetido mientras se guarda: sin doble alta
    btn.disabled=true; btn.textContent='Guardando…';
    try{
      const {data,error}=await db.rpc('vehiculo_crear',r.args);
      if(error){
        const m=mensajeErrorGestion(error);
        if(m.startsWith('No se pudo')) userError(error);
        errNuevo(m); showToast(m,true);
        return;
      }
      const cargar=$('veh-nuevo-cargar').checked;
      ACTIONS.vehiculoAgregarCerrar();
      showToast('Vehículo agregado');
      await Promise.all([loadVehiculos(),refrescarSucursales()]);
      // «Cargar neumáticos ahora»: el vehículo nuevo no tiene neumáticos; el detalle ofrece cargarlos.
      if(cargar&&data&&data.id) abrirDetalle(Number(data.id));
    } finally { btn.disabled=false; btn.textContent=txt; }
  },
});

ACTIONS.loadVehiculos=loadVehiculos;
export const load=loadVehiculos;

// Filtros y orden viajan en la dirección y sobreviven a la recarga y a «atrás». La búsqueda puede ser una matrícula: se
// recuerda solo en el historial del navegador, nunca en la dirección.
let clientePendiente=null; // filtro de cliente a aplicar cuando la carga traiga las opciones
const FILTROS={estado:'filter-estado-veh', orden:'veh-orden'};
const pantalla={
  estado:()=>({ q:$('search-vehiculos').value, estado:$(FILTROS.estado).value, orden:$(FILTROS.orden).value, cliente:clientePendiente??$('filter-cliente-veh').value }),
  query:e=>{
    const p=new URLSearchParams({vista:'vehiculos'});
    for(const k of ['estado','orden','cliente']) if(e?.[k]) p.set(k,e[k]);
    return `?${p}`;
  },
  restaurar:e=>{
    $('search-vehiculos').value=e.q||'';
    for(const [k,id] of Object.entries(FILTROS)){ $(id).value=e[k]||''; if($(id).selectedIndex<0) $(id).value=''; }
    clientePendiente=e.cliente||'';
  },
};
const alFiltrar=()=>{ renderVehiculos(); actualizarPantalla(); };
registerView('vehiculos','Vehículos',loadVehiculos,{pantalla});

// Lista de vehículos (la usa el modal de ciclo de vida)
export function getVehiculos(){ return vehiculos; }

export function init(){
  // Enlace con filtros: se aplican antes de la primera carga.
  const params=new URLSearchParams(location.search);
  if(params.get('vista')==='vehiculos') pantalla.restaurar({estado:params.get('estado'),orden:params.get('orden'),cliente:params.get('cliente')});
  const inp=document.getElementById('search-vehiculos');
  inp.addEventListener('input',alFiltrar);
  // Enter: abre directo si hay una sola coincidencia exacta (o una sola coincidencia a secas).
  inp.addEventListener('keydown',e=>{
    if(e.key!=='Enter') return;
    const base=isClienteMode()?vehiculos.filter(v=>v.activo!==false):vehiculos;
    const v=coincidenciaExacta(base,inp.value)||(inp.value.trim()&&buscarVehiculos(base,inp.value).length===1?buscarVehiculos(base,inp.value)[0]:null);
    if(v){ e.preventDefault(); abrirDetalle(v.id); }
  });
  document.getElementById('filter-cliente-veh').addEventListener('change',alFiltrar);
  document.getElementById('filter-estado-veh').addEventListener('change',alFiltrar);
  document.getElementById('veh-orden').addEventListener('change',alFiltrar);
  // Las tarjetas son radios: el catálogo es fijo, así que se pintan una sola vez.
  pintarDistribucion($('veh-nuevo-distribucion'));
  $('veh-nuevo-distribucion').addEventListener('change',()=>{ mostrarTipoRuedas(); errNuevo(''); });
  // Enter sobre una tarjeta guarda, como en los campos de texto. Se anula el envío implícito del radio y el repetido del teclado no guarda.
  $('veh-nuevo-distribucion').addEventListener('keydown',e=>{
    if(e.key!=='Enter') return;
    e.preventDefault();
    if(!e.repeat) ACTIONS.vehiculoAgregarGuardar();
  });
  // Enter en cualquier campo de texto del alta guarda (sin buscar el botón).
  $('veh-nuevo-body').addEventListener('keydown',e=>{
    if(e.key==='Enter'&&e.target.tagName==='INPUT'&&e.target.type==='text'){ e.preventDefault(); ACTIONS.vehiculoAgregarGuardar(); }
  });
}
