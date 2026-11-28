// Tools de lectura del asistente (docs/24 §4 y §5). Ninguna escribe: son `select` o RPC de lectura con el JWT del
// usuario, así que la RLS y los privilegios por columna siguen aplicando aunque la validación falle.
import type { Contexto, DefTool, Rest, ResultadoRest, SalidaTool, Sesion } from './contrato.ts';
import {
  bien,
  type Campo,
  type Campos,
  esObjeto,
  esquemaDe,
  type Intento,
  mal,
  parsearArgumentos,
  validar,
  type Valores,
} from './campos.ts';
import { GUIA } from './guia.ts';
import { esInforme, herramientasInforme, informar } from './informe.ts';
import { celda, type Datos, type Fila, registrar, titulo } from './sesion.ts';

/** Filas por página que se piden a la base y páginas que se encadenan: hasta 2000 filas por consulta. */
export const PAGINA = 400;
export const PAGINAS_MAXIMAS = 5;
const PAGINA_PLAN = 200;
const DIAS_MAXIMOS_PERIODO = 730;
const CUBIERTAS_MAXIMAS = 5;
const EVENTOS_MAXIMOS = 20;
const MILISEGUNDOS_DIA = 86_400_000;

const ESTADOS = ['nuevo', 'poco_desgaste', 'mayor_desgaste', 'desgaste_limite', 'desconocido'];
const TIPOS_ALERTA = ['limite', 'direccion_aviso', 'direccion_limite', 'irregular', 'lateral', 'swap', 'km_por_mm'];
const TIPOS_EVENTO = [
  'montaje',
  'desmontaje',
  'rotacion',
  'reparacion',
  'reencauche',
  'baja',
  'inspeccion',
  'alineacion',
  'rotacion_disco',
];
const GRUPOS_CPK = ['marca', 'modelo', 'sucursal', 'vida', 'banda'];
const GRUPOS_BAJA = ['marca', 'modelo', 'motivo', 'vida'];
export const TEMAS = [
  'posiciones',
  'vehiculos',
  'mediciones',
  'alertas',
  'cubiertas',
  'movimientos',
  'recauchutados',
  'dispositivos',
  'costos',
];
const OPERADORES = [
  'igual',
  'distinto',
  'mayor',
  'menor',
  'mayor_igual',
  'menor_igual',
  'contiene',
  'en',
  'vacio',
  'no_vacio',
];

const PATRON_QUEMA = /^[A-Za-z0-9 /-]+$/;

export interface Herramienta {
  nombre: string;
  descripcion: string;
  /** Texto del paso en curso que ve la persona. */
  paso: string;
  campos: Campos;
  disponible: (ctx: Contexto) => boolean;
  ejecutar: (valores: Valores, ctx: Contexto, rest: Rest, sesion: Sesion) => Promise<Intento<Datos>>;
}

const conCostos = (ctx: Contexto) => ctx.costosVisibles;
// Bajas y recauchutados: la RLS no se los muestra al perfil de sucursal, y un cero sería engañoso.
const sinSucursal = (ctx: Contexto) => ctx.rol !== 'sucursal';
const todos = () => true;

const entero = (descripcion: string, maximo = Number.MAX_SAFE_INTEGER): Campo => ({
  tipo: 'entero',
  descripcion,
  minimo: 1,
  maximo,
});
const CAMPO_VEHICULO = entero('Id interno del vehículo (columna vehiculo_id).');
const CAMPO_SUCURSAL = entero('Id de la sucursal (columna sucursal_id).');
const CAMPO_LIMITE = entero(
  `Máximo de filas a devolver, de 1 a ${PAGINA}. Sin límite se traen todas (hasta ${PAGINA * PAGINAS_MAXIMAS}).`,
  PAGINA,
);
const CAMPO_DESDE: Campo = { tipo: 'fecha', descripcion: 'Primer día del período, YYYY-MM-DD.' };
const CAMPO_HASTA: Campo = { tipo: 'fecha', descripcion: 'Último día del período, YYYY-MM-DD. Incluido.' };

// ---- Lectura -------------------------------------------------------------------------------------------------------

export function falloDe(r: Extract<ResultadoRest, { ok: false }>): Intento<never> {
  // Solo se pasa el mensaje que la base redacta para quien consulta (22023); el resto no se expone.
  if (r.code === '42501') return mal('sin_permiso');
  if (r.code === '22023') return mal('argumento_invalido', r.mensaje);
  return mal('consulta_fallida');
}

async function leer(pendiente: Promise<ResultadoRest>): Promise<Intento<Fila[]>> {
  const r = await pendiente;
  return r.ok ? bien(r.filas as Fila[]) : falloDe(r);
}

/** Una RPC que devuelve un único objeto JSON. */
async function leerObjeto(rest: Rest, fn: string, args: Record<string, unknown>): Promise<Intento<Fila>> {
  const r = await leer(rest.rpc(fn, args));
  if (!r.ok) return r;
  return esObjeto(r.valor[0]) ? bien(r.valor[0] as Fila) : mal('consulta_fallida');
}

const lista = (v: unknown): Fila[] => (Array.isArray(v) ? (v as Fila[]) : []);
const numero = (v: unknown): number | null => (typeof v === 'number' ? v : null);

/** Encadena páginas mientras la RPC informe `hay_mas`, y junta las filas de `clave`. */
async function paginar(
  clave: string,
  paginas: number,
  pedir: (pagina: number) => Promise<Intento<Fila>>,
): Promise<Intento<{ primera: Fila; filas: Fila[]; hayMas: boolean }>> {
  const filas: Fila[] = [];
  let primera: Fila | null = null;
  let hayMas = false;
  for (let pagina = 1; pagina <= paginas; pagina++) {
    const r = await pedir(pagina);
    if (!r.ok) return r;
    primera ??= r.valor;
    filas.push(...lista(r.valor[clave]));
    hayMas = r.valor.hay_mas === true;
    if (!hayMas) break;
  }
  return bien({ primera: primera!, filas, hayMas });
}

interface Filtro {
  campo: string;
  op: string;
  valor?: unknown;
}

