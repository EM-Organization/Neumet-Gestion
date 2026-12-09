// Escribe en la ruta recibida el listado sintético DESPUÉS de cambios en Emenube (lo usa tests/sql/importar_carga_inicial.sh).
// Cambios respecto de listadoSintetico(): 1016 (ZZB pos 8) vuelve a stock y 1021 (stock) ocupa esa posición; 1017 (ZZC pos 1) y
// 1022 (stock) pasan a DESCARTE; 1008 (auxilio de ZZA) vuelve a stock y 1018 (ZZC pos 2) pasa a ser el auxilio de ZZA; 1030 es nuevo
// en stock y 1031 es nuevo y ocupa la posición 7 de ZZB, que libera 1015 (caso real: un neumático nuevo entra a una posición que se libera en la misma sincronización).
import { writeFileSync } from 'node:fs';
import { CABECERA, escribirXlsx, fila, listadoSintetico } from './xlsx-sintetico.mjs';

const ix = Object.fromEntries(CABECERA.map((c, i) => [c, i]));
export function listadoTrasCambios() {
  const t = listadoSintetico();
  const por = (cod) => t.find((f, i) => i > 0 && f[ix.CODIGO] === cod && f[ix['ESTADO ACTUAL']] === (cod === '1000' ? 'montado' : f[ix['ESTADO ACTUAL']]));
  const aStock = (cod, dep) => { const f = por(cod); f[ix['ESTADO ACTUAL']] = 'en deposito'; f[ix.DEPOSITO] = dep; f[ix.INTERNO] = ''; f[ix.POSICION] = ''; };
  const montar = (cod, interno, pos) => { const f = por(cod); f[ix['ESTADO ACTUAL']] = 'montado'; f[ix.DEPOSITO] = ''; f[ix.INTERNO] = interno; f[ix.POSICION] = String(pos); };
  aStock('1016', 'DEPOSITO GOMERIA'); montar('1021', 'ZZB0002 | 22', 8);
  aStock('1017', 'DESCARTE'); aStock('1022', 'DESCARTE');
  aStock('1008', 'DEPOSITO GOMERIA'); montar('1018', ' ZZA0001 | 11 ', 9);
  aStock('1015', 'DEPOSITO GOMERIA');
  t.push(fila({ CODIGO: '1031', 'ESTADO ACTUAL': 'montado', INTERNO: 'ZZB0002 | 22', POSICION: '7', 'FECHA MONTAJE': '15/03/2026' }));
  t.push(fila({ CODIGO: '1030', 'ESTADO ACTUAL': 'en deposito', DEPOSITO: 'DEPOSITO GOMERIA' }));
  return t;
}
if (process.argv[2]) writeFileSync(process.argv[2], escribirXlsx(listadoTrasCambios()));
