// Lógica del panel de una rueda del detalle de vehículo y de su cabecera (sin DOM ni base de datos).
import { fmtNum } from './formato.js';

const nulo = v => v === null || v === undefined;

// Plazo en semanas con concordancia: «en 1 semana», «en unas 2 semanas», «en unas 2,5 semanas». Se redondea a un decimal (entero desde 10);
// si el resultado es entero se escribe sin decimal («2», no «2,0»).
export function textoSemanas(semanas) {
  // De 10 en adelante el decimal es ruido («36,7 semanas» aparenta una precisión que la proyección no tiene).
  const r = semanas >= 10 ? Math.round(semanas) : Math.round(semanas * 10) / 10;
  if (r < 1) return 'en menos de 1 semana'; // «en unas 0 semanas» o «0,4 semanas» no se leen bien
  if (r === 1) return 'en 1 semana';
  if (Number.isInteger(r)) return `en unas ${fmtNum(r)} semanas`;
  return `en unas ${fmtNum(r, 1)} semanas`;
}

// Semanas hasta un umbral por la huella mínima (RN-01), la misma que decide el estado. v_estado_neumaticos.semanas_hasta_*
// proyecta con la mínima desde la migración de la ola 5 (G-04): con promedio, 3,2 mm de mínimo y 6 de promedio anunciarían semanas de más.
// Sin tasa positiva o sin mínimo no hay proyección (null); por debajo del umbral, 0.
export function semanasHasta(minimo, umbral, tasa) {
  if (nulo(minimo) || nulo(umbral) || nulo(tasa) || !(Number(tasa) > 0)) return null;
  return Math.max(Number(minimo) - Number(umbral), 0) / Number(tasa);
}

// Un solo aviso por rueda, por prioridad: el desgaste acelerado o irregular (la razón es el aviso y la proyección va debajo);
// si no, la proyección a límite. Sin nada que decir, null. Bajo el límite de retiro no hay aviso: ya lo dicen las etiquetas
// de arriba del diagrama, y la falta del botón «Rotar» cumple RN-08.
export function avisoPanel({ bajoRetiro, razonBandera, semanasRetiro }) {
  if (bajoRetiro) return null;
  const proyeccion = nulo(semanasRetiro) ? null : `Llega a desgaste límite ${textoSemanas(semanasRetiro)}`;
  if (razonBandera) return { titulo: null, texto: razonBandera, proyeccion };
  return proyeccion ? { titulo: null, texto: proyeccion, proyeccion: null } : null;
}

// «Km que ya traía»: sin registrar (null) no es lo mismo que 0 km.
export function textoKmPrevios(v) {
  return nulo(v) ? 'Sin registrar' : `${fmtNum(v)} km`;
}

// Acciones secundarias de la cabecera del vehículo, en el orden en que se muestran; la vista las dibuja como botones a la vista (ya no hay menú «Más»).
// Eliminar va último y con la marca `peligro` (separada del resto; sin rojo, que se reserva al desgaste límite): es lo único destructivo de la cabecera.
export function itemsMasCabecera({ puedeOperar, esAdminEmpresa, vehiculoId }) {
  const items = [];
  if (puedeOperar) items.push({ label: 'Distribución y servicio', action: 'vehiculo-cambiar-distribucion', args: [vehiculoId] });
  if (esAdminEmpresa) items.push({ label: 'Odómetro y ciclo de vida', action: 'openCicloVida', args: [vehiculoId, true] });
  if (esAdminEmpresa) items.push({ label: 'Eliminar vehículo', action: 'vehiculo-eliminar', args: [vehiculoId], peligro: true });
  return items;
}