interface Consulta {
  tema: string;
  campos?: string[];
  filtros?: Filtro[];
  agrupar?: string[];
  metricas?: string[];
  orden?: Array<{ campo: string; dir?: string }>;
  limite?: number;
  pagina?: number;
}

const OPERADOR_TEXTO: Record<string, string> = {
  igual: ':',
  distinto: ' distinto de',
  mayor: ' mayor que',
  menor: ' menor que',
  mayor_igual: ' desde',
  menor_igual: ' hasta',
};

/** Un filtro como lo lee una persona: títulos de columna y valores en palabras, sin nombres internos. */
function filtroEnPalabras(campo: string, op: string, valor: unknown): string {
  const valores = valor === undefined ? [] : Array.isArray(valor) ? valor : [valor];
  const texto = valores.map((v) => celda(campo, v)).join(', ');
  const operador = OPERADOR_TEXTO[op] ?? ` ${op.replaceAll('_', ' ')}`;
  return `${titulo(campo)}${operador}${texto === '' ? '' : ` ${texto}`}`;
}

const describirFiltros = (filtros: Filtro[]): string =>
  filtros.map((f) => filtroEnPalabras(f.campo, f.op, f.valor)).join('; ');

/** Consulta del catálogo (RPC asistente_consultar). Sin `limite` ni `pagina` trae todas las páginas. */
export async function consultarCatalogo(
  rest: Rest,
  ctx: Contexto,
  consulta: Consulta,
  periodo: { desde: string | null; hasta: string | null } = { desde: null, hasta: null },
): Promise<Intento<Datos>> {
  const unaPagina = consulta.limite !== undefined || consulta.pagina !== undefined;
  const r = await paginar(
    'filas',
    unaPagina ? 1 : PAGINAS_MAXIMAS,
    (pagina) =>
      leerObjeto(rest, 'asistente_consultar', {
        p_cliente_id: ctx.clienteId,
        p_consulta: unaPagina ? consulta : { ...consulta, limite: PAGINA, pagina },
      }),
  );
  if (!r.ok) return r;
  const { primera, filas, hayMas } = r.valor;
  const agrupada = primera.total_grupos !== null && primera.total_grupos !== undefined;
  const totales: Fila = { total_filas: primera.total_filas };
  if (primera.total_vehiculos !== null) totales.total_vehiculos = primera.total_vehiculos;
  if (agrupada) totales.total_grupos = primera.total_grupos;
  return bien({
    tablas: {
      filas: { filas, total: numero(agrupada ? primera.total_grupos : primera.total_filas), recortado: hayMas },
    },
    totales,
    ...periodo,
  });
}

/** Describe los filtros de una llamada para la fuente que ve la persona. */
export function describir(nombre: string, valores: Valores): string {
  const partes: string[] = [];
  for (const [clave, valor] of Object.entries(valores)) {
    if (['desde', 'hasta', 'limite', 'pagina', 'campos', 'orden'].includes(clave)) continue;
    if (nombre === 'consultar_datos' && clave === 'filtros') partes.push(describirFiltros(valor as Filtro[]));
    else partes.push(filtroEnPalabras(clave, 'igual', valor));
  }
  return partes.join('; ').slice(0, 300);
}

// ---- Validadores de estructuras ------------------------------------------------------------------------------------

const textoCorto = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 60;

function listaDe<T>(maximo: number, leerUno: (v: unknown) => T | undefined): (bruto: unknown) => T[] | undefined {
  return (bruto) => {
    if (!Array.isArray(bruto) || bruto.length > maximo) return undefined;
    const salida = bruto.map(leerUno);
    return salida.every((v) => v !== undefined) ? (salida as T[]) : undefined;
  };
}

const nombres = (maximo: number, descripcion: string): Campo => ({
  tipo: 'json',
  descripcion,
  esquema: { type: 'array', items: { type: 'string' }, maxItems: maximo },
  validar: listaDe(maximo, (v) => (textoCorto(v) ? v : undefined)),
});

const CAMPO_FILTROS: Campo = {
  tipo: 'json',
  descripcion:
    'Condiciones que deben cumplirse todas. El operador en lleva una lista en valor; vacio y no_vacio, nada.',
  esquema: {
    type: 'array',
    maxItems: 12,
    items: {
      type: 'object',
      properties: {
        campo: { type: 'string' },
        op: { type: 'string', enum: OPERADORES },
        valor: { type: ['string', 'number', 'boolean', 'array'] },
      },
      required: ['campo'],
      additionalProperties: false,
    },
  },
  validar: listaDe<Filtro>(12, (v) => {
    if (!esObjeto(v) || !textoCorto(v.campo)) return undefined;
    const op = v.op ?? 'igual';
    if (typeof op !== 'string' || !OPERADORES.includes(op)) return undefined;
    return { campo: v.campo, op, ...(v.valor === undefined || v.valor === null ? {} : { valor: v.valor }) };
  }),
};

const CAMPO_ORDEN: Campo = {
  tipo: 'json',
  descripcion: 'Orden del resultado: hasta 3 criterios. Con agrupar o metricas se ordena por esas columnas.',
  esquema: {
    type: 'array',
    maxItems: 3,
    items: {
      type: 'object',
      properties: { campo: { type: 'string' }, dir: { type: 'string', enum: ['asc', 'desc'] } },
      required: ['campo'],
      additionalProperties: false,
    },
  },
  validar: listaDe(3, (v) => {
    if (!esObjeto(v) || !textoCorto(v.campo)) return undefined;
    return { campo: v.campo, dir: v.dir === 'desc' ? 'desc' : 'asc' };
  }),
};

// ---- Tools ---------------------------------------------------------------------------------------------------------

