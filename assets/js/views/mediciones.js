// Vista Mediciones (modo vehículo): selección de cliente/vehículo, detalle de rueda, gráfico y análisis predictivo.
import { db } from '../core/supabase.js';
import { html, setHtml, joinHtml } from '../core/html.js';
import { BRAND } from '../core/brand.js';
import { svgEl } from '../core/svg.js';
import { showToast, userError } from '../core/ui.js';
import { isClienteMode, currentClienteId, currentClienteNombre } from '../core/auth.js';
import { contextoListo, filtrarConsulta } from '../core/seccional.js';
import { registerView } from '../core/nav.js';
import { ACTIONS } from '../core/actions.js';
import { UMBRALES, huellaMinima, analyzeTire, clasificarDesgaste, MEDICIONES_ZONAS } from '../domain/desgaste.js';
import { med } from './mediciones-state.js';
import { fmtNum, fmtMm, fmtMedida, fmtFecha, plural } from '../domain/formato.js';
import { BANDERA_IRREGULAR } from '../domain/estado-desgaste.js';
import { mLast, mTireColor, colorDeHuella, medDrawTruck, medUpdateCounters } from './mediciones-camion.js';
import { medSwitchMode, initDispositivoMode } from './mediciones-dispositivo.js';
import './report.js';
import { etiquetaCoche } from '../domain/coche.js';
import { nombrePosicion } from '../domain/posicion.js';

// Umbral de desgaste desparejo del cliente del vehículo elegido: cada cliente fija el suyo. Si no se pudo leer
// (sin fila visible o error), queda null y el dominio usa el de la base.
let irregularidadMm = null;
let irregularidadSeq = 0;
async function cargarIrregularidad(clienteId){
  // Una respuesta que llega tarde (de un cliente anterior) no pisa la del cliente elegido ahora.
  const seq = ++irregularidadSeq;
  irregularidadMm = null;
  if(!clienteId) return;
  const {data}=await db.from('clientes').select('irregularidad_mm').eq('id',clienteId).maybeSingle();
  if(seq===irregularidadSeq) irregularidadMm = data?.irregularidad_mm ?? null;
}

function mRenderAnalysis(pos){
  const block = document.getElementById('med-analysis-block');
  const cards = document.getElementById('med-analysis-cards');
  const a = analyzeTire(med.tireData[pos], irregularidadMm, med.estado?.[pos]);
  // Un solo aviso de desgaste por cubierta (decisión 1 de la ola 3): «lateral» o «irregular», nunca los dos a la vez.
  const hist = med.tireData[pos];
  const fila = med.estado?.[pos] ?? (hist && hist.length ? hist[hist.length - 1] : null);
  const tipoDesgaste = fila ? clasificarDesgaste(fila, irregularidadMm) : null;

  if(!a){ block.style.display='none'; return; }

  const items = [];

  // Tasa de desgaste
  if(a.mmPerWeek != null){
    const rate   = fmtNum(Math.abs(a.mmPerWeek),2);
    const losing = a.mmPerWeek > 0;
    const cls    = !losing ? 'ok' : a.mmPerWeek > 0.5 ? 'warn' : 'ok';
    items.push(html`
      <div class="analysis-card ${cls}">
        <div class="ac-label">Tasa de desgaste</div>
        <div class="ac-value ${cls}">${rate} mm por semana</div>
        <div class="ac-sub">Basado en ${a.days} días de historial</div>
      </div>`);
  }

  // Vida útil estimada
  if(a.daysUntilLimit != null){
    const weeks = Math.round(a.daysUntilLimit / 7);
    let cls, txt;
    if(a.daysUntilLimit < 30)       { cls='crit'; txt=`${plural(a.daysUntilLimit,'día')} aprox.`; }
    else if(a.daysUntilLimit < 90)  { cls='warn'; txt=`${plural(weeks,'semana')} aprox.`; }
    else                             { cls='ok';   txt=`${plural(Math.round(a.daysUntilLimit/30),'mes','meses')} aprox.`; }
    items.push(html`
      <div class="analysis-card ${cls}">
        <div class="ac-label">Vida útil estimada</div>
        <div class="ac-value ${cls}">${txt}</div>
        <div class="ac-sub">Hasta llegar a 3 mm al ritmo actual</div>
      </div>`);
  }

  // Desgaste lateral (R1): diferencia entre el borde interno y el externo. Es de alineación, no de presión.
  if(tipoDesgaste === 'lateral'){
    items.push(html`
      <div class="analysis-card warn">
        <div class="ac-label">Desgaste lateral</div>
        <div class="ac-value warn">${fmtNum(a.lateralWear,1)} mm</div>
        <div class="ac-sub">Revisar alineación. Más gastado el lado ${a.lateralSide}.</div>
      </div>`);
  }

  // Desgaste desparejo (rango de las tres huellas): solo si la cubierta no tiene el aviso lateral.
  if(tipoDesgaste === 'irregular' && a.unevenWear != null){
    items.push(html`
      <div class="analysis-card warn">
        <div class="ac-label">${BANDERA_IRREGULAR.texto}</div>
        <div class="ac-value warn">${fmtNum(a.unevenWear,1)} mm</div>
        <div class="ac-sub">${a.unevenSide ? `Mayor desgaste en el lado ${a.unevenSide}. Revisar alineación o presión.` : 'Diferencia entre huellas. Revisar alineación o presión.'}</div>
      </div>`);
  }

  if(!items.length){ block.style.display='none'; return; }
  setHtml(cards, joinHtml(items));
  block.style.display = 'block';
}

