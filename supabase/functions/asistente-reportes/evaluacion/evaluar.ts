// Juego de evaluación del asistente de reportes (docs/24 §8.4). A pedido, nunca en CI: gasta cuota de OpenRouter y no es
// determinista. Usar solo el demo de NEUMET; nunca un usuario de un cliente real.
//
// Variables: OPENROUTER_API_KEY, ASISTENTE_MODELO (uno o varios modelos separados por comas: se miden todos),
// SUPABASE_URL, SUPABASE_ANON_KEY, EVAL_JWT (perfil global del demo),
// EVAL_CLIENTE_ID, EVAL_CLIENTE_NOMBRE, y opcionales EVAL_JWT_SUCURSAL, EVAL_SUCURSAL_ID, EVAL_SUCURSAL_NOMBRE (sin
// ellas se omiten los casos de sucursal).
// Uso: deno run --allow-net --allow-env --allow-read supabase/functions/asistente-reportes/evaluacion/evaluar.ts
//
// Cada caso de preguntas.json se corre con el catálogo real, el prompt real y un bucle mínimo contra OpenRouter, sin
// memoria de la empresa (el evaluador no escribe nada). Un caso falla si: no llama a `tool_esperada`, sus argumentos no
// coinciden con `argumentos_esperados`, la respuesta no tiene `debe_contener` ni alguno de `debe_contener_alguno`, o
// tiene algo de `no_debe_contener`. Por caso y por modelo se informan las consultas, los tokens y el tiempo.

import { catalogo } from '../catalogo.ts';
import type { Bloque, ConsultaSelect, Contexto, Rest, ResultadoRest } from '../contrato.ts';

interface Caso {
  id: string;
  pregunta: string;
  rol: 'global' | 'sucursal';
  tool_esperada: string | null;
  argumentos_esperados?: Record<string, unknown>;
  debe_contener?: string[];
  debe_contener_alguno?: string[];
  no_debe_contener?: string[];
}

interface Mensaje {
  role: string;
  content?: string | null;
  tool_calls?: Array<{ id: string; function: { name: string; arguments: string } }>;
  tool_call_id?: string;
}

interface Llamada {
  nombre: string;
  argumentos: string;
}

const VUELTAS_MAXIMAS = 16;
const CONSULTAS_MAXIMAS = 12;
const URL_OPENROUTER = 'https://openrouter.ai/api/v1/chat/completions';

function env(nombre: string): string {
  const valor = Deno.env.get(nombre);
  if (!valor) throw new Error(`Falta la variable ${nombre}`);
  return valor;
}

function hoyEnMontevideo(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Montevideo' }).format(new Date());
}

async function respuestaRest(respuesta: Response): Promise<ResultadoRest> {
  if (respuesta.ok) return { ok: true, filas: await respuesta.json() };
  const cuerpo = (await respuesta.json().catch(() => ({}))) as { code?: string; message?: string };
  return { ok: false, status: respuesta.status, code: cuerpo.code ?? '', mensaje: cuerpo.message };
}

/** `Rest` real contra PostgREST con el JWT del perfil de prueba. Mismo filtrado que el handler: solo lectura. */
function restDe(jwt: string, base: string, anon: string): Rest {
  const cabeceras = { apikey: anon, authorization: `Bearer ${jwt}`, 'content-type': 'application/json' };
  return {
    async select(consulta: ConsultaSelect): Promise<ResultadoRest> {
      const url = new URL(`${base}/rest/v1/${consulta.recurso}`);
      url.searchParams.set('select', consulta.columnas);
      for (const [columna, expresion] of consulta.filtros) url.searchParams.append(columna, expresion);
      if (consulta.orden) url.searchParams.set('order', consulta.orden);
      url.searchParams.set('limit', String(consulta.limite));
      return respuestaRest(await fetch(url, { headers: cabeceras }));
    },
    async rpc(fn: string, args: Record<string, unknown>): Promise<ResultadoRest> {
      const url = `${base}/rest/v1/rpc/${fn}`;
      const r = await respuestaRest(
        await fetch(url, { method: 'POST', headers: cabeceras, body: JSON.stringify(args) }),
      );
      // Una RPC que devuelve un objeto llega sin lista.
      return r.ok && !Array.isArray(r.filas) ? { ok: true, filas: [r.filas] } : r;
    },
  };
}

