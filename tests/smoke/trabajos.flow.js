// Humo de «Trabajos» (administrador de empresa): lista de la semana, inspecciones y marca de revisada.
window.trabajosFlow = async function (w, d, sleep, fail, log) {
  var fx = w.__trabajosFx, $ = function (s) { return d.querySelector(s); };
  var texto = function (s) { return $(s).textContent.replace(/\s+/g, ' '); };
  var nav = $('.nav-item[data-view="trabajos"]');
  if (!nav || nav.style.display === 'none') { fail('trabajos: sin ítem de menú'); return; }
  nav.click(); await sleep(500);
  if (!$('#view-trabajos').classList.contains('active')) fail('trabajos: vista no activa');
  if (!/Retirar/.test(texto('#trab-lista')) || !/2,5 mm/.test(texto('#trab-lista')) || !/Primera rotación/.test(texto('#trab-lista'))) fail('trabajos: faltan acciones: ' + texto('#trab-lista'));
  if (!/2 trabajos en 1 vehículo/.test(texto('#trab-total'))) fail('trabajos: total: ' + texto('#trab-total'));
  if (!/Semana del 15\/06/.test(texto('#trab-semana'))) fail('trabajos: semana: ' + texto('#trab-semana'));

  $('#trab-a-inspecciones').click(); await sleep(500);
  if (!$('#view-inspecciones').classList.contains('active')) fail('inspecciones: vista no activa');
  if ($('#insp-fecha').value !== '2026-06-14') fail('inspecciones: fecha ' + $('#insp-fecha').value);
  var t = texto('#insp-lista');
  if (!/mayor bajada 2,0 mm/.test(t) || !/3\.000 km/.test(t) || !/Sin medición anterior/.test(t) || !/A revisar/.test(t)) fail('inspecciones: resumen: ' + t);
  if (d.body.innerHTML.indexOf('<Camión>') !== -1) fail('inspecciones: nombre sin escapar');

  $('#insp-lista [data-action="inspeccionMarcar"]').click(); await sleep(300);
  var r = fx.rpcs.filter(function (x) { return x.nombre === 'inspeccion_revisar'; });
  if (r.length !== 1 || r[0].args.p_vehiculo_id !== 10 || r[0].args.p_fecha !== '2026-06-14' || r[0].args.p_revisada !== true) fail('inspecciones: RPC ' + JSON.stringify(r));
  if (w.history.state && w.history.state.vista !== 'inspecciones') fail('inspecciones: el historial no guarda la pestaña');
  if (!/todo revisado/.test(texto('#insp-total')) || !/Revisada/.test(texto('#insp-lista'))) fail('inspecciones: no quedó revisada');
  $('#trab-b-mes').click(); await sleep(500);
  if (!$('#view-inspeccionados').classList.contains('active')) fail('del mes: vista no activa');
  var m = texto('#mes-tbody');
  if (!/3,5 mm/.test(m) || !/14\/0?6/.test(m) || $('#mes-mes').value !== '2026-06') fail('del mes: fila: ' + m + ' / ' + $('#mes-mes').value);
  if (!/1 vehículo/.test(texto('#mes-total'))) fail('del mes: total');
  if (d.body.innerHTML.indexOf('<245>') !== -1) fail('del mes: número sin escapar');
  log.push('trabajos: semana, inspecciones, marca y del mes ok');
};
