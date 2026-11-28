import { assert, assertEquals } from 'jsr:@std/assert@1';
import { aplicarMemoria, leerMemoria, pedidoMemoria, propuestasMemoria } from './memoria.ts';
import type { ConsultaSelect, Contexto, Rest, ResultadoRest } from './contrato.ts';

const CTX: Contexto = {
  usoId: 1,
  clienteId: 7,
  clienteNombre: 'Cliente demo',
  rol: 'global',
  sucursalId: null,
  sucursalNombre: null,
  costosVisibles: true,
  monedaDefault: 'USD',
  hoy: '2026-11-27',
};
const MEMORIA = [{ id: 4, tipo: 'vocabulario', texto: 'Llaman tractores a los 6x4.' }];

function fakeRest(rpc: (fn: string) => ResultadoRest = () => ({ ok: true, filas: [] })) {
  const consultas: ConsultaSelect[] = [];
  const rpcs: Array<{ fn: string; args: Record<string, unknown> }> = [];
  const rest: Rest = {
    select(c) {
      consultas.push(c);
      return Promise.resolve({ ok: true, filas: MEMORIA });
    },
    rpc(fn, args) {
      rpcs.push({ fn, args });
      return Promise.resolve(rpc(fn));
    },
  };
  return { rest, consultas, rpcs };
}

const llamada = (nombre: string, a: unknown) => ({ nombre, argumentos: JSON.stringify(a) });

Deno.test('leer: solo la memoria activa y vigente del cliente', async () => {
  const { rest, consultas } = fakeRest();
  assertEquals(await leerMemoria(CTX, rest), MEMORIA);
  assertEquals(consultas[0].filtros, [
    ['cliente_id', 'eq.7'],
    ['estado', 'eq.activa'],
    ['or', '(vence_at.is.null,vence_at.gt.2026-11-27)'],
  ]);
});

Deno.test('el pedido de memoria solo lleva la pregunta de la persona y la memoria', () => {
  const { mensajes } = pedidoMemoria('Recordar que el taller abre los lunes', MEMORIA);
  const lista = mensajes as Array<{ role: string; content: string }>;
  assertEquals(lista.map((m) => m.role), ['system', 'user']);
  assert(lista[0].content.includes('Llaman tractores'));
  assertEquals(lista[1].content, 'Recordar que el taller abre los lunes');
});

Deno.test('propuestas: se validan, no inventan ids y son 3 como máximo', () => {
  const propuestas = propuestasMemoria([
    llamada('borrar_memoria', { id: 99 }),
    llamada('guardar_memoria', { tipo: 'otro', texto: 'abc' }),
    llamada('guardar_memoria', { tipo: 'criterio', texto: 'ab' }),
    llamada('guardar_memoria', { tipo: 'criterio', texto: 'Editar otra', id: 99 }),
    llamada('estado_flota', {}),
    llamada('guardar_memoria', { tipo: 'criterio', texto: 'Uno' }),
    llamada('guardar_memoria', { tipo: 'vocabulario', texto: 'Dos', id: 4 }),
    llamada('borrar_memoria', { id: 4 }),
    llamada('guardar_memoria', { tipo: 'criterio', texto: 'Cuatro' }),
  ], MEMORIA);
  assertEquals(propuestas, [
    { accion: 'guardar', id: null, tipo: 'criterio', texto: 'Uno' },
    { accion: 'guardar', id: 4, tipo: 'vocabulario', texto: 'Dos' },
    { accion: 'borrar', id: 4 },
  ]);
});

Deno.test('aplicar: usa las RPC con origen asistente y anuncia cada cambio', async () => {
  const { rest, rpcs } = fakeRest(() => ({ ok: true, filas: [{ id: 9, texto: 'Uno' }] }));
  const cambios = await aplicarMemoria(
    [{ accion: 'guardar', id: null, tipo: 'criterio', texto: 'Uno' }, { accion: 'borrar', id: 4 }],
    MEMORIA,
    CTX,
    rest,
  );
  assertEquals(rpcs.map((r) => [r.fn, r.args.p_origen, r.args.p_cliente_id]), [
    ['asistente_memoria_guardar', 'asistente', 7],
    ['asistente_memoria_borrar', 'asistente', 7],
  ]);
  assertEquals(cambios, [
    { accion: 'creada', id: 9, texto: 'Uno' },
    { accion: 'borrada', id: 4, texto: 'Llaman tractores a los 6x4.' },
  ]);
});

Deno.test('aplicar: el rechazo de la base se anuncia sin repetir el texto; repetida no se anuncia', async () => {
  const propuesta = [{ accion: 'guardar' as const, id: null, tipo: 'criterio', texto: 'Cuesta USD 400' }];
  const rechazo = fakeRest(() => ({ ok: false, status: 400, code: '23514', mensaje: 'precios_o_costos' }));
  assertEquals(await aplicarMemoria(propuesta, [], CTX, rechazo.rest), [
    { accion: 'rechazada', id: null, texto: '', motivo: 'La memoria no guarda precios ni costos.' },
  ]);
  const repetida = fakeRest(() => ({ ok: false, status: 409, code: '23505' }));
  assertEquals(await aplicarMemoria(propuesta, [], CTX, repetida.rest), []);
});
