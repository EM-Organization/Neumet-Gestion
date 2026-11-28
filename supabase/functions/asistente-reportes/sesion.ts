// Resultados de una pregunta (docs/24 §5 y §6). Cada tool que responde deja sus tablas acá con un id (`r1`, `r2`…):
// el modelo ve una versión compacta y recortada a 30 KB, y los bloques del informe citan el id, así que las cifras
// que se muestran salen de la base y no de lo que el modelo escriba. Nada de esto se guarda entre preguntas.
import type { Fuente, SalidaTool, Sesion } from './contrato.ts';

export const BYTES_MAXIMOS_CONTENIDO = 30 * 1024;

export type Fila = Record<string, unknown>;

export interface Tabla {
  filas: Fila[];
  /** Total exacto en la base, aunque no hayan viajado todas las filas. null si la consulta no lo informa. */
  total?: number | null;
  /** true si quedaron filas sin traer de la base. */
  recortado?: boolean;
}

/** Lo que devuelve una tool: sus tablas (la primera es la principal) y, si los hay, totales exactos. */
export interface Datos {
  tablas: Record<string, Tabla>;
  totales?: Fila;
  desde: string | null;
  hasta: string | null;
  nota?: string;
}

export function crearSesion(): Sesion {
  return { resultados: new Map(), vehiculos: new Map() };
}

const bytes = (texto: string): number => new TextEncoder().encode(texto).length;

/** Las listas cortas (posiciones) se leen como «3, 4, 5»: así sirven igual al modelo y a las tablas del informe. */
function plano(valor: unknown): unknown {
  if (Array.isArray(valor) && valor.every((v) => v === null || typeof v !== 'object')) return valor.join(', ');
  return valor;
}

function normalizar(fila: Fila): Fila {
  return Object.fromEntries(
    Object.entries(fila).filter(([clave]) => clave !== 'cliente_id').map(([clave, valor]) => [clave, plano(valor)]),
  );
}

function columnasDe(filas: Fila[]): string[] {
  const columnas = new Set<string>();
  for (const fila of filas) for (const clave of Object.keys(fila)) columnas.add(clave);
  return [...columnas];
}

/** Los ids de vehículo vistos en los datos: los enlaces del informe solo apuntan a estos. */
function anotarVehiculos(sesion: Sesion, filas: Fila[]): void {
  for (const fila of filas) {
    const id = fila.vehiculo_id;
    const nombre = fila.vehiculo ?? fila.vehiculo_nombre;
    if (typeof id === 'number' && !sesion.vehiculos.has(id)) {
      sesion.vehiculos.set(id, typeof nombre === 'string' ? nombre : '');
    }
  }
}

/**
 * Registra el resultado y arma el mensaje para el modelo. Si no entra en 30 KB se muestran menos filas por tabla
 * (búsqueda binaria: el tamaño crece con las filas); el informe sigue teniendo todas las filas traídas.
 */
