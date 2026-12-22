// Parque de neumáticos (Inicio) y seguimiento de montados (Reportes) contra base real: las cifras de la pantalla son las
// de la base con los permisos de cada rol.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { flujo, irA, texto } from '../lib/flujo.mjs';
import { json } from '../lib/verdad.mjs';

export function registrar(env) {
  test('parque y seguimiento (global): Inicio cuenta como la base y el informe lista cada neumático montado', async () => {
    const [{ cliente_id: cliente }] = json(env, `select cliente_id from public.vehiculos where patente = 'DEMO010'`);
    const [n] = json(env, `select count(*) filter (where n.estado = 'montado' and v.activo and v.deleted_at is null) as montados,
        count(*) filter (where n.estado = 'baja') as bajas
      from public.neumaticos n left join public.vehiculos v on v.id = n.vehiculo_id where n.cliente_id = ${cliente}`);
    await flujo(env, 'parque', 'global', async p => {
      await p.esperar(`document.querySelectorAll('#inicio-parque-cuerpo .parque-cifras li').length === 3`, { que: 'cifras del parque' });
      const cifras = await texto(p, '#inicio-parque-cuerpo .parque-cifras');
      assert.match(cifras.replace(/\./g, ''), new RegExp(`${n.montados}\\s*Montados`));
      assert.match(cifras.replace(/\./g, ''), new RegExp(`${n.bajas}\\s*De baja`));
      await p.click('#inicio-parque-cuerpo [data-args=\'["montados"]\']');
      await p.esperar(`document.querySelector('#inicio-parque-cuerpo [data-args=\\'["montados"]\\']').getAttribute('aria-pressed') === 'true'`, { que: 'filtro montados' });

      await irA(p, 'reportes');
      await p.click('[data-action="segVer"]');
      await p.esperar(`/neumáticos? montados?/.test(document.querySelector('#seg-resumen').textContent)`, { que: 'informe cargado' });
      assert.match((await texto(p, '#seg-resumen')).replace(/\./g, ''), new RegExp(`^${n.montados} neumático`));
      assert.ok(await p.eval(`document.querySelectorAll('#seg-lista tbody tr').length > 0`));
    });
  });

  test('odómetros (global): cargar desde Vehículos con Enter queda en la base y no permite bajar', async () => {
    const [v] = json(env, `select id, odometro_km from public.vehiculos where patente = 'DEMO010'`);
    const nuevo = Number(v.odometro_km || 0) + 1234;
    try {
      await flujo(env, 'odometros', 'global', async p => {
        await irA(p, 'vehiculos');
        await p.click('#btn-odometros');
        await p.esperar(`document.querySelector('#odo-${v.id}')`, { que: 'lista de odómetros' });
        const escribir = valor => p.eval(`(() => { const i = document.querySelector('#odo-${v.id}'); i.value = '${valor}';
          i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); })()`);
        await escribir(nuevo);
        await p.esperar(`/Guardado/.test(document.querySelector('[data-vehiculo="${v.id}"] .odo-estado')?.textContent || '')`, { que: 'guardado' });
        await escribir(1);
        await p.esperar(`/menor que el anterior/.test(document.querySelector('[data-vehiculo="${v.id}"] .odo-estado')?.textContent || '')`, { que: 'rechazo' });
      });
      assert.equal(Number(env.sql(`select odometro_km from public.vehiculos where id = ${v.id}`)), nuevo);
    } finally {
      env.sql(`update public.vehiculos set odometro_km = ${v.odometro_km ?? 'null'} where id = ${v.id}`);
    }
  });

  test('detalle de neumático (global): abre desde la fila de Stock con los datos de la base', async () => {
    const [c] = json(env, `select id, marca from public.neumaticos where cliente_id = (select cliente_id from public.vehiculos where patente = 'DEMO010')
      and estado = 'almacenado' and vehiculo_id is null order by id limit 1`);
    await flujo(env, 'neumatico-detalle', 'global', async p => {
      await irA(p, 'stock');
      await p.esperar(`document.querySelector('[data-cubierta="${c.id}"]')`, { que: 'fila de stock' });
      await p.click(`[data-cubierta="${c.id}"] .stk-desc`);
      await p.esperar(`document.querySelector('#modal-neumatico').classList.contains('show') && /Historial/.test(document.querySelector('#neu-det-cuerpo').textContent)`, { que: 'detalle con historial' });
      assert.ok((await texto(p, '#neu-det-titulo')).includes(c.marca));
      await p.click('#modal-neumatico [data-action="neumaticoDetalleCerrar"]');
      await p.esperar(`!document.querySelector('#modal-neumatico').classList.contains('show')`, { que: 'detalle cerrado' });
    });
  });
}