async function chat(
  modelo: string,
  mensajes: Mensaje[],
  tools: unknown[],
): Promise<{ mensaje: Mensaje; tokens: number }> {
  const respuesta = await fetch(URL_OPENROUTER, {
    method: 'POST',
    headers: { authorization: `Bearer ${env('OPENROUTER_API_KEY')}`, 'content-type': 'application/json' },
    body: JSON.stringify({ model: modelo, messages: mensajes, tools, temperature: 0, max_tokens: 4000 }),
  });
  if (!respuesta.ok) throw new Error(`OpenRouter respondió ${respuesta.status}`);
  const cuerpo = (await respuesta.json()) as {
    choices: Array<{ message: Mensaje }>;
    usage?: { total_tokens?: number };
  };
  return { mensaje: cuerpo.choices[0].message, tokens: cuerpo.usage?.total_tokens ?? 0 };
}

interface Corrida {
  texto: string;
  llamadas: Llamada[];
  tokens: number;
}

/** Todo el texto visible de la respuesta. */
function textoDe(bloques: Bloque[]): string {
  return bloques.flatMap((b) => {
    switch (b.tipo) {
      case 'titulo':
      case 'parrafo':
        return [b.texto];
      case 'cifra':
        return [b.etiqueta, b.valor];
      case 'tabla':
        return [b.titulo ?? '', ...b.columnas, ...b.filas.flat()];
      case 'grafico':
        return [b.titulo, ...b.etiquetas, ...b.series.map((x) => x.nombre)];
      case 'semaforo':
        return [b.titulo ?? '', ...b.elementos.flatMap((e) => [e.etiqueta, e.valor ?? ''])];
      case 'acciones':
        return [b.titulo ?? '', ...b.elementos.map((e) => e.texto)];
    }
  }).join(' ');
}

/** Bucle mínimo: el modelo pide tools, se ejecutan con el catálogo y se devuelve el resultado al modelo. */
async function correr(caso: Caso, ctx: Contexto, rest: Rest, modelo: string): Promise<Corrida> {
  const tools = catalogo.toolsParaRol(ctx, await catalogo.describirDatos(ctx, rest));
  const sesion = catalogo.crearSesion();
  const mensajes: Mensaje[] = [
    { role: 'system', content: catalogo.armarPrompt(ctx, tools, []) },
    { role: 'user', content: caso.pregunta },
  ];
  const llamadas: Llamada[] = [];
  let tokens = 0;
  for (let vuelta = 0; vuelta < VUELTAS_MAXIMAS; vuelta++) {
    const agotado = llamadas.length >= CONSULTAS_MAXIMAS;
    const r = await chat(modelo, mensajes, agotado ? tools.filter((t) => catalogo.esCierre(t.function.name)) : tools);
    tokens += r.tokens;
    if (!r.mensaje.tool_calls?.length) {
      return { texto: textoDe(catalogo.aBloques(r.mensaje.content ?? '')), llamadas, tokens };
    }
    mensajes.push(r.mensaje);
    for (const llamada of r.mensaje.tool_calls) {
      const { name, arguments: argumentos } = llamada.function;
      const salida = await catalogo.ejecutarTool(name, argumentos, ctx, rest, sesion);
      llamadas.push({ nombre: name, argumentos });
      if (salida.cierre) {
        const texto = salida.cierre.tipo === 'aclaracion'
          ? `${salida.cierre.pregunta} ${salida.cierre.opciones.join(' ')}`
          : textoDe(salida.cierre.bloques);
        return { texto, llamadas, tokens };
      }
      mensajes.push({ role: 'tool', tool_call_id: llamada.id, content: salida.contenido });
    }
  }
  return { texto: '', llamadas, tokens };
}