export function registrar(sesion: Sesion, tool: string, filtros: string, datos: Datos): SalidaTool {
  const id = `r${sesion.resultados.size + 1}`;
  const tablas = Object.entries(datos.tablas).map(([nombre, t]) => {
    const filas = t.filas.map(normalizar);
    anotarVehiculos(sesion, filas);
    return {
      nombre,
      columnas: columnasDe(filas),
      filas,
      total: t.total ?? null,
      recortado: t.recortado === true,
    };
  });
  const totales = datos.totales ? normalizar(datos.totales) : null;
  sesion.resultados.set(id, { id, tool, filtros, desde: datos.desde, hasta: datos.hasta, tablas, totales });

  const cuerpo = (tope: number) => {
    let recortado = false;
    const salida: Record<string, unknown> = {};
    for (const t of tablas) {
      const mostradas = Math.min(tope, t.filas.length);
      const falta = t.recortado || mostradas < t.filas.length;
      recortado ||= falta;
      salida[t.nombre] = {
        columnas: t.columnas,
        filas: t.filas.slice(0, mostradas).map((f) => t.columnas.map((c) => f[c] ?? null)),
        ...(t.total === null ? {} : { total: t.total }),
        mostradas,
      };
    }
    const contenido = JSON.stringify({
      resultado: id,
      ...(totales ? { totales } : {}),
      ...(datos.nota ? { nota: datos.nota } : {}),
      tablas: salida,
      recortado,
    });
    return { contenido, recortado };
  };

  let menor = 0;
  let mayor = Math.max(0, ...tablas.map((t) => t.filas.length));
  while (menor < mayor) {
    const medio = Math.ceil((menor + mayor) / 2);
    if (bytes(cuerpo(medio).contenido) <= BYTES_MAXIMOS_CONTENIDO) menor = medio;
    else mayor = medio - 1;
  }
  const final = cuerpo(menor);
  const principal = tablas[0];
  const fuente: Fuente = {
    tool,
    desde: datos.desde,
    hasta: datos.hasta,
    filas: Math.min(menor, principal?.filas.length ?? 0),
    total: principal?.total ?? null,
    filtros,
    recortado: final.recortado,
  };
  return { contenido: final.contenido, fuente };
}

// ---- Presentación --------------------------------------------------------------------------------------------------

const TITULOS: Record<string, string> = {
  vehiculo: 'Vehículo',
  vehiculo_nombre: 'Vehículo',
  patente: 'Patente',
  numero_interno: 'N.º interno',
  sucursal: 'Sucursal',
  distribucion: 'Distribución',
  servicio: 'Servicio',
  posicion: 'Posición',
  posiciones_sin_cubierta: 'Posiciones sin neumático',
  sin_cubierta_con_mediciones: 'Sin neumático, con mediciones',
  posiciones_nunca_medidas: 'Nunca medidas',
  posiciones_medicion_vencida: 'Medición vencida',
  fuera_de_distribucion: 'Fuera de la distribución',
  ruedas_esperadas: 'Ruedas esperadas',
  cubiertas_montadas: 'Neumáticos montados',
  auxilio: 'Auxilio',
  ultima_medicion: 'Última medición',
  ultima_medicion_at: 'Última medición',
  rol_eje: 'Eje',
  cubierta: 'Neumático',
  idneumatico: 'Neumático',
  quema: 'Quema',
  numero_quema: 'Quema',
  marca: 'Marca',
  modelo: 'Modelo',
  marca_modelo: 'Marca y modelo',
  medida: 'Medida',
  vida: 'Vida',
  estado: 'Estado',
  huella_minima_mm: 'Huella mínima (mm)',
  minimo: 'Huella mínima (mm)',
  promedio_mm: 'Promedio (mm)',
  promedio: 'Promedio (mm)',
  valor_mm: 'Medida (mm)',
  dias_sin_medir: 'Días sin medir',
  sin_medir: 'Sin medir',
  semanas_hasta_retiro: 'Semanas hasta el retiro',
  km_hasta_retiro: 'Km hasta el retiro',
  tasa_mm_semana: 'Desgaste (mm por semana)',
  tasa_mm_1000km: 'Desgaste (mm cada 1.000 km)',
  fecha: 'Fecha',
  mes: 'Mes',
  tipo: 'Tipo',
  mensaje: 'Detalle',
  severidad: 'Severidad',
  abierta: 'Abierta',
  odometro_km: 'Odómetro (km)',
  km_totales: 'Km totales',
  km_por_mm: 'Km por mm',
  km_totales_promedio: 'Km totales (promedio)',
  km_por_vida_promedio: 'Km por vida (promedio)',
  con_km: 'Neumáticos con km',
  con_km_por_mm: 'Muestra de km por mm',
  bajas: 'Bajas',
  vida_promedio: 'Vida (promedio)',
  clave: 'Grupo',
  grupo: 'Grupo',
  accion: 'Acción',
  prioridad: 'Prioridad',
  cantidad_acciones: 'Acciones',
  cubiertas: 'Neumáticos',
  vehiculos: 'Vehículos',
  filas: 'Cantidad',
  moneda: 'Moneda',
  concepto: 'Concepto',
  monto: 'Monto',
  costo: 'Costo',
  costo_total: 'Costo total',
  cpk: 'Costo por km',
  cpk_ponderado: 'Costo por km ponderado',
  vehiculo_id: 'Vehículo elegido',
  sucursal_id: 'Sucursal elegida',
  costo_por_mm: 'Costo por mm',
  motivo: 'Motivo',
  motivo_baja: 'Motivo de baja',
  fecha_baja: 'Fecha de baja',
  fecha_envio: 'Envío',
  fecha_cierre: 'Cierre',
  proveedor: 'Proveedor',
  nombre: 'Nombre',
  mac: 'Equipo',
  dias_sin_actividad: 'Días sin actividad',
};

