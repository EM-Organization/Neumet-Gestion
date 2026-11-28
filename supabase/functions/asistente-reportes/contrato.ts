// Contrato interno de `asistente-reportes` (docs/24). El handler y el catálogo de tools, prompt, informes y memoria
// se escriben contra estos tipos.

/** Contexto de la pregunta. Lo arma el handler con la respuesta de la RPC `asistente_reservar` (nunca con datos del
 * modelo ni del cuerpo de la petición, salvo `cliente_id` del admin, que la RPC valida). */
export interface Contexto {
  usoId: number;
  rol: 'admin' | 'global' | 'sucursal';
  clienteId: number;
  clienteNombre: string;
  sucursalId: number | null;
  sucursalNombre: string | null;
  /** precios_visibles() de la base: admin y perfil global. */
  costosVisibles: boolean;
  monedaDefault: string;
  /** Fecha de hoy en America/Montevideo, `YYYY-MM-DD`. */
  hoy: string;
}

/** Una consulta GET a PostgREST. `filtros` son pares `[columna, expresión PostgREST]`, por ejemplo
 * `['cliente_id', 'eq.5']`, `['created_at', 'gte.2026-10-01']`, `['or', '(nombre.ilike.*abc*,patente.ilike.*abc*)']`.
 * `columnas` es la lista exacta (con embebidos, p. ej. `id,nombre,vehiculos(nombre,patente)`), nunca `*`. */
export interface ConsultaSelect {
  recurso: string;
  columnas: string;
  filtros: Array<[string, string]>;
  /** Valor del parámetro `order` de PostgREST, p. ej. `severidad.desc,vehiculo_nombre.asc`. */
  orden?: string;
  limite: number;
}

export type ResultadoRest =
  | { ok: true; filas: unknown[] }
  /** `mensaje` solo viaja en los errores que la base redacta para quien consulta (22023, 23514, 54000, 23505). */
  | { ok: false; status: number; code: string; mensaje?: string };

/** Acceso a PostgREST con el JWT del usuario y la clave anon (RLS y privilegios por columna). */
export interface Rest {
  select(c: ConsultaSelect): Promise<ResultadoRest>;
  rpc(fn: string, args: Record<string, unknown>): Promise<ResultadoRest>;
}

/** Declaración de una tool en formato OpenAI de function calling (lo acepta OpenRouter). */
export interface DefTool {
  type: 'function';
  function: { name: string; description: string; parameters: Record<string, unknown> };
}

/** De dónde salió un dato: se muestra en el panel («Datos de cpk_por_grupo, 2026-07-01 a 2026-09-30, 42 filas»). */
export interface Fuente {
  tool: string;
  desde: string | null;
  hasta: string | null;
  filas: number;
  /** Total exacto en la base; null si la consulta no lo informa. */
  total: number | null;
  /** Filtros aplicados, en texto corto. */
  filtros: string;
  recortado: boolean;
}

export interface TablaGuardada {
  nombre: string;
  columnas: string[];
  filas: Array<Record<string, unknown>>;
  total: number | null;
  recortado: boolean;
}

export interface Resultado {
  id: string;
  tool: string;
  filtros: string;
  desde: string | null;
  hasta: string | null;
  tablas: TablaGuardada[];
  totales: Record<string, unknown> | null;
}

/** Datos reunidos durante una pregunta: los resultados citables y los vehículos que aparecieron en ellos. */
export interface Sesion {
  resultados: Map<string, Resultado>;
  vehiculos: Map<number, string>;
}

