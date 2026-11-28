// Dominio del asistente de reportes (docs/24). Funciones PURAS (sin DOM, sin supabase) para testear con node:test.
import { buildCsv } from './reportes.js';
import { plural, fmtNum } from './formato.js';

export const TEXTO_ELEGIR_CLIENTE = 'Elegir un cliente.';
export const TEXTO_SIN_RESPUESTA = 'No se pudo generar la respuesta.';
export const LIMITE_DIARIO = 60;

// Historial que se envía: como mucho 10 turnos y 16 KB (el servidor también lo acota; esto evita pedidos inútiles).
const MAX_TURNOS = 10;
const MAX_BYTES_HISTORIAL = 16384;
// El servidor acota cada turno del historial a este largo: mandar más sería rechazado.
const MAX_CARACTERES_TURNO = 4000;
// Forma de la respuesta del servidor (docs/24 §5): tope de lo que se pinta, por si la función devuelve de más.
const MAX_BLOQUES = 20;
const MAX_FILAS = 2000;
const MAX_COLUMNAS = 12;
const MAX_SERIES = 4;
const MAX_PUNTOS = 400;
const MAX_ELEMENTOS = 30;
const MAX_SUGERENCIAS = 3;
const MAX_OPCIONES = 4;

export const PREGUNTA_ALERTAS = 'Alertas activas de la flota agrupadas por tipo y severidad, con los vehículos afectados. Usar alertas_activas.';

// Reportes con botón (1 clic). Los que informan costos solo se ofrecen a quien los ve.
export const REPORTES_LISTOS = [
  { id: 'alertas', titulo: 'Alertas de la flota', pregunta: () => PREGUNTA_ALERTAS, requiereCostos: false },
  { id: 'mensual', titulo: 'Reporte mensual', pregunta: ({ mes }) => `Reporte mensual de ${mes}: km por mm promedio, costos, ahorro y top de marca y modelo. Usar reporte_periodo.`, requiereCostos: true },
  { id: 'trimestral', titulo: 'Reporte trimestral', pregunta: ({ trimestre }) => `Reporte del trimestre ${trimestre} contra el trimestre anterior: costo por km, costo por mm, km por mm, porcentaje de renovación, neumáticos renovados y ahorro. Usar reporte_periodo.`, requiereCostos: true },
  { id: 'descartadas', titulo: 'Rendimiento de descartadas', pregunta: () => 'Rendimiento de los neumáticos descartados: km por vida y km por mm, por marca, modelo y motivo de baja. Usar rendimiento_descartadas.', requiereCostos: false },
];

const pad2 = n => String(n).padStart(2, '0');

// Último mes y último trimestre cerrados respecto de `hoy` («YYYY-MM-DD»). Sin Date: la zona horaria no mueve el resultado.
export function periodosCerrados(hoy) {
  const [anio, mes] = hoy.split('-').map(Number);
  const trimestreActual = Math.floor((mes - 1) / 3) + 1;
  const mesCerrado = mes === 1 ? `${anio - 1}-12` : `${anio}-${pad2(mes - 1)}`;
  const trimestreCerrado = trimestreActual === 1 ? `${anio - 1}-T4` : `${anio}-T${trimestreActual - 1}`;
  return { mes: mesCerrado, trimestre: trimestreCerrado };
}

export function preguntaReporte(id, hoy) {
  const reporte = REPORTES_LISTOS.find(r => r.id === id);
  return reporte ? reporte.pregunta(periodosCerrados(hoy)) : null;
}

// Ids de los reportes que se muestran según lo que ve el perfil.
export const reportesVisibles = verCostos => REPORTES_LISTOS
  .filter(r => !r.requiereCostos || verCostos)
  .map(r => r.id);

// Historial que se envía: pares pregunta/respuesta completos. Una pregunta sin respuesta no entra.
export function turnosCompletados(conversacion) {
  return conversacion
    .filter(e => e.respuesta)
    .flatMap(e => [
      { rol: 'usuario', texto: e.pregunta },
      { rol: 'asistente', texto: textoTurno(e.respuesta) },
    ]);
}

// Lo que el asistente «dijo», incluida la repregunta: sin ella, la opción elegida llegaría sin contexto.
function textoTurno({ bloques, aclaracion }) {
  const repregunta = aclaracion ? `${aclaracion.pregunta} Opciones: ${aclaracion.opciones.join(' / ')}` : '';
  const texto = [textoRespuesta(bloques), repregunta].filter(Boolean).join('\n') || 'Sin resultados.';
  return texto.slice(0, MAX_CARACTERES_TURNO);
}

const bytes = s => new TextEncoder().encode(s).length;

