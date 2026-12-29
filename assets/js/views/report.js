// Mediciones: exportación CSV y reporte imprimible (PDF vía ventana de impresión).
import { db } from '../core/supabase.js';
import { html } from '../core/html.js';
import { showToast, userError } from '../core/ui.js';
import { ACTIONS } from '../core/actions.js';
import { UMBRALES, wearStatus, huellaMinima } from '../domain/desgaste.js';
import { ESTADOS, BUENO_O_POCO } from '../domain/estado-desgaste.js';
import { med } from './mediciones-state.js';
import { fmtFecha, fmtMm } from '../domain/formato.js';
import { etiquetaCoche } from '../domain/coche.js';

export async function exportMedicionesCSV(){
  const vid=parseInt(document.getElementById('med-vehiculo-select').value);
  if(!vid) return;
  const veh=med.vehs.find(v=>v.id===vid);
  const btn=document.getElementById('med-export-btn');
  btn.disabled=true; btn.textContent='Exportando…';

  const {data,error}=await db.from('mediciones')
    .select('posicion,mm1,mm2,mm3,promedio,created_at')
    .eq('vehiculo_id',vid)
    .neq('calidad','invalidada') // las invalidadas se conservan en la base pero no se exportan
    .order('created_at',{ascending:false});

  btn.disabled=false;
  btn.textContent='Exportar CSV';

  if(error){ showToast(userError(error),true); return; }
  if(!data||!data.length){ showToast('No hay mediciones para exportar',true); return; }

  const vehNombre=veh?veh.nombre:'vehiculo';
  const rows=[['Fecha','Posición','Interno (mm)','Centro (mm)','Externo (mm)','Promedio (mm)']];
  data.forEach(r=>{
    const fecha=new Date(r.created_at).toLocaleString('es-UY',{timeZone:'America/Montevideo',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false});
    rows.push([fecha,r.posicion,r.mm1??'',r.mm2??'',r.mm3??'',r.promedio!=null?parseFloat(r.promedio).toFixed(1):'']);
  });

  const csv=rows.map(r=>r.map(v=>`"${String(v).replace(/"/g,'""')}"`).join(',')).join('\r\n');
  const blob=new Blob(['﻿'+csv],{type:'text/csv;charset=utf-8'});
  const url=URL.createObjectURL(blob);
  const a=document.createElement('a');
  a.href=url; a.download=`neumet_${vehNombre.replace(/\s+/g,'_')}_${new Date().toISOString().slice(0,10)}.csv`;
  a.click(); URL.revokeObjectURL(url);
}

// Abre el documento (SafeHtml) en una ventana nueva y lanza la impresión. Reutilizado por la vista Reportes.
export function printDoc(doc){
  const w=window.open('','_blank');
  if(!w){ showToast('El navegador bloqueó la ventana del reporte. Permitir las ventanas emergentes.',true); return false; }
  // Documento generado con el helper html`` (todo dato interpolado queda escapado); about:blank del reporte no tiene otro sumidero.
  // eslint-disable-next-line no-unsanitized/method -- recibe SafeHtml (doc), no un string plano
  w.document.write(doc.toString());
  w.document.close();
  w.focus();
  setTimeout(()=>w.print(),300); // sin <script> inline (CSP sin 'unsafe-inline')
  return true;
}