const consultarDatos: Herramienta = {
  nombre: 'consultar_datos',
  descripcion:
    'Consulta general de la flota: elegir un tema, filtrar, listar campos o agrupar con métricas. Devuelve totales ' +
    'exactos de todo lo que cumple los filtros. Usarla cuando ninguna otra tool responde directamente.',
  paso: 'Consultando los datos de la flota',
  campos: {
    tema: { tipo: 'enum', descripcion: 'Qué se consulta.', valores: TEMAS, requerido: true },
    campos: nombres(14, 'Columnas del detalle. No combinar con agrupar ni metricas.'),
    filtros: CAMPO_FILTROS,
    agrupar: nombres(3, 'Campos por los que agrupar.'),
    metricas: nombres(8, 'Métricas del tema.'),
    orden: CAMPO_ORDEN,
    limite: CAMPO_LIMITE,
    pagina: entero('Página, desde 1.', 1000),
  },
  disponible: todos,
  ejecutar: (valores, ctx, rest) => {
    if (valores.tema === 'costos' && !ctx.costosVisibles) return Promise.resolve(mal('sin_permiso'));
    if (valores.tema === 'recauchutados' && ctx.rol === 'sucursal') return Promise.resolve(mal('sin_permiso'));
    return consultarCatalogo(rest, ctx, valores as unknown as Consulta);
  },
};

const filtro = (campo: string, op: string, valor?: unknown): Filtro =>
  valor === undefined ? { campo, op } : { campo, op, valor };

function filtrosDe(valores: Valores, mapa: Array<[string, string, string]>): Filtro[] {
  return mapa.flatMap(([argumento, campo, op]) =>
    valores[argumento] === undefined ? [] : [filtro(campo, op, valores[argumento])]
  );
}

const estadoFlota: Herramienta = {
  nombre: 'estado_flota',
  descripcion: 'Posiciones con su cubierta montada y estado (nuevo, poco_desgaste, mayor_desgaste, desgaste_limite o ' +
    'desconocido), huella mínima y promedio en mm, días sin medir, desgaste en mm por semana y semanas hasta el ' +
    'retiro. Totales exactos. Para saber qué vehículos tienen faltantes usar cobertura_flota.',
  paso: 'Revisando el estado de la flota',
  campos: {
    vehiculo_id: CAMPO_VEHICULO,
    sucursal_id: CAMPO_SUCURSAL,
    estado: { tipo: 'enum', descripcion: 'Filtra por estado.', valores: ESTADOS },
    rol_eje: { tipo: 'enum', descripcion: 'Eje.', valores: ['direccion', 'traccion', 'loco', 'auxilio'] },
    sin_medir: { tipo: 'booleano', descripcion: 'true: solo las que no tienen medición vigente.' },
    dias_sin_medir_minimo: entero('Solo con al menos estos días desde la última medición.', 3650),
    limite: CAMPO_LIMITE,
  },
  disponible: todos,
  ejecutar: (valores, ctx, rest) =>
    consultarCatalogo(rest, ctx, {
      tema: 'posiciones',
      campos: [
        'vehiculo_id',
        'vehiculo',
        'patente',
        'posicion',
        'rol_eje',
        'cubierta',
        'marca',
        'modelo',
        'estado',
        'huella_minima_mm',
        'ultima_medicion',
        'dias_sin_medir',
        'semanas_hasta_retiro',
      ],
      filtros: filtrosDe(valores, [
        ['vehiculo_id', 'vehiculo_id', 'igual'],
        ['sucursal_id', 'sucursal_id', 'igual'],
        ['estado', 'estado', 'igual'],
        ['rol_eje', 'rol_eje', 'igual'],
        ['sin_medir', 'sin_medir', 'igual'],
        ['dias_sin_medir_minimo', 'dias_sin_medir', 'mayor_igual'],
      ]),
      ...(valores.limite === undefined ? {} : { limite: valores.limite as number }),
    }),
};

const alertasActivas: Herramienta = {
  nombre: 'alertas_activas',
  descripcion:
    'Alertas no resueltas (abiertas o reconocidas), de la más severa a la menos severa. severidad 3 es límite ' +
    '(rojo); 2 el resto (amarillo). mensaje trae la medida en mm o km.',
  paso: 'Revisando las alertas',
  campos: {
    tipo: { tipo: 'enum', descripcion: 'Filtra por tipo de alerta.', valores: TIPOS_ALERTA },
    vehiculo_id: CAMPO_VEHICULO,
    sucursal_id: CAMPO_SUCURSAL,
    limite: CAMPO_LIMITE,
  },
  disponible: todos,
  ejecutar: (valores, ctx, rest) =>
    consultarCatalogo(rest, ctx, {
      tema: 'alertas',
      campos: ['vehiculo_id', 'vehiculo', 'patente', 'posicion', 'cubierta', 'tipo', 'severidad', 'mensaje', 'abierta'],
      filtros: filtrosDe(valores, [
        ['tipo', 'tipo', 'igual'],
        ['vehiculo_id', 'vehiculo_id', 'igual'],
        ['sucursal_id', 'sucursal_id', 'igual'],
      ]),
      ...(valores.limite === undefined ? {} : { limite: valores.limite as number }),
    }),
};

function periodoValido(desde: string, hasta: string): boolean {
  if (desde > hasta) return false;
  return (Date.parse(hasta) - Date.parse(desde)) / MILISEGUNDOS_DIA <= DIAS_MAXIMOS_PERIODO;
}

const medicionesRecientes: Herramienta = {
  nombre: 'mediciones_recientes',
  descripcion:
    'Mediciones de un período, de la más reciente a la más antigua. mm1 a mm3 son las huellas, en mm; odometro_km ' +
    'en km. desde y hasta incluyen sus días; el rango máximo es de 730 días.',
  paso: 'Revisando las mediciones',
  campos: {
    desde: { ...CAMPO_DESDE, requerido: true },
    hasta: { ...CAMPO_HASTA, requerido: true },
    vehiculo_id: CAMPO_VEHICULO,
    limite: CAMPO_LIMITE,
  },
  disponible: todos,
  ejecutar: (valores, ctx, rest) => {
    const desde = valores.desde as string;
    const hasta = valores.hasta as string;
    if (!periodoValido(desde, hasta)) return Promise.resolve(mal('argumento_invalido', 'hasta'));
    return consultarCatalogo(rest, ctx, {
      tema: 'mediciones',
      campos: [
        'vehiculo_id',
        'fecha',
        'vehiculo',
        'patente',
        'posicion',
        'cubierta',
        'mm1',
        'mm2',
        'mm3',
        'huella_minima_mm',
        'odometro_km',
      ],
      filtros: [
        filtro('fecha', 'mayor_igual', desde),
        filtro('fecha', 'menor_igual', hasta),
        ...filtrosDe(valores, [['vehiculo_id', 'vehiculo_id', 'igual']]),
      ],
      ...(valores.limite === undefined ? {} : { limite: valores.limite as number }),
    }, { desde, hasta });
  },
};

