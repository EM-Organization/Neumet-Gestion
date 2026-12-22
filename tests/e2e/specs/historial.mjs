// «Atrás», «adelante» y recarga del navegador recorren las pantallas del panel (domain/historial.js + core/nav.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { flujo, dormir, abrirDetallePorMatricula, irA } from '../lib/flujo.mjs';
import { vehiculosVisibles } from '../lib/verdad.mjs';

const activa = vista => `document.querySelector('#view-${vista}').classList.contains('active')`;
const enVista = (p, vista) => p.esperar(activa(vista), { que: `vista ${vista} activa` });
// Diferido: al salir del panel, el contexto de la página se destruye antes de que responda la evaluación.
const atras = p => p.eval('void setTimeout(() => history.back())');
const adelante = p => p.eval('history.forward()');
const detalleDe = (p, patente) => p.esperar(
  `${activa('vehiculo-detalle')} && document.querySelector('#vd-cab').textContent.includes(${JSON.stringify(patente)}) && document.querySelectorAll('#vd-diagrama .vd-rueda').length > 0`,
  { que: `detalle de ${patente}` });
async function recargar(p) {
  await p.eval('window.__antes = true');
  await p.send('Page.reload');
  await p.esperar('!window.__antes && document.readyState === "complete"', { que: 'página recargada' });
}
const modalAbierto = id => `document.querySelector('#${id}').classList.contains('show')`;

export function registrar(env) {
  test('historial: atrás y adelante recorren las pantallas, la recarga se queda y la primera pantalla sale del panel', async () => {
    const [a, b] = await vehiculosVisibles(env, 'global');
    await flujo(env, 'historial', 'global', async p => {
      await enVista(p, 'inicio');
      await abrirDetallePorMatricula(p, a.patente);
      assert.match(await p.eval('location.search'), new RegExp(`vehiculo=${a.id}\\b`));

      await atras(p); await enVista(p, 'vehiculos');
      assert.equal(await p.eval('location.search'), '?vista=vehiculos', 'fuera del detalle la URL no arrastra el vehículo');
      await atras(p); await enVista(p, 'inicio');
      await adelante(p); await enVista(p, 'vehiculos');
      await adelante(p); await detalleDe(p, a.patente);

      // Elegir una rueda no agrega una entrada: queda recordada en la del vehículo.
      const entradas = await p.eval('history.length');
      await p.click('#vd-diagrama .vd-rueda[data-pos="3"]');
      await p.esperar(`/pos=3\\b/.test(location.search)`, { que: 'la rueda en la URL' });
      assert.equal(await p.eval('history.length'), entradas);

      await recargar(p);
      await detalleDe(p, a.patente);
      await p.esperar(`document.querySelector('#vd-panel').classList.contains('abierto') && !!document.querySelector('#vd-diagrama .vd-rueda.sel[data-pos="3"]')`, { que: 'la rueda 3 tras recargar' });

      // Dos vehículos seguidos: atrás vuelve al anterior, con su propia rueda.
      await abrirDetallePorMatricula(p, b.patente);
      await detalleDe(p, b.patente);
      await atras(p); await enVista(p, 'vehiculos');
      await atras(p); await detalleDe(p, a.patente);
      assert.match(await p.eval('location.search'), /pos=3\b/);

      // Con una ventana abierta, atrás la cierra sin cambiar de pantalla.
      await p.esperar(`!!document.querySelector('#vd-panel [data-action="neumatico-retirar"]')`, { que: 'acciones del neumático' });
      await p.click('#vd-panel [data-action="neumatico-retirar"]');
      await p.esperar(modalAbierto('modal-retirar'), { que: 'ventana de retirar' });
      await atras(p);
      await p.esperar(`!(${modalAbierto('modal-retirar')})`, { que: 'ventana cerrada con atrás' });
      await dormir(300);
      await detalleDe(p, a.patente);
      await atras(p); await enVista(p, 'vehiculos');

      await atras(p); await enVista(p, 'inicio');
      await atras(p);
      await p.esperar(`location.href === 'about:blank'`, { que: 'salida del panel desde la primera pantalla' });
    });
  });

  test('historial: en la primera pantalla, atrás cierra la ventana abierta antes de salir del panel', async () => {
    const [a] = await vehiculosVisibles(env, 'global');
    await flujo(env, 'historial-enlace', 'global', async p => {
      await detalleDe(p, a.patente);
      await p.esperar(`!!document.querySelector('#vd-panel [data-action="neumatico-retirar"]')`, { que: 'acciones del neumático' });
      await p.click('#vd-panel [data-action="neumatico-retirar"]');
      await p.esperar(modalAbierto('modal-retirar'), { que: 'ventana de retirar' });
      await atras(p);
      await p.esperar(`!(${modalAbierto('modal-retirar')})`, { que: 'ventana cerrada con atrás' });
      await dormir(300);
      await detalleDe(p, a.patente);
      await atras(p);
      await p.esperar(`location.href === 'about:blank'`, { que: 'salida del panel' });
    }, { ruta: `/adminpanel/index.html?vehiculo=${a.id}&pos=1` });
  });

  test('historial: la ficha de un cliente se recupera con atrás y al recargar', async () => {
    await flujo(env, 'historial-ficha', 'admin', async p => {
      await irA(p, 'clientes');
      await p.esperar(`!!document.querySelector('#view-clientes [data-action="abrirFichaCliente"]')`, { que: 'lista de clientes' });
      await p.click('#view-clientes [data-action="abrirFichaCliente"]');
      await enVista(p, 'ficha');
      const nombre = await p.esperar(`(n => (n !== 'Cliente' ? n : false))(document.querySelector('#ficha-nombre').textContent)`, { que: 'ficha cargada' });
      await recargar(p);
      await enVista(p, 'ficha');
      await p.esperar(`document.querySelector('#ficha-nombre').textContent === ${JSON.stringify(nombre)}`, { que: 'la misma ficha tras recargar' });
      await atras(p); await enVista(p, 'clientes');
      await adelante(p); await enVista(p, 'ficha');
    });
  });
}