export async function medInit(){
  const sel=document.getElementById('med-cliente-select');
  // Panel selector de cliente: ocultar en modo cliente y auto-seleccionar
  sel.style.display=isClienteMode()?'none':'';
  document.getElementById('med-cliente-search').closest('.med-search').style.display=isClienteMode()?'none':'';

  if(isClienteMode()){
    // En modo cliente: cargar vehículos directamente sin seleccionar cliente
    setHtml(sel, html`<option value="${currentClienteId}">${currentClienteNombre}</option>`);
    sel.value=String(currentClienteId);
    await contextoListo();
    const {data}=await filtrarConsulta(db.from('vehiculos').select('id,nombre,patente,tipo_ruedas')
      .eq('cliente_id',currentClienteId).eq('activo',true)).order('nombre');
    med.vehs=data||[];
    const vs=document.getElementById('med-vehiculo-select');
    setHtml(vs, joinHtml([html`<option value="">Elegir vehículo</option>`, med.vehs.map(v=>html`<option value="${v.id}">${etiquetaCoche(v.nombre)}${v.patente?' · '+v.patente:''} (${v.tipo_ruedas} ruedas)</option>`)]));
    vs.disabled=false;
  } else {
    const {data}=await db.from('clientes').select('id,nombre').order('nombre');
    setHtml(sel, joinHtml([html`<option value="">Elegir cliente</option>`, (data||[]).map(c=>html`<option value="${c.id}">${c.nombre}</option>`)]));
    setHtml(document.getElementById('med-vehiculo-select'), html`<option value="">Elegir vehículo</option>`);
    document.getElementById('med-vehiculo-select').disabled=true;
  }
  document.getElementById('med-truck-card').style.display='none';
  document.getElementById('med-counters-card').style.display='none';
  document.getElementById('med-empty').style.display='flex';
  document.getElementById('med-tire-detail').style.display='none';
  document.getElementById('med-loading').style.display='none';
  med.tireData={}; med.estado={}; med.selPos=null; med.selDevice=null; med.selSession=null;
  const activeMode=document.querySelector('.med-tab.active')?.dataset?.mode||'vehiculo';
  medSwitchMode(activeMode);
}