const vehiculosListar: Herramienta = {
  nombre: 'vehiculos_listar',
  descripcion:
    'Vehículos del cliente con vehiculo_id, nombre, patente, número interno, distribución, servicio, sucursal, ' +
    'ruedas esperadas y cubiertas montadas. texto busca en el nombre, la patente o el número.',
  paso: 'Buscando vehículos',
  campos: {
    texto: { tipo: 'texto', descripcion: 'Parte del nombre, la patente o el número.', maximo: 40 },
    sucursal_id: CAMPO_SUCURSAL,
    limite: CAMPO_LIMITE,
  },
  disponible: todos,
  ejecutar: async (valores, ctx, rest) => {
    const base: Consulta = {
      tema: 'vehiculos',
      campos: [
        'vehiculo_id',
        'vehiculo',
        'patente',
        'numero_interno',
        'distribucion',
        'servicio',
        'sucursal_id',
        'sucursal',
        'ruedas_esperadas',
        'cubiertas_montadas',
        'activo',
      ],
      filtros: filtrosDe(valores, [['sucursal_id', 'sucursal_id', 'igual']]),
      ...(valores.limite === undefined ? {} : { limite: valores.limite as number }),
    };
    if (typeof valores.texto !== 'string') return consultarCatalogo(rest, ctx, base);
    // La búsqueda prueba los tres campos en orden y devuelve el primero que encuentre algo.
    let ultimo: Intento<Datos> = mal('consulta_fallida');
    for (const campo of ['vehiculo', 'patente', 'numero_interno']) {
      ultimo = await consultarCatalogo(rest, ctx, {
        ...base,
        filtros: [...base.filtros!, filtro(campo, 'contiene', valores.texto)],
      });
      if (!ultimo.ok || ultimo.valor.tablas.filas.filas.length > 0) return ultimo;
    }
    return ultimo;
  },
};

const historialMovimientos: Herramienta = {
  nombre: 'historial_movimientos',
  descripcion:
    'Movimientos de cubiertas (montaje, desmontaje, rotación, reparación, recauchutado, baja, alineación), del más ' +
    'reciente al más antiguo, con posiciones, odómetro y motivo. Filtrar por vehículo, quema, tipo o fechas.',
  paso: 'Revisando el historial de movimientos',
  campos: {
    vehiculo_id: CAMPO_VEHICULO,
    quema: { tipo: 'texto', descripcion: 'Número de quema exacto.', maximo: 30, patron: PATRON_QUEMA },
    tipo: { tipo: 'enum', descripcion: 'Tipo de movimiento.', valores: TIPOS_EVENTO },
    desde: CAMPO_DESDE,
    hasta: CAMPO_HASTA,
    limite: CAMPO_LIMITE,
  },
  disponible: todos,
  ejecutar: (valores, ctx, rest) =>
    consultarCatalogo(rest, ctx, {
      tema: 'movimientos',
      campos: [
        'vehiculo_id',
        'fecha',
        'tipo',
        'vehiculo',
        'patente',
        'quema',
        'marca',
        'posicion_origen',
        'posicion_destino',
        'odometro_km',
        'motivo',
      ],
      filtros: filtrosDe(valores, [
        ['vehiculo_id', 'vehiculo_id', 'igual'],
        ['quema', 'quema', 'igual'],
        ['tipo', 'tipo', 'igual'],
        ['desde', 'fecha', 'mayor_igual'],
        ['hasta', 'fecha', 'menor_igual'],
      ]),
      ...(valores.limite === undefined ? {} : { limite: valores.limite as number }),
    }, {
      desde: (valores.desde as string | undefined) ?? null,
      hasta: (valores.hasta as string | undefined) ?? null,
    }),
};

const coberturaFlota: Herramienta = {
  nombre: 'cobertura_flota',
  descripcion:
    'Faltantes por vehículo: posiciones sin cubierta registrada (aclarando cuáles tienen mediciones), cubiertas ' +
    'montadas nunca medidas o con la medición vencida, auxilio aparte y vehículos sin distribución en otra lista. ' +
    'Totales exactos de toda la flota. Es la tool para «vehículos sin neumático asignado» o «sin medición».',
  paso: 'Revisando faltantes por vehículo',
  campos: {
    solo_faltantes: { tipo: 'booleano', descripcion: 'true (por defecto): solo vehículos con algún faltante.' },
    sucursal_id: CAMPO_SUCURSAL,
    vehiculo_id: CAMPO_VEHICULO,
  },
  disponible: todos,
  ejecutar: async (valores, ctx, rest) => {
    const r = await paginar('vehiculos', PAGINAS_MAXIMAS, (pagina) =>
      leerObjeto(rest, 'cobertura_flota', {
        p_cliente_id: ctx.clienteId,
        p_solo_faltantes: valores.solo_faltantes ?? valores.vehiculo_id === undefined,
        p_sucursal_id: valores.sucursal_id ?? null,
        p_vehiculo_id: valores.vehiculo_id ?? null,
        p_limite: PAGINA,
        p_pagina: pagina,
      }));
    if (!r.ok) return r;
    const { primera, filas, hayMas } = r.valor;
    const totales = (primera.totales ?? {}) as Fila;
    const sinDistribucion = lista(primera.sin_distribucion);
    return bien({
      tablas: {
        vehiculos: { filas, total: numero(primera.total_vehiculos_lista), recortado: hayMas },
        sin_distribucion: { filas: sinDistribucion, total: numero(totales.vehiculos_sin_distribucion) },
      },
      totales,
      desde: null,
      hasta: null,
    });
  },
};

