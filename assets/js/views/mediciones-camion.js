// Mediciones: dibujo SVG del vehículo (vista superior) con el estado de cada rueda.
import { svgEl } from '../core/svg.js';
import { BRAND } from '../core/brand.js';
import { ACTIONS } from '../core/actions.js';
import { huellaMinima, wearStatus, countByStatus } from '../domain/desgaste.js';
import { MED_CFG } from '../domain/camion.js';
import { ESTADOS } from '../domain/estado-desgaste.js';
import { fmtMedida } from '../domain/formato.js';
import { med } from './mediciones-state.js';

// Valor que colorea la rueda: la huella mínima de su última medición (RN-01).
export function mLast(pos){ const h=med.tireData[pos]; return(!h||!h.length)?null:huellaMinima(h[h.length-1]); }
function medDrawTire(svg, cx, cy, pos, TW, TH){
  const col=mTireColor(pos), isSel=med.selPos===pos, a=mLast(pos);
  const g=svgEl('g',{cursor:'pointer'});
  g.addEventListener('click',()=>ACTIONS.medSelectTire(pos));

  // Girar 90°: el lado largo queda horizontal (paralelo al bus)
  const RW=TH, RH=TW;
  const rx=3;
  const x=cx-RW/2, y=cy-RH/2;
  const hasData=a!==null;

  // Fondo claro con tinte de estado
  g.appendChild(svgEl('rect',{
    x, y, width:RW, height:RH, rx,
    fill: col.fill
  }));

  // Contorno de estado — línea principal
  g.appendChild(svgEl('rect',{
    x, y, width:RW, height:RH, rx,
    fill:'none',
    stroke: isSel ? BRAND.ink : col.stroke,
    'stroke-width': isSel ? '3' : '1.8',
    'stroke-dasharray': hasData ? 'none' : '3 2'
  }));

  // Valor mm — centrado dentro
  if(hasData){
    const t=svgEl('text',{
      x:cx, y:cy,
      'text-anchor':'middle', 'dominant-baseline':'middle',
      'font-size':'13', 'font-family':"'IBM Plex Sans',sans-serif",
      'font-weight':'700', fill:col.text
    });
    t.textContent=[col.simbolo,fmtMedida(a)].filter(Boolean).join(' '); // el símbolo dice el estado sin depender del color
    g.appendChild(t);
  }

  // Posición, a la izquierda de la rueda: en las duales, arriba o abajo quedaba tapada por la de al lado
  const pl=svgEl('text',{
    x:x-6, y:cy, 'text-anchor':'end', 'dominant-baseline':'middle',
    'font-size':'13', 'font-family':"'IBM Plex Sans',sans-serif",
    'font-weight': isSel?'700':'400',
    fill: BRAND.textSecondary
  });
  pl.textContent=`P${pos}`;
  g.appendChild(pl);

  svg.appendChild(g);
}