/** Título de columna para las personas: el del diccionario o la clave sin guiones bajos. */
export function titulo(clave: string): string {
  if (Object.hasOwn(TITULOS, clave)) return TITULOS[clave];
  const texto = clave.replaceAll('_', ' ').trim();
  return texto === '' ? clave : texto[0].toUpperCase() + texto.slice(1);
}

/** Valores internos que se muestran en palabras. */
const VALORES: Record<string, string> = {
  nuevo: 'Nuevo',
  poco_desgaste: 'Poco desgaste',
  mayor_desgaste: 'Mayor desgaste',
  desgaste_limite: 'Desgaste límite',
  desconocido: 'Desconocido',
  retirar: 'Retirar',
  pasar_atras_ya: 'Pasar atrás ya',
  pasar_atras: 'Pasar atrás',
  alinear: 'Alinear',
  revisar_desgaste_irregular: 'Revisar desgaste irregular',
  primera_rotacion: 'Primera rotación',
  medir: 'Medir',
  registrado_medido: 'Registrado y medido',
  registrado_sin_medir: 'Registrado sin medir',
  no_registrado: 'No registrado',
  direccion: 'Dirección',
  traccion: 'Tracción',
  loco: 'Eje loco',
  montado: 'Montado',
  almacenado: 'En stock',
  reparacion: 'En reparación',
  baja: 'Baja',
  enviado: 'Enviado',
  apto: 'Apto',
  recibido: 'Recibido',
  rechazado: 'Rechazado',
  sin_actividad: 'Sin actividad',
  caido: 'Caído',
  activo: 'Activo',
  nunca: 'Nunca reportó',
};

const PATRON_FECHA_HORA = /^(\d{4}-\d{2}-\d{2})(T| \d{2}:).*$/;
const PATRON_FECHA = /^(\d{4})-(\d{2})-(\d{2})$/;
const NUMERO = new Intl.NumberFormat('es-UY', { maximumFractionDigits: 6 });

/** Una celda como la ve una persona: coma decimal, fechas dd/mm/aaaa en Montevideo y «Sin dato» para lo vacío. */
export function celda(clave: string, valor: unknown): string {
  if (valor === null || valor === undefined || valor === '') return 'Sin dato';
  if (typeof valor === 'boolean') return valor ? 'Sí' : 'No';
  if (typeof valor === 'number') {
    // Los identificadores no llevan separador de miles.
    return clave.endsWith('_id') || clave === 'posicion' || clave === 'vida' ? String(valor) : NUMERO.format(valor);
  }
  if (typeof valor !== 'string') return JSON.stringify(valor).slice(0, 200);
  if (PATRON_FECHA_HORA.test(valor)) {
    const instante = new Date(valor);
    if (!Number.isNaN(instante.getTime())) {
      return celda(
        clave,
        new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Montevideo' }).format(instante),
      );
    }
  }
  const fecha = PATRON_FECHA.exec(valor);
  if (fecha) return `${fecha[3]}/${fecha[2]}/${fecha[1]}`;
  if (['estado', 'accion', 'auxilio', 'rol_eje'].includes(clave) && Object.hasOwn(VALORES, valor)) {
    return VALORES[valor];
  }
  return valor.slice(0, 300);
}