const planDeTrabajo: Herramienta = {
  nombre: 'plan_de_trabajo',
  descripcion:
    'Trabajos sugeridos por vehículo, priorizados: retirar, pasar atrás, alinear, revisar desgaste irregular, ' +
    'primera rotación y medir. No incluye el auxilio.',
  paso: 'Armando el plan de trabajo',
  campos: { vehiculo_id: CAMPO_VEHICULO, sucursal_id: CAMPO_SUCURSAL },
  disponible: todos,
  ejecutar: async (valores, ctx, rest) => {
    const r = await paginar('vehiculos', PAGINAS_MAXIMAS, (pagina) =>
      leerObjeto(rest, 'plan_de_trabajo', {
        p_cliente_id: ctx.clienteId,
        p_sucursal_id: valores.sucursal_id ?? null,
        p_vehiculo_id: valores.vehiculo_id ?? null,
        p_limite: PAGINA_PLAN,
        p_pagina: pagina,
      }));
    if (!r.ok) return r;
    const { primera, filas, hayMas } = r.valor;
    const totales = (primera.totales ?? {}) as Fila;
    const porAccion = esObjeto(totales.por_accion) ? totales.por_accion : {};
    const acciones = filas.flatMap((v) =>
      lista(v.acciones).map((a) => ({
        vehiculo_id: v.vehiculo_id,
        vehiculo: v.vehiculo,
        patente: v.patente,
        sucursal: v.sucursal,
        ...a,
      }))
    );
    return bien({
      tablas: {
        acciones: { filas: acciones, total: numero(totales.acciones), recortado: hayMas },
        por_vehiculo: {
          filas: filas.map(({ acciones: _acciones, ...resto }) => resto),
          total: numero(totales.vehiculos_con_acciones),
          recortado: hayMas,
        },
        por_accion: { filas: Object.entries(porAccion).map(([accion, cantidad]) => ({ accion, filas: cantidad })) },
      },
      totales: { vehiculos_con_acciones: totales.vehiculos_con_acciones, acciones: totales.acciones },
      desde: null,
      hasta: null,
    });
  },
};

const proyeccionRetiros: Herramienta = {
  nombre: 'proyeccion_retiros',
  descripcion:
    'Cubiertas montadas que llegan al límite de retiro dentro de N semanas o N km (sin indicar nada, 8 semanas), ' +
    'resumidas por medida y sucursal. Informa cuántas no tienen datos suficientes para proyectar.',
  paso: 'Proyectando retiros',
  campos: {
    semanas: entero('Horizonte en semanas.', 104),
    km: entero('Horizonte en km.', 1_000_000),
    sucursal_id: CAMPO_SUCURSAL,
  },
  disponible: todos,
  ejecutar: async (valores, ctx, rest) => {
    const r = await leerObjeto(rest, 'proyeccion_retiros', {
      p_cliente_id: ctx.clienteId,
      p_semanas: valores.semanas ?? null,
      p_km: valores.km ?? null,
      p_sucursal_id: valores.sucursal_id ?? null,
      p_limite: PAGINA,
    });
    if (!r.ok) return r;
    const totales = (r.valor.totales ?? {}) as Fila;
    return bien({
      tablas: {
        cubiertas: {
          filas: lista(r.valor.cubiertas),
          total: numero(totales.cubiertas_a_retirar),
          recortado: r.valor.hay_mas === true,
        },
        por_medida_y_sucursal: { filas: lista(r.valor.por_medida_y_sucursal) },
      },
      totales: { ...totales, ...(r.valor.criterio as Fila) },
      desde: null,
      hasta: null,
    });
  },
};

const bajasYRenovaciones: Herramienta = {
  nombre: 'bajas_y_renovaciones',
  descripcion:
    'Bajas de cubiertas del período (con motivo y km) y envíos a recauchutado del mismo período con su estado.',
  paso: 'Revisando bajas y recauchutados',
  campos: { desde: CAMPO_DESDE, hasta: CAMPO_HASTA },
  disponible: sinSucursal,
  ejecutar: async (valores, ctx, rest) => {
    const periodo = {
      desde: (valores.desde as string | undefined) ?? null,
      hasta: (valores.hasta as string | undefined) ?? null,
    };
    const rango = (campo: string) =>
      filtrosDe(valores, [['desde', campo, 'mayor_igual'], ['hasta', campo, 'menor_igual']]);
    const bajas: Consulta = { tema: 'cubiertas', filtros: [filtro('estado', 'igual', 'baja'), ...rango('fecha_baja')] };
    const consultas: Array<[string, Consulta]> = [
      ['bajas', {
        ...bajas,
        campos: ['quema', 'marca', 'modelo', 'medida', 'vida', 'fecha_baja', 'motivo_baja', 'km_totales'],
        orden: [{ campo: 'fecha_baja', dir: 'desc' }],
      }],
      ['por_motivo', { ...bajas, agrupar: ['motivo_baja'], metricas: ['cubiertas', 'km_promedio'] }],
      ['recauchutados', {
        tema: 'recauchutados',
        filtros: rango('fecha_envio'),
        campos: ['quema', 'marca', 'proveedor', 'estado', 'vida_nueva', 'fecha_envio', 'fecha_cierre', 'motivo'],
      }],
    ];
    const tablas: Datos['tablas'] = {};
    const totales: Fila = {};
    for (const [nombre, consulta] of consultas) {
      const r = await consultarCatalogo(rest, ctx, consulta);
      if (!r.ok) return r;
      tablas[nombre] = r.valor.tablas.filas;
      if (nombre !== 'por_motivo') totales[`total_${nombre}`] = r.valor.totales?.total_filas;
    }
    return bien({ tablas, totales, ...periodo });
  },
};

const calidadDeDatos: Herramienta = {
  nombre: 'calidad_de_datos',
  descripcion:
    'Problemas en los datos: mediciones sospechosas, sin vehículo o sin odómetro, odómetros anómalos, posiciones ' +
    'medidas sin cubierta registrada y medidores sin reportar.',
  paso: 'Revisando la calidad de los datos',
  campos: { dias: entero('Días hacia atrás que se revisan. Por defecto 90.', DIAS_MAXIMOS_PERIODO) },
  disponible: todos,
  ejecutar: async (valores, ctx, rest) => {
    const r = await leerObjeto(rest, 'calidad_de_datos', {
      p_cliente_id: ctx.clienteId,
      p_dias: valores.dias ?? 90,
    });
    if (!r.ok) return r;
    const totales = (r.valor.totales ?? {}) as Fila;
    const tabla = (clave: string, total: string) => ({ filas: lista(r.valor[clave]), total: numero(totales[total]) });
    return bien({
      tablas: {
        sospechosas: tabla('sospechosas', 'mediciones_sospechosas'),
        odometro_anomalo: tabla('odometro_anomalo', 'cubiertas_con_odometro_anomalo'),
        posiciones_sin_cubierta: tabla('posiciones_sin_cubierta', 'posiciones_medidas_sin_cubierta'),
        dispositivos: tabla('dispositivos', 'dispositivos_sin_reportar'),
      },
      totales: { ...totales, dias: r.valor.dias },
      desde: null,
      hasta: null,
    });
  },
};

