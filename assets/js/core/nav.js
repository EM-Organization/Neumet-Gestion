// Navegación entre vistas: cada vista se registra con registerView(nombre, etiqueta, load, { menu }).
// `menu` = ítem del menú lateral que queda resaltado cuando la vista está abierta (por defecto, ella misma):
// el detalle de vehículo cuelga de Vehículos y la ficha de cliente cuelga de Clientes.
import { isClienteMode, panelHabilitado, esAdmin, esAdminEmpresa, onLogout } from './auth.js';
import { cerrarModalSuperior, hayModalAbierto, onAbrirModal } from './modal-a11y.js';
import { registrar, alMoverse, esEntradaDe } from '../domain/historial.js';
const NAV_LABELS={};
const LOADERS={};
const MENU={};
const SOLO_ADMIN=new Set(), SOLO_EMPRESA=new Set(), SIN_MIGAS=new Set(), VETOS={}, PANTALLAS={};
// `soloAdmin`: vista de administración (equipo Neumet); el rol cliente que la pida (menú, buscador o código) vuelve a Inicio.
// `soloEmpresa`: vista del administrador de empresa; el equipo Neumet y el usuario de sucursal vuelven a Inicio.
// `sinMigas`: la vista no muestra «Padre ›» en la barra (tiene su propio «Volver», que sabe a dónde regresar).
// `vetoA`: {vista, cuando}: si `cuando()` es verdadero, pedir esta vista abre `vista` (p. ej. Recauchutado para el usuario de sucursal).
// `pantalla`: para vistas que muestran un elemento concreto (un vehículo, un cliente), qué se guarda en el historial
// del navegador: { estado(): {id, …}|null, restaurar(estado), query(estado): '?…' }.
export function registerView(name,label,load,{menu,soloAdmin,soloEmpresa,sinMigas,vetoA,pantalla}={}){
  if(vetoA) VETOS[name]=vetoA;
  if(pantalla) PANTALLAS[name]=pantalla;
  // Defensa en profundidad: ningún loader consulta datos si la sesión no es admin/cliente (los de administración, solo admin;
  // los de empresa, solo el administrador de empresa).
  NAV_LABELS[name]=label; if(menu) MENU[name]=menu; if(soloAdmin) SOLO_ADMIN.add(name); if(soloEmpresa) SOLO_EMPRESA.add(name); if(sinMigas) SIN_MIGAS.add(name);
  const permitido=soloAdmin?esAdmin:soloEmpresa?esAdminEmpresa:panelHabilitado;
  LOADERS[name]=(...a)=>(permitido()?load(...a):undefined);
  // Devuelve el loader con el filtro: lo registran como acción las vistas que se invocan también desde un botón del DOM.
  return LOADERS[name];
}

let activa=null;
export const vistaActiva=()=>activa;
// ¿Está registrada la vista? (lo usa core/islas.js para validar el destino de ctx.navegar).
export const hayVista=v=>Object.prototype.hasOwnProperty.call(NAV_LABELS,v);
// Hooks de salida: se ejecutan al cambiar de una vista a OTRA (no al recargar la misma), con (anterior, nueva).
// Las islas (core/islas.js) se desmontan aquí, sin que nav.js sepa nada de ellas.
const SALIDA_HOOKS=[];
export function onSalirVista(fn){ SALIDA_HOOKS.push(fn); }
// Hooks de entrada: se ejecutan en cada switchView (también al recargar la misma vista), ya con el título puesto y antes del loader.
// Los usan el selector de sucursal (qué vistas lo muestran) y las pestañas de Neumáticos (migas iguales en ambas).
const ENTRADA_HOOKS=[];
export function onEntrarVista(fn){ ENTRADA_HOOKS.push(fn); }
export const etiquetaVista=v=>NAV_LABELS[v]||v;
// Recarga la vista activa (p. ej. al cambiar el selector de sucursal).
export function reloadActiveView(){ if(activa&&LOADERS[activa]) LOADERS[activa](); }