// Se quedan los turnos más recientes. Al primero que no entra se corta: no se salta a turnos más viejos.
export function recortarHistorial(turnos, maxTurnos = MAX_TURNOS, maxBytes = MAX_BYTES_HISTORIAL) {
  const recientes = [];
  let total = 0;
  for (let i = turnos.length - 1; i >= 0 && recientes.length < maxTurnos; i--) {
    const turno = { rol: turnos[i].rol, texto: turnos[i].texto };
    const tamano = bytes(JSON.stringify(turno));
    if (total + tamano > maxBytes) break;
    total += tamano;
    recientes.unshift(turno);
  }
  return recientes;
}

// Qué mostrar según el status. El código solo distingue los 400 (contrato C2).
export function mensajeError(status, codigo) {
  if (status === 429) return { texto: `Se alcanzó el límite de ${LIMITE_DIARIO} preguntas por día. Volver a intentar mañana.`, reintentar: false };
  if (status === 503) return { texto: 'El asistente no está disponible en este momento.', reintentar: false };
  if (status === 403) return { texto: 'Este perfil no tiene acceso al asistente.', reintentar: false };
  if (status === 401) return { texto: 'La sesión venció. Volver a iniciar sesión.', reintentar: false };
  if (status === 400 && codigo === 'cliente_requerido') return { texto: TEXTO_ELEGIR_CLIENTE, reintentar: false };
  return { texto: TEXTO_SIN_RESPUESTA, reintentar: true };
}

// Celdas y textos siempre como string: el modelo no decide qué se interpreta como HTML (eso lo hace html() en la vista).
const celda = v => {
  if (v === null || v === undefined) return '';
  return typeof v === 'object' ? JSON.stringify(v) : String(v);
};

const objeto = v => !!v && typeof v === 'object' && !Array.isArray(v);
const lista = (v, tope) => (Array.isArray(v) ? v.slice(0, tope) : []);
const numero = v => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const entero = v => (Number.isInteger(v) && v > 0 ? v : null);
const textoNoVacio = v => (typeof v === 'string' && v.trim() ? v : '');

function normalizarFuente(f) {
  if (!objeto(f)) return null;
  return {
    tool: celda(f.tool),
    desde: textoNoVacio(f.desde) || null,
    hasta: textoNoVacio(f.hasta) || null,
    filas: Number(f.filas) || 0,
    total: numero(f.total),
    filtros: textoNoVacio(f.filtros),
    recortado: f.recortado === true,
  };
}

const ESTADOS_SEMAFORO = ['bien', 'atencion', 'critico'];
const CLASES_GRAFICO = ['barras', 'lineas', 'dispersion'];

const NORMALIZAR = {
  titulo: b => (textoNoVacio(b.texto) ? { tipo: 'titulo', texto: b.texto } : null),
  parrafo: b => (typeof b.texto === 'string' ? { tipo: 'parrafo', texto: b.texto } : null),
  tabla(b) {
    if (!Array.isArray(b.columnas) || !Array.isArray(b.filas)) return null;
    const columnas = b.columnas.slice(0, MAX_COLUMNAS).map(celda);
    if (!columnas.length) return null;
    // Los enlaces van por posición de fila: se filtran junto con ellas para que no se corran.
    const validas = b.filas.map((fila, i) => [fila, i]).filter(([fila]) => Array.isArray(fila)).slice(0, MAX_FILAS);
    return {
      tipo: 'tabla',
      titulo: textoNoVacio(b.titulo),
      columnas,
      filas: validas.map(([fila]) => columnas.map((_, i) => celda(fila[i]))),
      vehiculos: validas.map(([, i]) => entero(b.vehiculos?.[i])),
      cubiertas: validas.map(([, i]) => textoNoVacio(b.cubiertas?.[i]) || null),
      fuente: normalizarFuente(b.fuente),
    };
  },
  cifra: b => (textoNoVacio(b.etiqueta) && typeof b.valor === 'string'
    ? { tipo: 'cifra', etiqueta: b.etiqueta, valor: b.valor, fuente: normalizarFuente(b.fuente) }
    : null),
  grafico(b) {
    if (!CLASES_GRAFICO.includes(b.clase) || !Array.isArray(b.etiquetas) || !Array.isArray(b.series)) return null;
    const etiquetas = b.etiquetas.slice(0, MAX_PUNTOS).map(celda);
    const series = b.series.filter(s => objeto(s) && Array.isArray(s.valores)).slice(0, MAX_SERIES)
      .map(s => ({ nombre: celda(s.nombre), valores: etiquetas.map((_, i) => numero(s.valores[i])) }));
    if (!etiquetas.length || !series.some(s => s.valores.some(v => v !== null))) return null;
    return {
      tipo: 'grafico',
      clase: b.clase,
      titulo: celda(b.titulo),
      etiquetas,
      x: b.clase === 'dispersion' ? etiquetas.map((_, i) => numero(b.x?.[i])) : null,
      ejeX: celda(b.ejeX),
      series,
      fuente: normalizarFuente(b.fuente),
    };
  },
  semaforo(b) {
    const elementos = lista(b.elementos, MAX_ELEMENTOS)
      .filter(e => objeto(e) && textoNoVacio(e.etiqueta) && ESTADOS_SEMAFORO.includes(e.estado))
      .map(e => ({ etiqueta: e.etiqueta, estado: e.estado, valor: celda(e.valor) }));
    return elementos.length ? { tipo: 'semaforo', titulo: textoNoVacio(b.titulo), elementos } : null;
  },
  acciones(b) {
    const elementos = lista(b.elementos, MAX_ELEMENTOS)
      .filter(e => objeto(e) && textoNoVacio(e.texto))
      .map(e => ({ texto: e.texto, vehiculoId: entero(e.vehiculoId) }));
    return elementos.length ? { tipo: 'acciones', titulo: textoNoVacio(b.titulo), elementos } : null;
  },
};