export function init(){
  initDispositivoMode();
  document.getElementById('med-cliente-search').addEventListener('input',function(){
    const q=this.value.toLowerCase();
    const opts=document.getElementById('med-cliente-select').options;
    for(let i=1;i<opts.length;i++) opts[i].style.display=opts[i].text.toLowerCase().includes(q)?'':'none';
    const vis=Array.from(opts).slice(1).filter(o=>o.style.display!=='none');
    if(vis.length===1){ document.getElementById('med-cliente-select').value=vis[0].value; document.getElementById('med-cliente-select').dispatchEvent(new Event('change')); }
  });

  document.getElementById('med-cliente-select').addEventListener('change',async function(){
    const cid=parseInt(this.value);
    const vs=document.getElementById('med-vehiculo-select');
    document.getElementById('med-truck-card').style.display='none';
    document.getElementById('med-counters-card').style.display='none';
    document.getElementById('med-empty').style.display='flex';
    document.getElementById('med-tire-detail').style.display='none';
    if(!cid){ setHtml(vs, html`<option value="">Elegir vehículo</option>`); vs.disabled=true; return; }
    const {data}=await db.from('vehiculos').select('id,nombre,patente,tipo_ruedas').eq('cliente_id',cid).eq('activo',true).order('nombre');
    med.vehs=data||[];
    setHtml(vs, joinHtml([html`<option value="">Elegir vehículo</option>`, med.vehs.map(v=>html`<option value="${v.id}">${etiquetaCoche(v.nombre)}${v.patente?' · '+v.patente:''} (${v.tipo_ruedas} ruedas)</option>`)]));
    vs.disabled=false;
  });

  document.getElementById('med-vehiculo-select').addEventListener('change',async function(){
    const vid=parseInt(this.value);
    if(!vid){ document.getElementById('med-truck-card').style.display='none';
    document.getElementById('med-counters-card').style.display='none'; document.getElementById('med-empty').style.display='flex'; document.getElementById('med-tire-detail').style.display='none'; return; }
    const v=med.vehs.find(v=>v.id===vid);
    if(v) med.tipoRuedas=String(v.tipo_ruedas);
    document.getElementById('med-loading').style.display='flex';
    document.getElementById('med-empty').style.display='none';
    document.getElementById('med-tire-detail').style.display='none';
    med.tireData={}; med.estado={}; med.selPos=null;
    // El umbral es del cliente del vehículo: en modo cliente, el propio; en el equipo Neumet, el del selector.
    await cargarIrregularidad(isClienteMode() ? currentClienteId : parseInt(document.getElementById('med-cliente-select').value));
    // Historial del neumático MONTADO en cada posición (v_mediciones_neumatico): tras un cambio no hereda
    // las del viejo y tras una rotación acompaña al neumático.
    const {data,error}=await db.from('v_mediciones_neumatico').select('posicion_actual,mm1,mm2,mm3,promedio,created_at,idneumatico')
      .eq('vehiculo_id',vid).eq('estado_montaje','montado').order('created_at',{ascending:true}).order('medicion_id',{ascending:true});
    if(error){ showToast(userError(error),true); document.getElementById('med-loading').style.display='none'; return; }
    // Estado por posición (v_estado_neumaticos): cuando falta mm1 o mm3 el historial no alcanza a dar el desparejo, y la base sí.
    const {data:estados,error:errEstado}=await db.from('v_estado_neumaticos').select('posicion,mm1,mm2,mm3,desgaste_irregular,diferencia_huellas_mm').eq('vehiculo_id',vid);
    if(errEstado){ showToast(userError(errEstado),true); document.getElementById('med-loading').style.display='none'; return; }
    (estados||[]).forEach(e=>{ med.estado[parseInt(e.posicion)]=e; });
    // Agrupar historial por posición actual (últimas 10 lecturas por rueda)
    const grp={};
    (data||[]).forEach(r=>{ const p=parseInt(r.posicion_actual); if(!grp[p]) grp[p]=[]; grp[p].push(r); });
    Object.keys(grp).forEach(p=>{ med.tireData[parseInt(p)]=grp[p].slice(-10); });
    document.getElementById('med-loading').style.display='none';
    document.getElementById('med-truck-card').style.display='block';
    document.getElementById('med-counters-card').style.display='block';
    document.getElementById('med-empty').style.display='flex';
    document.getElementById('med-tire-detail').style.display='none';
    medDrawTruck(); medUpdateCounters();
  });
}