// Título de la barra superior: "Padre › Actual". `padre` = nombre de una vista (enlaza a ella) o null.
export function setTitulo(actual,padre=null){
  const p=document.getElementById('breadcrumb-parent'), sep=document.getElementById('breadcrumb-sep');
  if(p){ p.hidden=!padre; if(padre){ p.textContent=NAV_LABELS[padre]||padre; p.dataset.args=JSON.stringify([padre]); } }
  if(sep) sep.hidden=!padre;
  document.getElementById('breadcrumb-current').textContent=actual;
  document.title=`${actual} · NEUMET`;
}

// ── Historial del navegador (domain/historial.js) ──
// `usuario` null = todavía sin sesión: no se toca el historial. `actual` = entrada del panel que está en pantalla.
let usuario=null, actual=null;
// Secciones que se abren solas desde su dirección. Las que necesitan un vehículo o un cliente llevan la suya (PANTALLAS).
export const VISTAS_CON_URL=new Set(['trabajos','inspecciones','inspeccionados','vehiculos','stock','recauchutado','alertas','calidad','reportes','sucursales','empresa-usuarios','empresa-umbrales','dispositivos','mediciones','clientes','flota']);
// Vista pedida por la dirección, o null. switchView sigue aplicando los permisos de cada rol.
// Nombres cortos que la gente escribe a mano.
const ALIAS_DE_VISTA={usuarios:'empresa-usuarios',umbrales:'empresa-umbrales',neumaticos:'stock'};
export function vistaDeUrl(){
  const pedida=new URLSearchParams(location.search).get('vista');
  const v=Object.hasOwn(ALIAS_DE_VISTA,pedida)?ALIAS_DE_VISTA[pedida]:pedida;
  return VISTAS_CON_URL.has(v)?v:null;
}
// En iframes con srcdoc (smoke) el historial rechaza una URL distinta a about:srcdoc: ahí se guarda solo el estado.
function escribirHistorial(modo,entrada){
  actual=entrada;
  const query=PANTALLAS[entrada.vista]?.query?.(entrada.estado)||(VISTAS_CON_URL.has(entrada.vista)?`?vista=${entrada.vista}`:'');
  const url=location.protocol==='about:'?undefined:`${location.pathname}${query}`;
  history[modo==='nueva'?'pushState':'replaceState'](entrada,'',url);
}
function anotar(vista,reemplazar){
  if(usuario===null) return;
  const guardada=esEntradaDe(history.state,usuario)?history.state.n:0;
  const r=registrar(actual,usuario,vista,PANTALLAS[vista]?.estado(),{reemplazar,n:guardada});
  escribirHistorial(r.modo,r.entrada);
}
// La vista activa cambió algo que se recuerda (la rueda elegida): se actualiza su entrada, sin agregar otra.
export function actualizarPantalla(){ if(actual&&activa===actual.vista) anotar(activa,true); }
function restaurar(entrada){
  if(entrada.estado) PANTALLAS[entrada.vista]?.restaurar(entrada.estado);
}
// Al entrar al panel. Si la página se recargó, vuelve a la pantalla en la que estaba y devuelve true.
export function iniciarHistorial(idUsuario){
  usuario=idUsuario; actual=null;
  const previa=history.state;
  if(!esEntradaDe(previa,usuario)) return false;
  restaurar(previa);
  switchView(previa.vista);
  return true;
}
function alCambiarHistorial(){
  if(usuario===null||!actual||!panelHabilitado()) return;
  const destino=history.state;
  // Entrada ajena al panel (un ancla como «Saltar al contenido», o de otra sesión): pasa a repetir la pantalla actual.
  if(!esEntradaDe(destino,usuario)){ escribirHistorial('reemplazar',{...actual,n:actual.n+1}); return; }
  const paso=alMoverse(actual,destino,hayModalAbierto());
  if(paso.accion==='modal'){ history.go(paso.delta); cerrarModalSuperior(); return; }
  if(paso.accion==='saltar'){ actual=destino; history.go(paso.delta); return; }
  if(paso.accion==='mostrar'){ actual=destino; closeSidebar(); restaurar(destino); switchView(destino.vista,{desdeHistorial:true}); }
}
// En la primera pantalla «atrás» saldría del panel con la ventana abierta: se agrega una entrada igual que lo ataja.
function alAbrirModal(){
  if(actual&&actual.n===0&&history.state?.n===0) escribirHistorial('nueva',{...actual,n:1});
}