export async function generarReportePDF(){
  const vid=parseInt(document.getElementById('med-vehiculo-select').value);
  if(!vid){ showToast('Elegir primero un vehículo',true); return; }
  const btn=document.getElementById('med-report-btn');
  btn.disabled=true; btn.textContent='Generando…';

  try{
    const veh=med.vehs.find(v=>v.id===vid);

    // Traer neumáticos asignados y últimas 10 mediciones por posición
    const [{data:neums},{data:meds}]=await Promise.all([
      db.from('neumaticos').select('posicion,marca,modelo,fecha_compra,notas').eq('vehiculo_id',vid).eq('estado','montado'),
      // Mediciones del neumático montado en cada posición (no las del que estuvo antes ahí).
      db.from('v_mediciones_neumatico').select('posicion_actual,mm1,mm2,mm3,promedio,created_at').eq('vehiculo_id',vid).eq('estado_montaje','montado').order('created_at',{ascending:false}).limit(500)
    ]);

    // Agrupar mediciones por posición actual, máximo 8 últimas por posición
    const medPorPos={};
    (meds||[]).forEach(m=>{
      if(!medPorPos[m.posicion_actual]) medPorPos[m.posicion_actual]=[];
      if(medPorPos[m.posicion_actual].length<8) medPorPos[m.posicion_actual].push(m);
    });

    // Determinar posiciones del camión
    const tipo=veh?.tipo_ruedas||6;
    const posiciones=Array.from({length:tipo},(_,i)=>i+1);

    const neumMap={};
    (neums||[]).forEach(n=>{ neumMap[n.posicion]=n; });

    const statusColor=mm=>{
      if(mm==null) return '#8e8e93';
      const st=wearStatus(mm);
      return st==='desgaste_limite'?'#c0392b':st==='mayor_desgaste'?'#b25000':st==='poco_desgaste'?'#1a7f37':'#1a7f37';
    };
    const statusLabel=mm=>{
      if(mm==null) return ESTADOS.sinDatos.texto;
      const st=wearStatus(mm);
      const e=st==='desgaste_limite'?ESTADOS.limite:st==='mayor_desgaste'?ESTADOS.mayor:st==='poco_desgaste'?ESTADOS.poco:ESTADOS.bueno;
      return `${e.simbolo} ${e.texto}`;
    };

    // Construir filas de la tabla de neumáticos
    const filasNeums=posiciones.map(pos=>{
      const n=neumMap[pos];
      const historial=medPorPos[pos]||[];
      const ultima=historial[0];
      // RN-01: el estado y el número que se muestra son la huella mínima; el promedio no decide nada aquí.
      const minMM=huellaMinima(ultima);
      const color=statusColor(minMM);
      const label=statusLabel(minMM);

      // Mini sparkline SVG con las últimas mediciones (promedio)
      const sparkVals=historial.slice().reverse().map(m=>m.promedio!=null?parseFloat(m.promedio):null).filter(v=>v!=null);
      let sparkSVG='';
      if(sparkVals.length>=2){
        const W=120,H=32,PAD=4;
        const min=Math.min(...sparkVals,0), max=Math.max(...sparkVals,12);
        const scaleX=(W-PAD*2)/(sparkVals.length-1);
        const scaleY=(H-PAD*2)/(max-min||1);
        const pts=sparkVals.map((v,i)=>`${PAD+i*scaleX},${H-PAD-(v-min)*scaleY}`).join(' ');
        const lastY=H-PAD-(sparkVals[sparkVals.length-1]-min)*scaleY;
        const lastX=PAD+(sparkVals.length-1)*scaleX;
        sparkSVG=html`<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" style="display:block">
          <polyline points="${pts}" fill="none" stroke="${color}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
          <circle cx="${lastX}" cy="${lastY}" r="3" fill="${color}"/>
          <line x1="0" y1="${H-PAD-(UMBRALES.RETIRO_MM-min)*scaleY}" x2="${W}" y2="${H-PAD-(UMBRALES.RETIRO_MM-min)*scaleY}" stroke="#c0392b" stroke-width="0.8" stroke-dasharray="3,2" opacity="0.5"/>
        </svg>`;
      } else if(sparkVals.length===1){
        sparkSVG=html`<span style="font-size:13px;color:#8e8e93">1 medición</span>`;
      } else {
        sparkSVG=html`<span style="font-size:13px;color:#8e8e93">Sin historial</span>`;
      }

      // Variación primera vs última
      let variacion='';
      if(sparkVals.length>=2){
        const diff=sparkVals[sparkVals.length-1]-sparkVals[0];
        variacion=diff<0?`−${fmtMm(Math.abs(diff))}`:`+${fmtMm(diff)}`; // gastarse es lo normal: sin rojo ni flecha
      }

      return html`<tr>
        <td style="font-weight:700;color:var(--text-primary)">P${pos}</td>
        <td>${(n?.marca||'—')}</td>
        <td>${(n?.modelo||'—')}</td>
        <td>${n?.fecha_compra?fmtFecha(`${n.fecha_compra}T00:00:00`):'—'}</td>
        <td style="text-align:center">
          <span style="display:inline-block;padding:2px 8px;border-radius:5px;font-size:13px;font-weight:700;background:${color}18;color:${color};border:1px solid ${color}40">
            ${label}
          </span><br>
          <span style="font-size:16px;font-weight:700;color:${color}">${fmtMm(minMM)}</span>
        </td>
        <td style="text-align:center">${fmtFecha(ultima?.created_at)}</td>
        <td style="text-align:center">${sparkSVG}</td>
        <td style="text-align:center">${variacion||'—'}</td>
      </tr>`;
    });

    // Resumen global
    const allLastMM=posiciones.map(pos=>{
      const m=medPorPos[pos]?.[0];
      return huellaMinima(m);
    }).filter(v=>v!=null);
    const limite=allLastMM.filter(v=>wearStatus(v)==='desgaste_limite').length;
    const mayor=allLastMM.filter(v=>wearStatus(v)==='mayor_desgaste').length;
    const poco=allLastMM.filter(v=>wearStatus(v)==='poco_desgaste').length;
    const nuevo=allLastMM.filter(v=>wearStatus(v)==='nuevo').length;

    const doc=html`<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="UTF-8"/>
<link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@400;700&display=swap" rel="stylesheet">
<title>Reporte NEUMET, ${etiquetaCoche(veh?.nombre)}</title>
<style>
  *{box-sizing:border-box;margin:0;padding:0}
  body{font-family:'IBM Plex Sans',-apple-system,BlinkMacSystemFont,sans-serif;background:#fff;color:#383424;padding:40px;font-size:16px}
  @media print{body{padding:20px}}
  .header{display:flex;justify-content:space-between;align-items:flex-start;padding-bottom:24px;border-bottom:2px solid #383424;margin-bottom:28px}
  .brand{font-size:20px;font-weight:700;color:#383424;letter-spacing:-0.5px}
  .brand span{color:#615A3F}
  .report-meta{text-align:right;font-size:13px;color:#615A3F;line-height:1.8}
  .report-meta strong{color:#383424}
  .veh-title{font-size:20px;font-weight:700;color:#383424;margin-bottom:4px}
  .veh-sub{font-size:13px;color:#615A3F}
  .kpis{display:flex;gap:16px;margin:24px 0}
  .kpi{flex:1;border:1px solid #e5e5ea;border-radius:10px;padding:14px 18px;text-align:center}
  .kpi-n{font-size:20px;font-weight:700;letter-spacing:-1px}
  .kpi-l{font-size:13px;color:#615A3F;margin-top:2px;font-weight:400}
  .kpi.ok .kpi-n,.kpi.poco .kpi-n{color:#1a7f37}
  .kpi.warn .kpi-n,.kpi.mayor .kpi-n{color:#b25000}
  .kpi.crit .kpi-n,.kpi.limite .kpi-n{color:#c0392b}
  .kpi.total .kpi-n{color:#383424}
  h3{font-size:13px;font-weight:700;color:#615A3F;margin-bottom:12px}
  table{width:100%;border-collapse:collapse;font-size:16px}
  thead tr{background:#EBEBEB}
  th{padding:10px 12px;text-align:left;font-size:13px;font-weight:700;color:#615A3F;border-bottom:1px solid #e5e5ea}
  td{padding:11px 12px;border-bottom:1px solid #f2f2f2;vertical-align:middle}
  tr:last-child td{border-bottom:none}
  @media print{
    .no-print{display:none}
    table{page-break-inside:avoid}
  }
</style>
</head>
<body>
<div class="header">
  <div>
    <div class="brand">NEU<span>MET</span></div>
    <div style="font-size:13px;color:#615A3F;margin-top:4px">Reporte de estado de neumáticos</div>
  </div>
  <div class="report-meta">
    <div><strong>Vehículo:</strong> ${(etiquetaCoche(veh?.nombre)||'—')}</div>
    <div><strong>Matrícula:</strong> ${(veh?.patente||'—')}</div>
    <div><strong>Fecha:</strong> ${fmtFecha(new Date())}</div>
  </div>
</div>

<div class="kpis">
  <div class="kpi total"><div class="kpi-n">${posiciones.length}</div><div class="kpi-l">Posiciones totales</div></div>
  <div class="kpi ok"><div class="kpi-n">${nuevo + poco}</div><div class="kpi-l">${BUENO_O_POCO} (5 mm o más)</div></div>
  <div class="kpi mayor"><div class="kpi-n">${mayor}</div><div class="kpi-l">${ESTADOS.mayor.texto} (de 3 a 4,9 mm)</div></div>
  <div class="kpi limite"><div class="kpi-n">${limite}</div><div class="kpi-l">${ESTADOS.limite.texto} (menos de 3 mm)</div></div>
</div>

<h3>Detalle por posición</h3>
<table>
  <thead>
    <tr>
      <th>Posición</th>
      <th>Marca</th>
      <th>Modelo</th>
      <th>Fecha compra</th>
      <th style="text-align:center">Estado actual</th>
      <th style="text-align:center">Última medición</th>
      <th style="text-align:center">Evolución</th>
      <th style="text-align:center">Variación</th>
    </tr>
  </thead>
  <tbody>${filasNeums}</tbody>
</table>

</body>
</html>`;

    if(!printDoc(doc)) return;

  } catch(e){
    showToast(userError(e),true);
  } finally{
    btn.disabled=false;
    btn.textContent='Reporte imprimible';
  }
}

ACTIONS.exportMedicionesCSV=exportMedicionesCSV;
ACTIONS.generarReportePDF=generarReportePDF;
