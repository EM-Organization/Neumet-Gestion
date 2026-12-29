// Informe del asistente como archivo (docs/24 §5): un HTML que se abre sin conexión, sin scripts ni recursos externos,
// y la misma página para imprimir o guardar en PDF. Se arma con las plantillas de pantalla, sin enlaces ni botones.
import { html, raw } from '../core/html.js';
import { fmtFechaHora } from '../domain/formato.js';
import { safeFilename } from '../domain/reportes.js';
import { pintarBloques } from './asistente-bloques.js';
import { printDoc } from './report.js';

// Constante propia (sin datos): va sin escapar.
const ESTILO = `body{font-family:'IBM Plex Sans',-apple-system,BlinkMacSystemFont,sans-serif;color:#1d1d1f;max-width:780px;margin:24px auto;padding:0 16px;line-height:1.45}
h1{font-size:20px;margin:0 0 4px}h3{font-size:20px;margin:20px 0 6px}h4{font-size:16px;margin:0 0 6px}
section{margin:16px 0}svg{break-inside:avoid}table{width:100%;border-collapse:collapse;font-size:16px}
th,td{border-bottom:1px solid #d2d2d7;padding:5px 6px;text-align:left}tr{break-inside:avoid}
summary{font-size:13px;color:#6e6e73}.asis-fuente,.meta,.asis-eje{font-size:13px;color:#6e6e73;margin:4px 0}
.asis-cifra-etiqueta{display:block;font-size:13px;color:#6e6e73}.asis-cifra-valor{font-size:20px}
.asis-leyenda{display:flex;gap:14px;list-style:none;padding:0;margin:0 0 6px;font-size:13px}
.asis-semaforo{list-style:none;padding:0}.asis-sem-estado{display:inline-block;min-width:90px;font-weight:700}
.asis-sem-critico .asis-sem-estado{color:#c0392b}@media print{body{margin:0}}`;

export function documentoInforme(respuesta, { titulo, pregunta, fecha = new Date() }) {
  // La política del propio archivo impide que cargue o ejecute algo, se abra donde se abra.
  return html`<!doctype html><html lang="es"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${titulo}</title><style>${raw(ESTILO)}</style></head><body>
<h1>${titulo}</h1><p class="meta">NEUMET · Generado el ${fmtFechaHora(fecha.toISOString())}</p><p class="meta">Pregunta: ${pregunta}</p>
${pintarBloques(respuesta)}</body></html>`;
}

export function bajarArchivo(texto, nombre, tipo) {
  const blob = new Blob([texto], { type: `${tipo};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = nombre;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function descargarInforme(respuesta, datos) {
  const nombre = safeFilename(['neumet-informe', datos.titulo, new Date().toISOString().slice(0, 10)], 'html');
  bajarArchivo(String(documentoInforme(respuesta, datos)), nombre, 'text/html');
}

export const imprimirInforme = (respuesta, datos) => printDoc(documentoInforme(respuesta, datos));