export type Bloque =
  | { tipo: 'titulo'; texto: string }
  | { tipo: 'parrafo'; texto: string }
  | {
    tipo: 'tabla';
    titulo?: string;
    columnas: string[];
    filas: string[][];
    /** Id de vehículo de cada fila (o null), para enlazar su ficha. */
    vehiculos?: Array<number | null>;
    /** Número de quema de cada fila (o null), para enlazar la cubierta. */
    cubiertas?: Array<string | null>;
    fuente?: Fuente;
  }
  | { tipo: 'cifra'; etiqueta: string; valor: string; fuente: Fuente }
  | {
    tipo: 'grafico';
    clase: 'barras' | 'lineas' | 'dispersion';
    titulo: string;
    etiquetas: string[];
    /** Solo en dispersión: valor numérico del eje horizontal de cada punto. */
    x?: Array<number | null>;
    ejeX: string;
    series: Array<{ nombre: string; valores: Array<number | null> }>;
    fuente: Fuente;
  }
  | {
    tipo: 'semaforo';
    titulo?: string;
    elementos: Array<{ etiqueta: string; estado: 'bien' | 'atencion' | 'critico'; valor?: string }>;
  }
  | { tipo: 'acciones'; titulo?: string; elementos: Array<{ texto: string; vehiculoId: number | null }> };

/** Respuesta que cierra la pregunta desde una tool (informe o aclaración). */
export type Cierre =
  | {
    tipo: 'informe';
    titulo: string | null;
    bloques: Bloque[];
    sugerencias: string[];
    /** Entradas de la memoria que el modelo dice haber usado. */
    memoriaUsada: number[];
  }
  | { tipo: 'aclaracion'; pregunta: string; opciones: string[] };

export interface SalidaTool {
  /** JSON (texto) para el mensaje `role: 'tool'`, como máximo 30 KB. En error: `{"error": "<codigo>", ...}`. */
  contenido: string;
  /** null si la tool falló, no consulta datos o no existe. */
  fuente: Fuente | null;
  /** Presente si la tool termina la pregunta. */
  cierre?: Cierre;
}

export interface EntradaMemoria {
  id: number;
  tipo: string;
  texto: string;
}

/** Cambio pedido por el paso de memoria, antes de aplicarlo. */
export type PropuestaMemoria =
  | { accion: 'guardar'; id: number | null; tipo: string; texto: string }
  | { accion: 'borrar'; id: number };

/** Lo que se le informa a la persona sobre la memoria. */
export interface CambioMemoria {
  accion: 'creada' | 'editada' | 'borrada' | 'rechazada';
  id: number | null;
  texto: string;
  motivo?: string;
}

/** Firma de lo que exporta `catalogo.ts`. El handler lo recibe por dependencias. */
export interface Catalogo {
  promptVersion: string;
  /** Descripción de los temas y campos consultables, leída de la base. */
  describirDatos(ctx: Contexto, rest: Rest): Promise<string>;
  toolsParaRol(ctx: Contexto, datos?: string): DefTool[];
  /** true si la tool termina la pregunta: no cuenta como consulta de datos. */
  esCierre(nombre: string): boolean;
  /** Texto del paso en curso que se muestra mientras se responde. */
  paso(nombre: string): string;
  crearSesion(): Sesion;
  ejecutarTool(nombre: string, argumentos: string, ctx: Contexto, rest: Rest, sesion: Sesion): Promise<SalidaTool>;
  armarPrompt(ctx: Contexto, tools: DefTool[], memoria: EntradaMemoria[]): string;
  aBloques(texto: string): Bloque[];
  leerMemoria(ctx: Contexto, rest: Rest): Promise<EntradaMemoria[]>;
  /** Mensajes y tools del paso de memoria, que solo ve lo que escribió la persona y la memoria vigente. */
  pedidoMemoria(pregunta: string, memoria: EntradaMemoria[]): { mensajes: unknown[]; tools: DefTool[] };
  propuestasMemoria(
    llamadas: Array<{ nombre: string; argumentos: string }>,
    memoria: EntradaMemoria[],
  ): PropuestaMemoria[];
  aplicarMemoria(
    propuestas: PropuestaMemoria[],
    memoria: EntradaMemoria[],
    ctx: Contexto,
    rest: Rest,
  ): Promise<CambioMemoria[]>;
}