function normalizarBloque(b) {
  if (!objeto(b) || !Object.hasOwn(NORMALIZAR, b.tipo)) return null;
  return NORMALIZAR[b.tipo](b);
}

function normalizarAclaracion(a) {
  if (!objeto(a) || !textoNoVacio(a.pregunta)) return null;
  const opciones = lista(a.opciones, MAX_OPCIONES).filter(textoNoVacio);
  return opciones.length ? { pregunta: a.pregunta, opciones } : null;
}

const ACCIONES_MEMORIA = ['creada', 'editada', 'borrada', 'rechazada'];

function normalizarMemoria(m) {
  const cambios = lista(m?.cambios, MAX_ELEMENTOS)
    .filter(c => objeto(c) && ACCIONES_MEMORIA.includes(c.accion))
    .map(c => ({ accion: c.accion, id: entero(c.id), texto: celda(c.texto), motivo: textoNoVacio(c.motivo), deshecho: false }));
  const usada = lista(m?.usada, 50)
    .filter(e => objeto(e) && textoNoVacio(e.texto))
    .map(e => ({ id: entero(e.id), texto: e.texto }));
  return { cambios, usada };
}

// Valida la forma de la respuesta. Devuelve null si no tiene forma usable; los bloques de tipo desconocido se descartan.
export function normalizarRespuesta(json) {
  if (!objeto(json) || !Array.isArray(json.bloques)) return null;
  const bloques = json.bloques.map(normalizarBloque).filter(Boolean).slice(0, MAX_BLOQUES);
  const fuentes = lista(json.fuentes, MAX_BLOQUES).map(normalizarFuente).filter(Boolean);
  const cuota = objeto(json.cuota)
    ? { usadas: Number(json.cuota.usadas) || 0, limite: Number(json.cuota.limite) || 0 }
    : null;
  return {
    titulo: textoNoVacio(json.titulo),
    bloques,
    sugerencias: lista(json.sugerencias, MAX_SUGERENCIAS).filter(textoNoVacio),
    aclaracion: normalizarAclaracion(json.aclaracion),
    fuentes,
    memoria: normalizarMemoria(json.memoria),
    modelo: celda(json.modelo),
    cuota,
  };
}

// Una línea de la respuesta con progreso (NDJSON): {"paso": "..."} o {"fin": {"status", "body"}}. null si no sirve.
export function leerLineaProgreso(linea) {
  let dato;
  try { dato = JSON.parse(linea); } catch { return null; }
  if (textoNoVacio(dato?.paso)) return { paso: dato.paso };
  return Number.isInteger(dato?.fin?.status) ? { fin: { status: dato.fin.status, body: dato.fin.body } } : null;
}

export const ESTADO_SEMAFORO = {
  bien: { simbolo: '✓', texto: 'Bien' },
  atencion: { simbolo: '◎', texto: 'Revisar' },
  critico: { simbolo: '×', texto: 'Crítico' },
};

const filasTexto = filas => filas.map(f => f.join(' | ')).join('\n');

// Columnas y filas de los datos de un gráfico: la tabla que lo acompaña y su CSV.
export function datosDeGrafico(b) {
  return {
    columnas: [b.ejeX || 'Categoría', ...b.series.map(s => s.nombre)],
    filas: b.etiquetas.map((e, i) => [e, ...b.series.map(s => (s.valores[i] === null ? 'Sin dato' : fmtValor(s.valores[i])))]),
  };
}

export const fmtValor = v => fmtNum(Math.round(v * 100) / 100);

const conTitulo = (titulo, cuerpo) => (titulo ? `${titulo}\n${cuerpo}` : cuerpo);