const cpkPorGrupo: Herramienta = {
  nombre: 'cpk_por_grupo',
  descripcion:
    'Costo por km (CPK) ponderado por grupo: marca, modelo, sucursal, vida (0 banda original, 1 o más recauchutado) ' +
    'o banda. desde y hasta filtran las cubiertas dadas de alta en ese rango. Una fila por grupo y moneda; ' +
    'muestra_baja indica menos de 5 cubiertas. Solo para quien ve costos.',
  paso: 'Calculando el costo por km',
  campos: {
    grupo: { tipo: 'enum', descripcion: 'Agrupa por este campo.', valores: GRUPOS_CPK, requerido: true },
    desde: { ...CAMPO_DESDE, descripcion: 'Alta de las cubiertas desde este día, YYYY-MM-DD.' },
    hasta: { ...CAMPO_HASTA, descripcion: 'Alta de las cubiertas hasta este día, YYYY-MM-DD.' },
  },
  // Costos y CPK solo para quien ve precios (docs/24 §5): el perfil de sucursal recibe «sin permiso», no ceros.
  disponible: conCostos,
  ejecutar: async (valores, ctx, rest) => {
    const desde = (valores.desde as string | undefined) ?? null;
    const hasta = (valores.hasta as string | undefined) ?? null;
    if (desde !== null && hasta !== null && !periodoValido(desde, hasta)) return mal('argumento_invalido', 'hasta');
    const r = await leer(
      rest.rpc('cpk_por_grupo', {
        p_grupo: valores.grupo,
        p_desde: desde,
        p_hasta: hasta,
        p_cliente_id: ctx.clienteId,
      }),
    );
    if (!r.ok) return r;
    return bien({ tablas: { grupos: { filas: r.valor, total: r.valor.length } }, desde, hasta });
  },
};

/** Las secciones de `reporte_periodo` como tablas citables, con el período anterior si lo hay. */
function tablasDeReporte(reporte: Fila): Datos['tablas'] {
  const periodos: Array<[string, Fila]> = [['actual', reporte.actual as Fila]];
  if (esObjeto(reporte.anterior)) periodos.push(['anterior', reporte.anterior]);
  const resumen: Fila[] = [];
  const costos: Fila[] = [];
  const cpk: Fila[] = [];
  const top: Fila[] = [];
  for (const [nombre, p] of periodos) {
    const km = (p.km_por_mm ?? {}) as Fila;
    const ahorro = (p.ahorro ?? {}) as Fila;
    resumen.push({
      periodo: nombre,
      desde: p.desde,
      hasta: p.hasta,
      km_por_mm: km.valor,
      muestra_km_por_mm: km.cubiertas,
      bajas: p.bajas,
      renovadas: p.renovadas,
      nuevas_ingresadas: p.nuevas_ingresadas,
      renovacion_porcentaje: p.renovacion_porcentaje,
      ahorro: ahorro.valor,
      moneda_ahorro: ahorro.moneda ?? null,
      ahorro_nota: ahorro.motivo === 'sin_precio_referencia'
        ? 'Falta el precio de referencia de un neumático nuevo'
        : (Number(ahorro.renovadas_sin_costo) > 0 ? `${ahorro.renovadas_sin_costo} renovadas sin costo cargado` : null),
    });
    costos.push(...lista(p.costos).map((c) => ({ periodo: nombre, ...c })));
    cpk.push(...lista(p.cpk).map((c) => ({ periodo: nombre, ...c })));
    top.push(...lista(p.top_marca_modelo).map((c) => ({ periodo: nombre, ...c })));
  }
  return {
    resumen: { filas: resumen },
    costos: { filas: costos },
    cpk: { filas: cpk },
    top_marca_modelo: { filas: top },
  };
}

const reportePeriodo: Herramienta = {
  nombre: 'reporte_periodo',
  descripcion:
    'Reporte mensual o trimestral: km por mm, costos por concepto y moneda, CPK y costo por mm de las bajas, ' +
    'porcentaje de renovación, ahorro por recauchutado y mejores 5 de marca y modelo. El trimestral incluye el ' +
    'trimestre anterior.',
  paso: 'Calculando el reporte del período',
  campos: {
    tipo: { tipo: 'enum', descripcion: 'Tipo de reporte.', valores: ['mensual', 'trimestral'], requerido: true },
    periodo: {
      tipo: 'texto',
      descripcion: 'AAAA-MM para mensual (2026-10) o AAAA-Tn para trimestral (2026-T3).',
      maximo: 7,
      patron: /^20\d{2}-(0[1-9]|1[0-2]|T[1-4])$/,
      requerido: true,
    },
  },
  disponible: conCostos,
  ejecutar: async (valores, ctx, rest) => {
    const r = await leerObjeto(rest, 'reporte_periodo', {
      p_cliente_id: ctx.clienteId,
      p_tipo: valores.tipo,
      p_periodo: valores.periodo,
    });
    if (!r.ok) return r;
    const actual = (r.valor.actual ?? {}) as Fila;
    return bien({
      tablas: tablasDeReporte(r.valor),
      desde: (actual.desde as string | undefined) ?? null,
      hasta: (actual.hasta as string | undefined) ?? null,
      ...(r.valor.en_curso === true ? { nota: 'El período todavía no terminó: las cifras son parciales.' } : {}),
    });
  },
};