// `reemplazar`: redirección (la pantalla pedida no se puede mostrar): no deja una entrada a la que volver.
export function switchView(v,{reemplazar=false,desdeHistorial=false}={}){
  if(!panelHabilitado()) return;
  const pedida=v;
  if((SOLO_ADMIN.has(v)&&isClienteMode())||(SOLO_EMPRESA.has(v)&&!esAdminEmpresa())) v='inicio';
  // Una vista que ya no existe (p. ej. un botón o enlace viejo a una vista retirada) vuelve a Inicio en lugar de dejar la pantalla en blanco.
  // Las islas registran su vista pero crean el `div#view-<nombre>` al montar, por eso se exige que no esté registrada ni en el DOM.
  if(!hayVista(v)&&!document.getElementById(`view-${v}`)) v='inicio';
  if(VETOS[v]&&VETOS[v].cuando()) v=VETOS[v].vista;
  const anterior=activa;
  activa=v;
  if(anterior&&anterior!==v) SALIDA_HOOKS.forEach(fn=>fn(anterior,v));
  const item=MENU[v]||v;
  document.querySelectorAll('.nav-item[data-view]').forEach(n=>{
    const on=n.dataset.view===item;
    n.classList.toggle('active',on);
    if(on) n.setAttribute('aria-current','page'); else n.removeAttribute('aria-current');
  });
  document.querySelectorAll('.view').forEach(vw=>vw.classList.toggle('active',vw.id===`view-${v}`));
  const main=document.getElementById('contenido');
  if(main) main.dataset.vista=v;
  setTitulo(NAV_LABELS[v]||v, MENU[v]&&MENU[v]!==v&&!SIN_MIGAS.has(v)?MENU[v]:null);
  // Antes del loader: si este redirige, reemplaza esta entrada.
  if(!desdeHistorial||v!==pedida) anotar(v,reemplazar||desdeHistorial);
  ENTRADA_HOOKS.forEach(fn=>fn(v));
  if(LOADERS[v]) LOADERS[v]();
}

const menuToggle=document.getElementById('menu-toggle');
const sidebarEl=document.querySelector('.sidebar');
const overlayEl=document.getElementById('sidebar-overlay');
function setSidebar(open){
  sidebarEl.classList.toggle('open',open); overlayEl.classList.toggle('show',open);
  menuToggle.setAttribute('aria-expanded',String(open));
  menuToggle.setAttribute('aria-label',open?'Cerrar menú':'Abrir menú');
}
function closeSidebar(){ setSidebar(false); }

export function initNav(){
  window.addEventListener('popstate',alCambiarHistorial);
  onAbrirModal(alAbrirModal);
  // Al cerrar sesión la próxima entrada empieza en Inicio y «atrás» no restaura pantallas de la sesión anterior.
  onLogout(()=>{
    usuario=null; actual=null;
    history.replaceState(null,'',location.protocol==='about:'?undefined:location.pathname);
  });
  menuToggle.addEventListener('click',()=>setSidebar(!sidebarEl.classList.contains('open')));
  document.addEventListener('keydown',e=>{ if(e.key==='Escape'&&sidebarEl.classList.contains('open')){ closeSidebar(); menuToggle.focus(); } });
  overlayEl.addEventListener('click', closeSidebar);
  document.querySelectorAll('.nav-item[data-view]').forEach(el=>{
    el.addEventListener('click',()=>{ switchView(el.dataset.view); closeSidebar(); });
  });
}
