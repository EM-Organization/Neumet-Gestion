// Balance: gráfico de evolución de ingresos / resultado de los últimos 12 meses (SVG).
import { svgEl as ns } from '../core/svg.js';
import { BRAND } from '../core/brand.js';

const COLOR_RESULTADO='#1a7f37', COLOR_GASTOS='#c0392b'; // = --success y --danger, los de la leyenda

function fmtK(n){
  const abs=Math.abs(n);
  if(abs>=1000000) return (n/1000000).toFixed(1).replace('.',',')+'M';
  if(abs>=1000)    return (n/1000).toFixed(0)+'k';
  return String(Math.round(n));
}

function niceGridVals(min,max,count=5){
  const range=max-min||1;
  const rough=range/count;
  const mag=Math.pow(10,Math.floor(Math.log10(rough)));
  const nice=[1,2,2.5,5,10].map(f=>f*mag).find(f=>f>=rough)||rough;
  const start=Math.floor(min/nice)*nice;
  const vals=[];
  for(let v=start; v<=max+nice*0.01; v=Math.round((v+nice)*1e9)/1e9) vals.push(v);
  return vals.filter(v=>v>=min-nice*0.01&&v<=max+nice*0.01);
}

export function renderBalanceChart(balanceClients,gastos){
  const svgEl=document.getElementById('balance-chart-svg');
  if(!svgEl) return;
  svgEl.replaceChildren();

  const W=svgEl.parentElement.clientWidth||700;
  svgEl.setAttribute('width',W);
  const H=280, pL=66, pR=64, pT=24, pB=42;
  const cW=W-pL-pR, cH=H-pT-pB;

  // Últimos 12 meses
  const months=[];
  const now=new Date();
  for(let i=11;i>=0;i--){
    const d=new Date(now.getFullYear(),now.getMonth()-i,1);
    months.push({
      label: d.toLocaleDateString('es-AR',{month:'short'}).replace('.','').slice(0,3)
             +' '+(d.getFullYear()+'').slice(2),
      endDate: new Date(d.getFullYear(),d.getMonth()+1,0,23,59,59)
    });
  }

  // Ingresos por mes (clientes creados antes del fin de ese mes)
  const incomes=months.map(m=>
    balanceClients.reduce((s,c)=>{
      const created=new Date(c.created_at);
      return created<=m.endDate ? s+parseFloat(c.precio_mensual||0) : s;
    },0)
  );

  // Gastos fijos mensuales (línea plana)
  const expTotal=gastos.filter(g=>g.activo&&g.recurrente).reduce((s,g)=>s+parseFloat(g.monto||0),0);

  // Resultado neto por mes
  const profits=incomes.map(inc=>inc-expTotal);

  // ── Empty state ──
  const maxInc=Math.max(...incomes);
  if(maxInc===0&&expTotal===0){
    const t=ns('text',{x:W/2,y:H/2,'text-anchor':'middle','font-size':'16',
      'font-family':"'IBM Plex Sans',sans-serif",fill:BRAND.textSecondary});
    t.textContent='Cargar precios de clientes y gastos para ver la evolución';
    svgEl.appendChild(t); return;
  }

  const allVals=[...incomes, expTotal, ...profits, 0];
  const rawMin=Math.min(...allVals), rawMax=Math.max(...allVals,1);
  const pad=(rawMax-rawMin)*0.18||rawMax*0.2||200;
  const vMin=rawMin<0?rawMin-pad*0.5:0;
  const vMax=rawMax+pad;
  const range=vMax-vMin;

  const xS=i=>pL+(i/(months.length-1))*cW;  // puntos en los extremos, no centrados
  const yS=v=>pT+cH-((v-vMin)/range)*cH;
  const y0=yS(0);

  // Tramos rectos: una curva suavizada dibuja valores que no existen entre dos meses.
  const linea=pts=>pts.map(([x,y],i)=>`${i?'L':'M'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ');

  const incPts =months.map((_,i)=>[xS(i), yS(incomes[i])]);
  const profPts=months.map((_,i)=>[xS(i), yS(profits[i])]);

  // ── GRILLA ──
  niceGridVals(vMin,vMax,5).forEach(v=>{
    const y=yS(v);
    if(y<pT-2||y>pT+cH+2) return;
    svgEl.appendChild(ns('line',{x1:pL,y1:y,x2:pL+cW,y2:y,
      stroke:'rgba(0,0,0,0.055)','stroke-width':'1'}));
    const lbl=ns('text',{x:pL-10,y:y+4,'text-anchor':'end',
      'font-size':'13','font-family':"'IBM Plex Sans',sans-serif",fill:BRAND.textSecondary});
    lbl.textContent=fmtK(v);
    svgEl.appendChild(lbl);
  });

  // Línea de cero (referencia)
  if(y0>pT&&y0<pT+cH){
    svgEl.appendChild(ns('line',{x1:pL,y1:y0,x2:pL+cW,y2:y0,
      stroke:'rgba(0,0,0,0.1)','stroke-width':'1','stroke-dasharray':'3 3'}));
  }

  // ── LÍNEA DE GASTOS (punteada horizontal) ──
  if(expTotal>0){
    svgEl.appendChild(ns('line',{
      x1:pL,y1:yS(expTotal),x2:pL+cW,y2:yS(expTotal),
      stroke:COLOR_GASTOS,'stroke-width':'1.8','stroke-dasharray':'7 5'}));
  }

  // ── RESULTADO E INGRESOS: línea, un punto por mes y el valor del último mes a la derecha ──
  const ult=months.length-1;
  const series=[[profPts,COLOR_RESULTADO,profits],[incPts,BRAND.ink,incomes]];
  series.forEach(([pts,color])=>{
    svgEl.appendChild(ns('path',{d:linea(pts),fill:'none',stroke:color,'stroke-width':'2.5','stroke-linejoin':'round'}));
    pts.forEach(([cx,cy],i)=>svgEl.appendChild(ns('circle',{cx,cy,r:i===ult?'4.5':'2.5',fill:i===ult?color:'white',stroke:color,'stroke-width':'2'})));
  });
  // Ingresos nunca queda por debajo del resultado: si las dos cifras se tocan, se separan a partes iguales.
  const separar=Math.max(0,16-(profPts[ult][1]-incPts[ult][1]))/2;
  series.forEach(([pts,color,valores],n)=>{
    const lbl=ns('text',{x:pts[ult][0]+10,y:pts[ult][1]+4.5+(n===0?separar:-separar),
      'font-size':'13','font-family':"'IBM Plex Sans',sans-serif",'font-weight':'700',fill:color});
    lbl.textContent=fmtK(valores[ult]);
    svgEl.appendChild(lbl);
  });

  // ── ETIQUETAS EJE X ──
  // Cada etiqueta necesita unos 58 px; se cuentan desde el último mes para que no choque con la anterior.
  const paso=Math.max(1,Math.ceil(58/(cW/(months.length-1))));
  months.forEach((m,i)=>{
    if((months.length-1-i)%paso!==0) return;
    const lbl=ns('text',{x:xS(i),y:H-pB+22,'text-anchor':'middle',
      'font-size':'13','font-family':"'IBM Plex Sans',sans-serif",fill:BRAND.textSecondary});
    lbl.textContent=m.label;
    svgEl.appendChild(lbl);
  });
}