const rendimientoDescartadas: Herramienta = {
  nombre: 'rendimiento_descartadas',
  descripcion:
    'Rendimiento de las cubiertas dadas de baja, agrupado por marca, modelo, motivo o vida: km totales y por vida, ' +
    'km por mm y la muestra de cada promedio.',
  paso: 'Analizando los neumáticos descartados',
  campos: {
    grupo: { tipo: 'enum', descripcion: 'Agrupa por este campo.', valores: GRUPOS_BAJA, requerido: true },
    desde: CAMPO_DESDE,
    hasta: CAMPO_HASTA,
  },
  disponible: sinSucursal,
  ejecutar: async (valores, ctx, rest) => {
    const desde = (valores.desde as string | undefined) ?? null;
    const hasta = (valores.hasta as string | undefined) ?? null;
    const r = await leerObjeto(rest, 'rendimiento_descartadas', {
      p_cliente_id: ctx.clienteId,
      p_desde: desde,
      p_hasta: hasta,
      p_grupo: valores.grupo,
    });
    if (!r.ok) return r;
    return bien({
      tablas: { grupos: { filas: lista(r.valor.filas) } },
      totales: { total_bajas: r.valor.total_bajas },
      desde,
      hasta,
    });
  },
};

const COLUMNAS_CUBIERTA =
  'id,numero_quema,idneumatico,marca,modelo,medida,vida,estado,condicion,posicion,vehiculo_id,km_previos,fecha_baja,' +
  'motivo_baja,created_at,vehiculos(nombre,patente)';
const COLUMNAS_EVENTOS = 'tipo,created_at,odometro_km,posicion_origen,posicion_destino,motivo_codigo,motivo_texto';
const COLUMNAS_KM = 'km_totales,km_en_vehiculos,km_tramo_actual,km_confiable';
const COLUMNAS_COSTO = 'moneda,costo_total,cpk,cpk_provisional,km_recorridos';

const fichaCubierta: Herramienta = {
  nombre: 'ficha_cubierta',
  descripcion:
    `Ficha de hasta ${CUBIERTAS_MAXIMAS} cubiertas con ese número de quema: datos, hasta ${EVENTOS_MAXIMOS} eventos ` +
    'recientes, km recorridos y costos (solo si el perfil los ve).',
  paso: 'Buscando el neumático',
  campos: {
    quema: {
      tipo: 'texto',
      descripcion: 'Número de quema exacto, sin comodines.',
      maximo: 30,
      patron: PATRON_QUEMA,
      requerido: true,
    },
  },
  disponible: todos,
  ejecutar: async (valores, ctx, rest) => {
    const leidas = await leer(
      rest.select({
        recurso: 'neumaticos',
        columnas: COLUMNAS_CUBIERTA,
        filtros: [['cliente_id', `eq.${ctx.clienteId}`], ['numero_quema', `ilike.${valores.quema as string}`]],
        limite: CUBIERTAS_MAXIMAS + 1,
      }),
    );
    if (!leidas.ok) return leidas;
    const cubiertas: Fila[] = [];
    const eventos: Fila[] = [];
    const costos: Fila[] = [];
    let recortado = false;
    for (const c of leidas.valor.slice(0, CUBIERTAS_MAXIMAS)) {
      const { id, vehiculos, numero_quema, ...datos } = c;
      const deEsta: Array<[string, string]> = [['neumatico_id', `eq.${id as number}`]];
      const ev = await leer(
        rest.select({
          recurso: 'eventos_neumatico',
          columnas: COLUMNAS_EVENTOS,
          filtros: deEsta,
          orden: 'created_at.desc',
          limite: EVENTOS_MAXIMOS + 1,
        }),
      );
      if (!ev.ok) return ev;
      recortado ||= ev.valor.length > EVENTOS_MAXIMOS;
      eventos.push(...ev.valor.slice(0, EVENTOS_MAXIMOS).map((e) => ({ quema: numero_quema, ...e })));
      const km = await leer(
        rest.select({ recurso: 'v_km_cubierta', columnas: COLUMNAS_KM, filtros: deEsta, limite: 1 }),
      );
      if (!km.ok) return km;
      if (ctx.costosVisibles) {
        const costo = await leer(
          rest.select({ recurso: 'v_costo_cubierta', columnas: COLUMNAS_COSTO, filtros: deEsta, limite: 1 }),
        );
        if (!costo.ok) return costo;
        costos.push(...costo.valor.map((x) => ({ quema: numero_quema, ...x })));
      }
      const vehiculo = (vehiculos ?? {}) as Fila;
      cubiertas.push({
        quema: numero_quema,
        vehiculo: vehiculo.nombre ?? null,
        patente: vehiculo.patente ?? null,
        ...datos,
        ...(km.valor[0] ?? {}),
      });
    }
    const tablas: Datos['tablas'] = {
      cubiertas: {
        filas: cubiertas,
        total: leidas.valor.length > CUBIERTAS_MAXIMAS ? null : cubiertas.length,
        recortado: leidas.valor.length > CUBIERTAS_MAXIMAS,
      },
      eventos: { filas: eventos, recortado },
    };
    if (ctx.costosVisibles) tablas.costos = { filas: costos };
    return bien({
      tablas,
      desde: null,
      hasta: null,
      ...(ctx.costosVisibles ? {} : { nota: 'Costos: sin_permiso.' }),
    });
  },
};

