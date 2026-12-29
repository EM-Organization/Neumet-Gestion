import { db } from '../core/supabase.js';
import { html, setHtml, joinHtml } from '../core/html.js';
import { showToast, setStatus, userError, confirmDialog } from '../core/ui.js';
import { registerView } from '../core/nav.js';
import { ACTIONS } from '../core/actions.js';
import { estadoVacio, filaEstado } from '../core/componentes.js';
import { renderBalanceChart } from './balance-chart.js';
import { fmtNum, plural } from '../domain/formato.js';
import { unirPrecios, precioDeEntrada, mensajeErrorPrecio } from '../domain/balance.js';

let gastos=[], gastoModalMode='create', gastoActiveId=null;
let balanceClients=[];

const fmt=n=>new Intl.NumberFormat('es-AR',{style:'currency',currency:'ARS',minimumFractionDigits:0,maximumFractionDigits:0}).format(n);

export async function loadBalance(){
  
  // El precio mensual no se pide a `clientes` (C2 lo oculta a authenticated): llega por la RPC solo del equipo Neumet.
  const [{data:cData},{data:pData,error:pErr},{data:gData}]=await Promise.all([
    db.from('clientes').select('id,nombre,created_at').order('nombre'),
    db.rpc('cliente_precios_mensuales'),
    db.from('gastos').select('*').order('created_at',{ascending:false})
  ]);
  if(pErr){ setStatus(false); showToast(mensajeErrorPrecio(pErr,'cargar'),true); return; }
  setStatus(true);
  balanceClients=unirPrecios(cData,pData);
  gastos=gData||[];
  renderBalance();
}

function renderBalance(){
  const totalIngresos=balanceClients.reduce((s,c)=>s+parseFloat(c.precio_mensual||0),0);
  const gastosActivos=gastos.filter(g=>g.activo&&g.recurrente);
  const totalGastos=gastosActivos.reduce((s,g)=>s+parseFloat(g.monto||0),0);
  const resultado=totalIngresos-totalGastos;
  const margen=totalIngresos>0?((resultado/totalIngresos)*100):0;

  // KPIs
  document.getElementById('kpi-ingresos').textContent=fmt(totalIngresos);
  document.getElementById('kpi-ingresos-sub').textContent=plural(balanceClients.filter(c=>parseFloat(c.precio_mensual||0)>0).length,'cliente con precio','clientes con precio');
  document.getElementById('kpi-gastos').textContent=fmt(totalGastos);
  document.getElementById('kpi-gastos-sub').textContent=plural(gastosActivos.length,'recurrente activo','recurrentes activos');
  const resEl=document.getElementById('kpi-resultado');
  resEl.textContent=fmt(resultado);
  resEl.classList.toggle('negative',resultado<0);
  const margenEl=document.getElementById('kpi-margen');
  margenEl.textContent=totalIngresos>0?fmtNum(margen,1)+'%':'—';
  margenEl.classList.toggle('negative',margen<0);

  // Tabla ingresos
  const tbody1=document.getElementById('tbody-ingresos');
  if(!balanceClients.length){
    setHtml(tbody1, filaEstado(2, estadoVacio('Sin clientes registrados')));
  } else {
    setHtml(tbody1, joinHtml(balanceClients.map(c=>html`
      <tr>
        <td>${c.nombre}</td>
        <td class="num">
          <input class="precio-input" type="number" min="0" step="1"
            value="${parseFloat(c.precio_mensual||0).toFixed(0)}"
            data-cid="${c.id}"
            data-change="updatePrecio" data-args="[${c.id}]"
            aria-label="Precio mensual de ${c.nombre}" title="Enter para guardar"/>
        </td>
      </tr>`)));
  }

  // Tabla gastos
  const tbody2=document.getElementById('tbody-gastos');
  if(!gastos.length){
    setHtml(tbody2, filaEstado(4, estadoVacio('Sin gastos registrados')));
  } else {
    setHtml(tbody2, joinHtml(gastos.map(g=>{
      const fuera=[!g.recurrente&&'Único',!g.activo&&'Inactivo'].filter(Boolean).join(', ');
      return html`<tr class="${fuera?'gasto-fuera':''}">
        <td>${g.nombre}${g.notas?html`<span class="seg-sub">${g.notas}</span>`:''}${fuera?html`<span class="seg-sub">${fuera}</span>`:''}</td>
        <td>${g.categoria}</td>
        <td class="num">${fmt(g.monto)}</td>
        <td><div class="actions">
          <button type="button" class="icon-btn" data-ga="edit" data-gid="${g.id}" title="Editar" aria-label="Editar ${g.nombre}">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
          </button>
          <button type="button" class="icon-btn danger" data-ga="del" data-gid="${g.id}" title="Eliminar" aria-label="Eliminar ${g.nombre}">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
          </button>
        </div></td>
      </tr>`;
    })));
    tbody2.querySelectorAll('button[data-ga]').forEach(btn=>{
      btn.addEventListener('click',()=>{
        const id=parseInt(btn.dataset.gid);
        if(btn.dataset.ga==='del') removeGasto(id); else ACTIONS.openGastoModal('edit',id);
      });
    });
  }

  // Dibujar gráfico (después de renderizar tablas para que el DOM esté listo)
  requestAnimationFrame(()=>renderBalanceChart(balanceClients,gastos));
}