export function medSelectTire(pos){
  med.selPos=pos; medDrawTruck();
  const col=mTireColor(pos), hist=med.tireData[pos]||[], a=mLast(pos);
  document.getElementById('med-empty').style.display='none';
  document.getElementById('med-tire-detail').style.display='block';

  document.getElementById('med-pos-badge').textContent=`P${pos}`;
  const lr=hist[hist.length-1];
  document.getElementById('med-tire-title').textContent=nombrePosicion(pos,parseInt(med.tipoRuedas));
  document.getElementById('med-tire-sub').textContent=lr&&lr.idneumatico?`Neumático ${lr.idneumatico}`:lr?'':'Sin mediciones recientes';

  const statusEl=document.getElementById('med-tire-status');
  statusEl.className=`tire-status ${col.clase}`;
  setHtml(statusEl, html`${col.simbolo?html`<span aria-hidden="true">${col.simbolo}</span> `:''}${col.texto}${a!=null?html` <strong>${fmtMm(a)}</strong>`:''}`);

  // mm values
  const mm=['mm1','mm2','mm3'];
  mm.forEach((m,i)=>{
    const val=lr&&lr[m]!=null?parseFloat(lr[m]):null;
    const pct=val!=null?Math.min(100,(val/12)*100):0;
    const c=colorDeHuella(val);
    document.getElementById(`med-${m}`).textContent=fmtMm(val);
    document.getElementById(`med-${m}`).style.color=c.text;
    document.getElementById(`med-bar${i+1}`).style.width=pct+'%';
    document.getElementById(`med-bar${i+1}`).style.background=c.stroke;
  });

  // History table
  const tbody=document.getElementById('med-hist-body');
  if(!hist.length){
    setHtml(tbody, html`<tr><td colspan="5" class="hist-vacio">Sin mediciones registradas</td></tr>`);
  } else {
    setHtml(tbody, joinHtml(hist.slice().reverse().map(r=>{
      const pa=huellaMinima(r); // RN-01: el color de la fila sale de la huella mínima
      const c=colorDeHuella(pa);
      return html`<tr>
        <td>${fmtFecha(r.created_at)}</td>
        <td class="num">${fmtMedida(r.mm1)}</td>
        <td class="num">${fmtMedida(r.mm2)}</td>
        <td class="num">${fmtMedida(r.mm3)}</td>
        <td class="num" style="color:${c.text}">${c.simbolo?`${c.simbolo} `:''}${fmtMedida(pa)}</td>
      </tr>`;
    })));
  }
  medDrawChart(hist);
  mRenderAnalysis(pos);
}