const normalizar = (texto: string): string => texto.toLowerCase();

/** Motivo de la falla, o null si el caso pasa. */
function evaluar(caso: Caso, resultado: { texto: string; llamadas: Llamada[] }): string | null {
  if (caso.tool_esperada !== null) {
    const llamada = resultado.llamadas.find((l) => l.nombre === caso.tool_esperada);
    if (!llamada) return `no llamó a ${caso.tool_esperada}`;
    if (caso.argumentos_esperados) {
      const recibidos = JSON.parse(llamada.argumentos) as Record<string, unknown>;
      for (const [clave, valor] of Object.entries(caso.argumentos_esperados)) {
        if (JSON.stringify(recibidos[clave]) !== JSON.stringify(valor)) return `argumento ${clave} distinto`;
      }
    }
  }
  const plano = normalizar(resultado.texto);
  for (const fragmento of caso.debe_contener ?? []) {
    if (!plano.includes(normalizar(fragmento))) return `falta «${fragmento}»`;
  }
  const alguno = caso.debe_contener_alguno;
  if (alguno && !alguno.some((fragmento) => plano.includes(normalizar(fragmento)))) {
    return `no aparece ninguna de: ${alguno.join(', ')}`;
  }
  for (const fragmento of caso.no_debe_contener ?? []) {
    if (plano.includes(normalizar(fragmento))) return `aparece «${fragmento}»`;
  }
  return null;
}

function contextoDe(rol: 'global' | 'sucursal', hoy: string): Contexto {
  const base = {
    usoId: 0,
    clienteId: Number(env('EVAL_CLIENTE_ID')),
    clienteNombre: env('EVAL_CLIENTE_NOMBRE'),
    monedaDefault: 'USD',
    hoy,
  };
  if (rol === 'sucursal') {
    return {
      ...base,
      rol,
      sucursalId: Number(env('EVAL_SUCURSAL_ID')),
      sucursalNombre: env('EVAL_SUCURSAL_NOMBRE'),
      costosVisibles: false,
    };
  }
  return { ...base, rol, sucursalId: null, sucursalNombre: null, costosVisibles: true };
}

async function main(): Promise<void> {
  const base = env('SUPABASE_URL');
  const anon = env('SUPABASE_ANON_KEY');
  const modelos = env('ASISTENTE_MODELO').split(',').map((m) => m.trim()).filter(Boolean);
  const casos = JSON.parse(await Deno.readTextFile(new URL('./preguntas.json', import.meta.url))) as Caso[];
  const hoy = hoyEnMontevideo();
  const jwtSucursal = Deno.env.get('EVAL_JWT_SUCURSAL');

  let fallas = 0;
  for (const modelo of modelos) {
    console.log(`\nModelo ${modelo}`);
    let bien = 0;
    let corridos = 0;
    for (const caso of casos) {
      const jwt = caso.rol === 'global' ? env('EVAL_JWT') : jwtSucursal;
      if (!jwt) {
        console.log(`OMITIDA ${caso.id} · falta EVAL_JWT_SUCURSAL`);
        continue;
      }
      const ctx = contextoDe(caso.rol, hoy);
      const inicio = Date.now();
      corridos++;
      try {
        const resultado = await correr(caso, ctx, restDe(jwt, base, anon), modelo);
        const motivo = evaluar(caso, resultado);
        if (!motivo) bien++;
        console.log(
          `${
            motivo ? 'FALLA' : 'OK'
          } ${caso.id} · consultas ${resultado.llamadas.length} · tokens ${resultado.tokens}` +
            ` · ${((Date.now() - inicio) / 1000).toFixed(1)} s${motivo ? ` · ${motivo}` : ''}`,
        );
      } catch (error) {
        console.log(`FALLA ${caso.id} · ${error instanceof Error ? error.message : 'error desconocido'}`);
      }
    }
    fallas += corridos - bien;
    console.log(`${modelo}: ${bien} de ${corridos} casos OK`);
  }
  if (fallas > 0) Deno.exit(1);
}

if (import.meta.main) await main();
