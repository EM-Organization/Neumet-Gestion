// PURO: bloque «Parque de neumáticos» de Inicio. Las cantidades vienen de parque_neumaticos (grupo, marca,
// recauchutado, n); aquí solo se suman.
export const GRUPOS_PARQUE = Object.freeze([
  { id: '', texto: 'Todos' }, { id: 'montados', texto: 'Montados' }, { id: 'stock', texto: 'En stock' }, { id: 'bajas', texto: 'De baja' },
]);

const suma = filas => filas.reduce((s, f) => s + (Number(f.n) || 0), 0);
const pct = (n, total) => (total ? Math.round((n / total) * 100) : 0);

// Totales por grupo (no cambian con el filtro) y, dentro del grupo elegido, recauchutados frente a primera vida.
export function resumenParque(filas, grupo = '') {
  const todas = filas || [];
  const elegidas = grupo ? todas.filter(f => f.grupo === grupo) : todas;
  const total = suma(elegidas);
  const recap = suma(elegidas.filter(f => f.recauchutado));
  const marcas = new Map();
  for (const f of elegidas) {
    const m = marcas.get(f.marca) || { marca: f.marca, sinRecap: 0, recap: 0, total: 0 };
    m[f.recauchutado ? 'recap' : 'sinRecap'] += Number(f.n) || 0;
    m.total += Number(f.n) || 0;
    marcas.set(f.marca, m);
  }
  const pctRecap = pct(recap, total);
  return {
    porGrupo: Object.fromEntries(GRUPOS_PARQUE.filter(g => g.id).map(g => [g.id, suma(todas.filter(f => f.grupo === g.id))])),
    total, recap, sinRecap: total - recap, pctRecap, pctSinRecap: total ? 100 - pctRecap : 0,
    marcas: [...marcas.values()].sort((a, b) => b.total - a.total || a.marca.localeCompare(b.marca, 'es')),
  };
}