function medDrawChart(hist){
  // No llamarlo svgEl: taparía al helper de core/svg.js.
  const lienzo=document.getElementById('med-chart-svg');
  // El ancho es el del propio gráfico: el del contenedor incluye su relleno y lo desborda.
  lienzo.setAttribute('width','100%'); lienzo.replaceChildren();
  const W=lienzo.clientWidth||400;
  // Serie del gráfico: la HUELLA MÍNIMA (RN-01). El promedio no se dibuja aquí.
  const puntos=hist.map(r=>({v:huellaMinima(r),fecha:r.created_at})).filter(p=>p.v!=null);
  const minimos=puntos.map(p=>p.v);
  if(minimos.length<2){
    const t=svgEl('text',{x:W/2,y:55,'text-anchor':'middle','font-size':'13','font-family':"'IBM Plex Sans',sans-serif",fill:BRAND.textSecondary}); t.textContent='Faltan mediciones para el gráfico'; lienzo.appendChild(t); return;
  }
  const H=120,pL=32,pR=64,pT=10,pB=24,cW=W-pL-pR,cH=H-pT-pB;
  const minV=Math.max(0,Math.min(...minimos)-2), maxV=Math.min(12,Math.max(...minimos)+2);
  const xS=i=>pL+(i/(minimos.length-1))*cW, yS=v=>pT+cH-((v-minV)/(maxV-minV))*cH;

  // Background
  lienzo.appendChild(svgEl('rect',{x:pL,y:pT,width:cW,height:cH,fill:'#fafafa',rx:4,stroke:'rgba(0,0,0,0.06)','stroke-width':'0.5'}));

  // Zone fills (buen estado/poco desgaste, mayor desgaste, desgaste límite)
  MEDICIONES_ZONAS.forEach(({ lo, hi, fill }) => {
    const y1 = yS(Math.min(hi, maxV)), y2 = yS(Math.max(lo, minV));
    if (y2 > y1) lienzo.appendChild(svgEl('rect', { x: pL, y: y1, width: cW, height: y2 - y1, fill }));
  });

  // Grid lines + labels
  [4,6,8,10,12].forEach(v=>{
    if(v<minV||v>maxV) return;
    const y=yS(v);
    lienzo.appendChild(svgEl('line',{x1:pL,y1:y,x2:pL+cW,y2:y,stroke:'rgba(0,0,0,0.07)','stroke-width':'0.5','stroke-dasharray':'3 3'}));
    const lbl=svgEl('text',{x:pL-4,y:y+3.5,'text-anchor':'end','font-size':'13','font-family':"'IBM Plex Sans',sans-serif",fill:BRAND.textSecondary}); lbl.textContent=v; lienzo.appendChild(lbl);
  });

  // Threshold lines
  [UMBRALES.BAJO_MM,UMBRALES.CRITICO_MM,UMBRALES.RETIRO_MM].forEach(v=>{
    if(v<minV||v>maxV) return;
    const c=colorDeHuella(v).stroke;
    lienzo.appendChild(svgEl('line',{x1:pL,y1:yS(v),x2:pL+cW,y2:yS(v),stroke:c,'stroke-width':'0.8','stroke-dasharray':'4 3',opacity:'0.5'}));
  });

  const lastCol=colorDeHuella(minimos[minimos.length-1]).stroke;
  // Line
  const lPath=`M${xS(0)},${yS(minimos[0])}`+minimos.slice(1).map((v,i)=>`L${xS(i+1)},${yS(v)}`).join('');
  lienzo.appendChild(svgEl('path',{d:lPath,fill:'none',stroke:lastCol,'stroke-width':'2','stroke-linejoin':'round','stroke-linecap':'round'}));

  // Dots
  minimos.forEach((v,i)=>{
    const x2=xS(i), y2=yS(v), isLast=i===minimos.length-1;
    const dc=colorDeHuella(v).stroke;
    lienzo.appendChild(svgEl('circle',{cx:x2,cy:y2,r:isLast?4:2.5,fill:isLast?dc:'#fff',stroke:dc,'stroke-width':isLast?0:1.5}));
    if(isLast){ const vl=svgEl('text',{x:x2+6,y:Math.max(y2-4,11),'font-size':'13','font-family':"'IBM Plex Sans',sans-serif",'font-weight':'400',fill:dc}); vl.textContent=fmtMm(v); lienzo.appendChild(vl); }
    // Fechas: la primera, la del medio y la última, para que no se pisen.
    if(i===0||isLast||(minimos.length>4&&i===Math.floor((minimos.length-1)/2))){
      const xl=svgEl('text',{x:x2,y:pT+cH+18,'text-anchor':i===0?'start':'middle','font-size':'13','font-family':"'IBM Plex Sans',sans-serif",fill:BRAND.textSecondary});
      xl.textContent=fmtFecha(puntos[i].fecha);
      lienzo.appendChild(xl);
    }
  });
}

ACTIONS.medSelectTire=medSelectTire;
export const load=medInit;
registerView('mediciones','Mediciones',medInit);