ACTIONS.updatePrecio=async function(clienteId,val){
  const precio=precioDeEntrada(val);
  const {data,error}=await db.rpc('cliente_precio_mensual_fijar',{p_cliente_id:clienteId,p_precio:precio});
  if(error){ showToast(mensajeErrorPrecio(error),true); renderBalance(); return; } // renderBalance devuelve el campo al valor vigente
  const c=balanceClients.find(c=>c.id===clienteId);
  if(c) c.precio_mensual=Number(data); // la base devuelve el valor ya redondeado a 2 decimales
  renderBalance();
  showToast('Precio actualizado');
};

ACTIONS.openGastoModal=function(mode,id){
  gastoModalMode=mode; gastoActiveId=id;
  const save=document.getElementById('gasto-save');
  if(mode==='create'){
    document.getElementById('gasto-modal-title').textContent='Nuevo gasto';
    document.getElementById('gf-nombre').value='';
    document.getElementById('gf-categoria').value='Operativo';
    document.getElementById('gf-monto').value='';
    document.getElementById('gf-notas').value='';
    document.getElementById('gf-recurrente').checked=true;
    document.getElementById('gf-activo').checked=true;
    save.textContent='Crear gasto';
  } else {
    const g=gastos.find(g=>g.id===id);
    document.getElementById('gasto-modal-title').textContent='Editar gasto';
    document.getElementById('gf-nombre').value=g.nombre;
    document.getElementById('gf-categoria').value=g.categoria;
    document.getElementById('gf-monto').value=parseFloat(g.monto).toFixed(2);
    document.getElementById('gf-notas').value=g.notas||'';
    document.getElementById('gf-recurrente').checked=g.recurrente;
    document.getElementById('gf-activo').checked=g.activo;
    save.textContent='Guardar gasto';
  }
  document.getElementById('modal-gasto').classList.add('show');
  setTimeout(()=>document.getElementById('gf-nombre').focus(),60);
};
ACTIONS.closeGastoModal=()=>document.getElementById('modal-gasto').classList.remove('show');

ACTIONS.saveGasto=async function(){
  const nombre=document.getElementById('gf-nombre').value.trim();
  const categoria=document.getElementById('gf-categoria').value;
  const monto=parseFloat(document.getElementById('gf-monto').value)||0;
  const notas=document.getElementById('gf-notas').value.trim()||null;
  const recurrente=document.getElementById('gf-recurrente').checked;
  const activo=document.getElementById('gf-activo').checked;
  if(!nombre||monto<0){ showToast('Falta el concepto o el monto',true); return; }
  const btn=document.getElementById('gasto-save');
  btn.disabled=true; btn.textContent=gastoModalMode==='create'?'Creando…':'Guardando…';
  try{
    if(gastoModalMode==='create'){
      const {data,error}=await db.from('gastos').insert({nombre,categoria,monto,notas,recurrente,activo}).select().single();
      if(error) throw error;
      gastos.unshift(data);
    } else {
      const {data,error}=await db.from('gastos').update({nombre,categoria,monto,notas,recurrente,activo}).eq('id',gastoActiveId).select().single();
      if(error) throw error;
      const idx=gastos.findIndex(g=>g.id===gastoActiveId);
      if(idx>=0) gastos[idx]=data;
    }
    ACTIONS.closeGastoModal(); renderBalance();
  } catch(e){ showToast(userError(e),true); }
  finally{ btn.disabled=false; btn.textContent=gastoModalMode==='create'?'Crear gasto':'Guardar gasto'; }
};

async function removeGasto(id){
  const g=gastos.find(g=>g.id===id);
  const ok=await confirmDialog('Eliminar gasto',`¿Eliminar «${g.nombre}» de los gastos?`,'Eliminar',true);
  if(!ok) return;
  const {error}=await db.from('gastos').delete().eq('id',id);
  if(error){ showToast(userError(error),true); return; }
  gastos=gastos.filter(g=>g.id!==id);
  renderBalance();
}

ACTIONS.loadBalance=loadBalance;
export const load=loadBalance;
registerView('balance','Balance',loadBalance,{soloAdmin:true});
export function init(){}
