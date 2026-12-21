// Trabajos de la semana (RN-18) e Inspecciones (RN-19, CA-19) contra base real: la pantalla muestra lo que calcula la base,
// la marca de revisada persiste, y los roles sin permiso no pueden marcar. Lo sembrado se borra al salir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { flujo, irA, texto } from '../lib/flujo.mjs';
import { json } from '../lib/verdad.mjs';

async function rpcApi(env, rol, nombre, cuerpo) {
  const r = await fetch(`${env.rest.base}/rpc/${nombre}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.sesion(rol).jwt}`, apikey: 'x', 'Content-Type': 'application/json' },
    body: JSON.stringify(cuerpo)
  });
  return { status: r.status, body: await r.json().catch(() => null) };
}

export function registrar(env) {
  test('Trabajos (global): la lista de la semana coincide con plan_de_trabajo y la inspección se marca como revisada', async () => {
    const v = json(env, `select id, cliente_id from public.vehiculos where patente = 'DEMO010'`)[0];
    const medAntes = Number(env.sql(`select coalesce(max(id), 0) from public.mediciones`));
    // Una inspección de ayer, posterior a cualquier otra del demo.
    // Repite la última lectura de cada cubierta: no cambia estados ni alertas del demo para las pruebas que siguen.
    env.sql(`insert into public.mediciones (vehiculo_id, cliente_id, device_id, posicion, mm1, mm2, mm3, idneumatico, created_at)
      select distinct on (posicion) vehiculo_id, cliente_id, 'e2e', posicion, mm1, mm2, mm3, idneumatico, now() - interval '1 day'
        from public.mediciones where vehiculo_id = ${v.id} and calidad <> 'invalidada' and idneumatico is not null
       order by posicion, created_at desc`);
    const plan = json(env, `select public.plan_de_trabajo(${v.cliente_id}) as p`)[0].p;
    try {
      await flujo(env, 'trabajos', 'global', async p => {
        await irA(p, 'trabajos');
        await p.esperar(`document.querySelectorAll('#trab-lista .trab-card').length === ${plan.vehiculos.length}`, { que: 'vehículos con trabajos' });
        assert.match(await texto(p, '#trab-total'), new RegExp(`^${plan.totales.acciones} trabajo`));
        await p.click('#view-trabajos [data-trab-tab="inspecciones"]');
        await p.esperar(`document.querySelector('#insp-lista [data-vehiculo="${v.id}"]')`, { que: 'inspección del vehículo' });
        await p.click(`#insp-lista [data-vehiculo="${v.id}"] [data-action="inspeccionMarcar"]`);
        await p.esperar(`/Revisada/.test(document.querySelector('#insp-lista [data-vehiculo="${v.id}"]').textContent)`, { que: 'marca de revisada' });
        await p.click('#view-inspecciones [data-trab-tab="inspeccionados"]');
        await p.esperar(`document.querySelector('#mes-tbody tr[data-vehiculo="${v.id}"]')`, { que: 'coche en la lista del mes' });
      });
      assert.equal(Number(env.sql(`select count(*) from public.revisiones_medicion where vehiculo_id = ${v.id}`)), 1);
      const fecha = env.sql(`select fecha from public.revisiones_medicion where vehiculo_id = ${v.id}`).trim();
      for (const rol of ['admin', 'sinperfil', 'api']) {
        const r = await rpcApi(env, rol, 'inspeccion_revisar', { p_vehiculo_id: v.id, p_fecha: fecha });
        assert.equal(r.body?.code, '42501', `${rol} no marca inspecciones`);
      }
    } finally {
      env.sql(`delete from public.revisiones_medicion where vehiculo_id = ${v.id}`);
      env.sql(`delete from public.mediciones where id > ${medAntes}`);
    }
  });
}