// ── VEHÍCULO, vista superior ──
export function medDrawTruck(){
  const key=String(med.tipoRuedas);
  const svg=document.getElementById('med-truck-svg');
  svg.replaceChildren();
  const cfg=MED_CFG[key]; if(!cfg) return;

  // ── Dimensiones de neumáticos ──
  const TW_s=20, TH_s=54;   // simple: perfil delgado, ancho largo
  const TW_d=20, TH_d=54;   // dual: par de ruedas
  const GAP_D=5;             // espacio entre par de duales
  const BGAP=12;             // gap carrocería → neumático

  // ── Posición de ejes según tipo ──
  let axleXs, bodyX1, bodyX2;
  if(key==='10'){
    axleXs=[150, 440, 580]; bodyX1=64; bodyX2=730;
  } else {
    axleXs=[120, 310, 420, 530, 640]; bodyX1=50; bodyX2=780;
  }

  // Altura del canvas: rotado 90°, el lado que "sale" del bus es TW (el corto)
  const outerR_d = BGAP + TW_d + GAP_D + TW_d; // distancia máxima desde borde cuerpo (dual)
  const outerR_s = BGAP + TW_s;                 // distancia máxima (simple)
  const outerR   = Math.max(outerR_d, outerR_s);
  const bodyH = 86;
  const margin = 12;
  const H = bodyH + (outerR + margin) * 2;
  const W = key==='10' ? 860 : 900;
  const midY = H / 2;
  const bodyTop = midY - bodyH/2, bodyBot = midY + bodyH/2;
  const bodyW = bodyX2 - bodyX1;

  svg.setAttribute('viewBox',`0 0 ${W} ${H}`);
  svg.setAttribute('width','100%');
  svg.setAttribute('height',String(Math.round(H)));

  // ── CARROCERÍA ──
  svg.appendChild(svgEl('rect',{
    x:bodyX1, y:bodyTop, width:bodyW, height:bodyH, rx:6,
    fill:'rgba(56,52,36,0.07)', stroke:BRAND.ink, 'stroke-width':'1.5'
  }));
  // Cada eje une sus ruedas a través de la carrocería.
  axleXs.forEach(ax=>{
    svg.appendChild(svgEl('line',{x1:ax, y1:bodyTop-BGAP, x2:ax, y2:bodyBot+BGAP, stroke:'rgba(56,52,36,0.28)', 'stroke-width':'1.2'}));
  });

  // ── ETIQUETAS ──
  // Los rótulos van dentro de la carrocería: arriba de ella están las ruedas.
  // «Frente», centrado entre el frente y el primer eje
  const labelF=svgEl('text',{
    x:(bodyX1+axleXs[0])/2, y:midY, 'dominant-baseline':'middle',
    'text-anchor':'middle', 'font-size':'13',
    'font-family':"'IBM Plex Sans',sans-serif", 'font-weight':'400',
    fill:BRAND.textSecondary
  });
  labelF.textContent='Frente';
  svg.appendChild(labelF);

  // Número de eje junto a cada línea de eje
  axleXs.forEach((ax,i)=>{
    const t=svgEl('text',{
      x:ax+8, y:bodyTop+22,
      'text-anchor':'start', 'font-size':'13',
      'font-family':"'IBM Plex Sans',sans-serif", 'font-weight':'400',
      fill:BRAND.textSecondary
    });
    t.textContent=`Eje ${i+1}`;
    svg.appendChild(t);
  });

  // ── NEUMÁTICOS ──
  cfg.forEach((axle,ai)=>{
    const ax=axleXs[ai]; if(ax===undefined) return;
    if(axle.single){
      const L=axle.positions.find(p=>p.side==='L');
      const R=axle.positions.find(p=>p.side==='R');
      // Rotado 90°: el lado que separa del bus es TW_s (el corto)
      const cyL=bodyTop-BGAP-TW_s/2;
      const cyR=bodyBot+BGAP+TW_s/2;
      if(L) medDrawTire(svg,ax,cyL,L.pos,TW_s,TH_s);
      if(R) medDrawTire(svg,ax,cyR,R.pos,TW_s,TH_s);
    } else {
      const LL=axle.positions.find(p=>p.side==='LL');
      const LR=axle.positions.find(p=>p.side==='LR');
      const RL=axle.positions.find(p=>p.side==='RL');
      const RR=axle.positions.find(p=>p.side==='RR');
      // Rotado 90°: el lado que separa del bus es TW_d (el corto)
      const cyLI=bodyTop-BGAP-TW_d/2;
      const cyLO=cyLI-TW_d-GAP_D;
      const cyRI=bodyBot+BGAP+TW_d/2;
      const cyRO=cyRI+TW_d+GAP_D;
      if(LR) medDrawTire(svg,ax,cyLI,LR.pos,TW_d,TH_d);
      if(LL) medDrawTire(svg,ax,cyLO,LL.pos,TW_d,TH_d);
      if(RL) medDrawTire(svg,ax,cyRI,RL.pos,TW_d,TH_d);
      if(RR) medDrawTire(svg,ax,cyRO,RR.pos,TW_d,TH_d);
    }
  });
}

export function medUpdateCounters(){
  const cfg=MED_CFG[String(med.tipoRuedas)]; if(!cfg) return;
  const c=countByStatus(cfg.flatMap(a=>a.positions.map(p=>mLast(p.pos))));
  const ok=c.ok,warn=c.warn,crit=c.crit;
  document.getElementById('med-ok').textContent=ok;
  document.getElementById('med-warn').textContent=warn;
  document.getElementById('med-crit').textContent=crit;
}

// Un estado, un color: los mismos de `--est-*` (assets/css/tokens.css) que usa el detalle de vehículo. Se leen como valores
// porque var() no es fiable en atributos SVG (core/brand.js).
const css=getComputedStyle(document.documentElement);
const color=(estilo,parte)=>css.getPropertyValue(`--est-${estilo}-${parte}`).trim();
const deEstado=(clase,e)=>({clase,texto:e.texto,stroke:color(e.estilo,'stroke'),fill:color(e.estilo,'fill'),text:color(e.estilo,'sym'),simbolo:e.simbolo});
const TIRE_COLORS={
  nuevo:deEstado('ok',ESTADOS.bueno), poco_desgaste:deEstado('poco',ESTADOS.poco),
  mayor_desgaste:deEstado('warn',ESTADOS.mayor), desgaste_limite:deEstado('crit',ESTADOS.limite)
};
const SIN_DATOS=deEstado('neutral',ESTADOS.sinDatos);
export const colorDeHuella=v=>TIRE_COLORS[wearStatus(v)]||SIN_DATOS;
export function mTireColor(pos){ return colorDeHuella(mLast(pos)); }