const calcularComparacion: Herramienta = {
  nombre: 'calcular_comparacion',
  descripcion:
    'Compara una cifra de dos resultados ya consultados (dos períodos o dos grupos): diferencia y porcentaje de B ' +
    'respecto de A, con el tamaño de muestra si se indica la columna. Consultar antes los dos datos.',
  paso: 'Comparando resultados',
  campos: {
    resultado_a: {
      tipo: 'texto',
      descripcion: 'Id del resultado A, p. ej. r1 o r1.totales.',
      maximo: 60,
      requerido: true,
    },
    columna_a: { tipo: 'texto', descripcion: 'Columna numérica de A.', maximo: 60, requerido: true },
    fila_a: entero('Fila de A, desde 1. Por defecto 1.', 2000),
    muestra_a: { tipo: 'texto', descripcion: 'Columna de A con el tamaño de la muestra.', maximo: 60 },
    resultado_b: { tipo: 'texto', descripcion: 'Id del resultado B.', maximo: 60, requerido: true },
    columna_b: { tipo: 'texto', descripcion: 'Columna numérica de B.', maximo: 60, requerido: true },
    fila_b: entero('Fila de B, desde 1. Por defecto 1.', 2000),
    muestra_b: { tipo: 'texto', descripcion: 'Columna de B con el tamaño de la muestra.', maximo: 60 },
  },
  disponible: todos,
  ejecutar: (valores, _ctx, _rest, sesion) => {
    const lado = (l: 'a' | 'b'): { valor: number; muestra: unknown } | null => {
      const [id, tabla] = String(valores[`resultado_${l}`]).split('.');
      const r = sesion.resultados.get(id);
      if (!r) return null;
      const indice = ((valores[`fila_${l}`] as number | undefined) ?? 1) - 1;
      const fila = tabla === 'totales'
        ? r.totales
        : (tabla ? r.tablas.find((t) => t.nombre === tabla) : r.tablas[0])?.filas[indice];
      const valor = fila?.[valores[`columna_${l}`] as string];
      if (typeof valor !== 'number') return null;
      const columnaMuestra = valores[`muestra_${l}`] as string | undefined;
      return { valor, muestra: columnaMuestra ? fila?.[columnaMuestra] ?? null : null };
    };
    const a = lado('a');
    const b = lado('b');
    if (!a || !b) {
      return Promise.resolve(mal('argumento_invalido', `no hay un número en ${a ? 'B' : 'A'}`));
    }
    const redondear = (n: number) => Math.round(n * 1e6) / 1e6;
    return Promise.resolve(bien<Datos>({
      tablas: {
        comparacion: {
          filas: [{
            valor_a: a.valor,
            valor_b: b.valor,
            diferencia: redondear(b.valor - a.valor),
            porcentaje: a.valor === 0 ? null : Math.round((b.valor - a.valor) / Math.abs(a.valor) * 1000) / 10,
            muestra_a: a.muestra,
            muestra_b: b.muestra,
          }],
        },
      },
      desde: null,
      hasta: null,
    }));
  },
};

const ayudaPlataforma: Herramienta = {
  nombre: 'ayuda_plataforma',
  descripcion: 'Reglas de negocio y cómo se hacen las tareas en la plataforma.',
  paso: 'Consultando la guía',
  campos: { tema: { tipo: 'enum', descripcion: 'Tema.', valores: Object.keys(GUIA), requerido: true } },
  disponible: todos,
  ejecutar: (valores) =>
    Promise.resolve(bien<Datos>({
      tablas: { guia: { filas: GUIA[valores.tema as string].map((texto) => ({ texto })) } },
      desde: null,
      hasta: null,
    })),
};

const HERRAMIENTAS: readonly Herramienta[] = [
  coberturaFlota,
  consultarDatos,
  estadoFlota,
  alertasActivas,
  medicionesRecientes,
  vehiculosListar,
  fichaCubierta,
  historialMovimientos,
  planDeTrabajo,
  proyeccionRetiros,
  calidadDeDatos,
  bajasYRenovaciones,
  rendimientoDescartadas,
  cpkPorGrupo,
  reportePeriodo,
  calcularComparacion,
  ayudaPlataforma,
];

// ---- Punto de entrada del catálogo ---------------------------------------------------------------------------------

export function toolsParaRol(ctx: Contexto, datos = ''): DefTool[] {
  const lectura: DefTool[] = HERRAMIENTAS.filter((h) => h.disponible(ctx)).map((h) => ({
    type: 'function',
    function: {
      name: h.nombre,
      description: h === consultarDatos && datos !== '' ? `${h.descripcion}\n${datos}` : h.descripcion,
      parameters: esquemaDe(h.campos),
    },
  }));
  return [...lectura, ...herramientasInforme()];
}

/** Temas, campos y métricas que la persona puede consultar, según el catálogo de la base. */
export async function describirDatos(ctx: Contexto, rest: Rest): Promise<string> {
  const r = await rest.rpc('asistente_catalogo', {});
  if (!r.ok || !esObjeto(r.filas[0])) return '';
  const lineas: string[] = ['Temas, campos y métricas de consultar_datos:'];
  for (const [tema, def] of Object.entries(r.filas[0])) {
    if (!esObjeto(def)) continue;
    if (def.costos === true && !ctx.costosVisibles) continue;
    if (tema === 'recauchutados' && ctx.rol === 'sucursal') continue;
    lineas.push(
      `- ${tema}: ${String(def.descripcion)} Campos: ${Object.keys(def.campos as Fila).join(', ')}. ` +
        `Métricas: ${Object.keys(def.metricas as Fila).join(', ')}.`,
    );
  }
  return lineas.join('\n');
}

export function pasoDe(nombre: string): string {
  return HERRAMIENTAS.find((h) => h.nombre === nombre)?.paso ?? 'Armando la respuesta';
}

function sinFuente(fallo: { error: string; detalle?: string }): SalidaTool {
  return { contenido: JSON.stringify(fallo), fuente: null };
}

/** Punto único de ejecución: valida, consulta con el JWT del usuario y arma la salida. Nunca lanza. */
export async function ejecutarTool(
  nombre: string,
  argumentos: string,
  ctx: Contexto,
  rest: Rest,
  sesion: Sesion,
): Promise<SalidaTool> {
  const entrada = parsearArgumentos(argumentos);
  if (esInforme(nombre)) {
    return entrada.ok ? informar(nombre, entrada.valor, sesion) : sinFuente(entrada.fallo);
  }
  const herramienta = HERRAMIENTAS.find((h) => h.nombre === nombre);
  if (!herramienta) return sinFuente({ error: 'tool_desconocida' });
  if (!herramienta.disponible(ctx)) return sinFuente({ error: 'sin_permiso' });
  if (!entrada.ok) return sinFuente(entrada.fallo);
  const valores = validar(herramienta.campos, entrada.valor);
  if (!valores.ok) return sinFuente(valores.fallo);

  let resultado: Intento<Datos>;
  try {
    resultado = await herramienta.ejecutar(valores.valor, ctx, rest, sesion);
  } catch {
    return sinFuente({ error: 'consulta_fallida' });
  }
  if (!resultado.ok) return sinFuente(resultado.fallo);
  return registrar(sesion, nombre, describir(nombre, valores.valor), resultado.valor);
}