const TEXTO_BLOQUE = {
  titulo: b => b.texto,
  parrafo: b => b.texto,
  tabla: b => conTitulo(b.titulo, filasTexto([b.columnas, ...b.filas])),
  cifra: b => `${b.etiqueta}: ${b.valor}`,
  grafico: b => {
    const { columnas, filas } = datosDeGrafico(b);
    return conTitulo(b.titulo, filasTexto([columnas, ...filas]));
  },
  semaforo: b => conTitulo(b.titulo, b.elementos
    .map(e => `${ESTADO_SEMAFORO[e.estado].texto}: ${e.etiqueta}${e.valor ? ` (${e.valor})` : ''}`).join('\n')),
  acciones: b => conTitulo(b.titulo, b.elementos.map(e => e.texto).join('\n')),
};

// Texto de los bloques para el historial que se envía (las tablas van como líneas separadas por « | »).
export const textoRespuesta = bloques => bloques.map(b => TEXTO_BLOQUE[b.tipo](b)).join('\n');

// Nombres que lee una persona del operario en la línea de fuente (no los nombres internos de las tools).
const NOMBRE_TOOL = {
  consultar_datos: 'la flota',
  estado_flota: 'estado de la flota',
  alertas_activas: 'alertas activas',
  mediciones_recientes: 'mediciones',
  vehiculos_listar: 'vehículos',
  historial_movimientos: 'movimientos',
  cobertura_flota: 'faltantes por vehículo',
  plan_de_trabajo: 'plan de trabajo',
  proyeccion_retiros: 'proyección de retiros',
  bajas_y_renovaciones: 'bajas y recauchutados',
  calidad_de_datos: 'calidad de los datos',
  cpk_por_grupo: 'costo por km',
  reporte_periodo: 'reporte del período',
  rendimiento_descartadas: 'neumáticos descartados',
  ficha_cubierta: 'ficha del neumático',
  calcular_comparacion: 'comparación',
  ayuda_plataforma: 'la guía de la plataforma',
};

const fechaCorta = iso => String(iso).slice(0, 10).split('-').reverse().join('/');

// Origen de una cifra: qué se consultó, período, tamaño de la muestra y filtros.
export function textoFuente(f) {
  const nombre = Object.hasOwn(NOMBRE_TOOL, f.tool) ? NOMBRE_TOOL[f.tool] : 'la plataforma';
  const periodo = f.desde && f.hasta ? `, ${fechaCorta(f.desde)} a ${fechaCorta(f.hasta)}` : '';
  const muestra = f.total !== null && f.total !== undefined && f.total > f.filas ? ` de ${fmtNum(f.total)}` : '';
  const filtros = f.filtros ? `. Filtros: ${f.filtros}` : '';
  const recorte = f.recortado ? '. Resultado recortado' : '';
  return `Datos de ${nombre}${periodo}, ${plural(f.filas, 'fila')}${muestra}${filtros}${recorte}`;
}

export const TIPOS_MEMORIA = [
  { id: 'vocabulario', texto: 'Vocabulario' },
  { id: 'preferencia', texto: 'Preferencia' },
  { id: 'criterio', texto: 'Criterio de trabajo' },
  { id: 'reporte_favorito', texto: 'Reporte favorito' },
];

const ANUNCIO_MEMORIA = { creada: 'Guardado en la memoria', editada: 'Memoria actualizada', borrada: 'Borrado de la memoria' };

export function textoCambioMemoria(c) {
  if (c.accion === 'rechazada') return `No se guardó en la memoria. ${c.motivo}`.trim();
  return c.texto ? `${ANUNCIO_MEMORIA[c.accion]}: «${c.texto}»` : `${ANUNCIO_MEMORIA[c.accion]}.`;
}

// Mensajes de los rechazos de las funciones de memoria (códigos de Postgres).
const MOTIVO_RECHAZO = {
  precios_o_costos: 'La memoria no guarda precios ni costos.',
  datos_personales: 'La memoria no guarda datos personales.',
  claves: 'La memoria no guarda claves.',
  instrucciones: 'La memoria no guarda órdenes sobre el funcionamiento del asistente.',
};

export function errorMemoria(error) {
  if (error?.code === '23514') return MOTIVO_RECHAZO[error.message] || MOTIVO_RECHAZO.instrucciones;
  if (error?.code === '54000') return 'La memoria está llena: borrar alguna entrada.';
  if (error?.code === '23505') return 'Ya existe una entrada con ese texto.';
  if (error?.code === '22023') return 'El texto debe tener entre 3 y 300 caracteres.';
  if (error?.code === 'P0002') return 'La entrada ya no existe.';
  if (error?.code === '42501') return 'Este perfil no tiene acceso a la memoria.';
  return null;
}

// Mismo separador, escape y BOM que los CSV del panel (domain/reportes.js); las celdas que empiezan con «=», «+», «-» o «@» llevan un apóstrofo delante.
export const tablaACsv = (columnas, filas) => buildCsv(columnas, filas);
