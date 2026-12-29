// Recorrido de humo del asistente de reportes (docs/24 §2 y §6; datos simulados por asistente.fixture.js).
//   window.asistenteFlow(w, d, sleep, fail, log, quien)
//   quien: 'cliente' (administrador de empresa), 'sucursal' (usuario de sucursal, sin selector) o
//          'neumet' (equipo Neumet: elige cliente y puede cambiarlo con una respuesta en vuelo).
// Lo que se prueba: envío por Enter (y que Shift+Enter y Enter mantenido no envían), doble envío, errores
// 429/500 con y sin «Volver a intentar», historial que se envía, escape del HTML de la respuesta, CSV de una
// tabla y reporte listo, los bloques de un informe y su descarga, el progreso, la repregunta y las sugerencias, los
// avisos y la pantalla de memoria, el precio de referencia, los enlaces, el cambio de cliente que vacía la conversación y
// descarta la respuesta vieja, y el cierre de sesión.
window.asistenteFlow = async function (w, d, sleep, fail, log, quien) {
  var fx = w.__asisFx, pref = 'asistente(' + quien + '): ', EQUIPO = quien === 'neumet';
  var $ = function (s) { return d.querySelector(s); }, all = function (s) { return d.querySelectorAll(s); };
  var visible = function (el) { return !!el && el.getClientRects().length > 0; };
  var texto = function () { return $('#asis-historial').textContent; };
  var estado = function () { return $('#asis-estado').textContent; };
  var listo = function (id) { return $('#asis-listos button[data-reporte="' + id + '"]'); };
  var respuestas = function () { return all('#asis-historial .asis-respuesta').length; };
  var sinRespuesta = function () { return all('#asis-historial .asis-sin-respuesta').length; };
  var ultimo = function () { return fx.pedidos[fx.pedidos.length - 1]; };
  var esperar = async function (cond, que) { for (var t = 0; t < 200; t++) { if (cond()) return true; await sleep(25); } fail(pref + 'timeout esperando ' + que); return false; };
  var fin = function () { return !$('#asis-enviar').disabled; };
  var enviar = function (t) { $('#asis-pregunta').value = t; $('#asis-form').requestSubmit(); };
  var cambiarCliente = function (id) { var s = $('#rep-cliente'); s.value = id; s.dispatchEvent(new w.Event('change', { bubbles: true })); };

  // Pintado inicial: los reportes con costos no se ofrecen a la sucursal
  if (!(await esperar(function () { return listo('alertas'); }, 'botón Alertas de la flota'))) return;
  var COSTOS = quien !== 'sucursal';
  if (!listo('descartadas') || !!listo('mensual') !== COSTOS || !!listo('trimestral') !== COSTOS) fail(pref + 'reportes listos que no corresponden al perfil');
  if (listo('alertas').textContent !== 'Alertas de la flota') fail(pref + 'título del reporte listo: ' + listo('alertas').textContent);
  // El precio de referencia solo lo ve el perfil global
  if (quien === 'cliente') await esperar(function () { return visible($('#rep-precio-card')); }, 'precio de referencia');
  else { await sleep(100); if (visible($('#rep-precio-card'))) fail(pref + 'el precio de referencia debe verse solo para el perfil global'); }
  // El selector de cliente solo lo ve el equipo Neumet
  if (visible($('#rep-asistente .asis-cliente')) !== EQUIPO) fail(pref + 'el selector de cliente del asistente debe verse solo para el equipo Neumet');
  // El ejemplo del campo no menciona costos cuando el perfil no los ve (sucursal)
  var ejemplo = $('#asis-pregunta').placeholder;
  if ((ejemplo.indexOf('costo por km') !== -1) === (quien === 'sucursal')) fail(pref + 'el ejemplo del campo no corresponde al perfil: ' + ejemplo);

  if (EQUIPO) {
    if (!$('#asis-pregunta').disabled || estado().indexOf('Elegir un cliente.') === -1) fail(pref + 'sin cliente elegido debe pedir «Elegir un cliente.»');
    if (!listo('alertas').disabled) fail(pref + 'sin cliente, el reporte listo debe estar deshabilitado');
    cambiarCliente('1');
    await esperar(function () { return !$('#asis-pregunta').disabled; }, 'campo habilitado tras elegir cliente');
  }

  // Enter envía; Shift+Enter y Enter mantenido no
  var campo = $('#asis-pregunta');
  campo.value = 'Sin envío';
  campo.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Enter', shiftKey: true, bubbles: true }));
  campo.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Enter', repeat: true, bubbles: true }));
  await sleep(50);
  if (fx.pedidos.length !== 0) fail(pref + 'Shift+Enter o Enter mantenido enviaron una pregunta');

  // Envío por Enter: respuesta con párrafo, tabla, CSV y fuente
  campo.value = '¿Cuántas alertas hay?';
  campo.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  await esperar(fin, 'respuesta a la primera pregunta');
  if (fx.pedidos.length !== 1 || ultimo().pregunta !== '¿Cuántas alertas hay?') fail(pref + 'pedido incorrecto: ' + JSON.stringify(fx.pedidos));
  if (ultimo().historial.length !== 0) fail(pref + 'la primera pregunta no debe llevar historial');
  if (EQUIPO ? ultimo().cliente_id !== 1 : ultimo().cliente_id !== null) fail(pref + 'cliente_id del pedido: ' + ultimo().cliente_id);
  if (texto().indexOf('Hay 2 alertas activas.') === -1) fail(pref + 'no se pintó el párrafo de la respuesta');
  if (!$('#asis-historial table') || texto().indexOf('Desgaste') === -1) fail(pref + 'no se pintó la tabla');
  if (texto().indexOf('Datos de alertas activas, 2 filas') === -1) fail(pref + 'falta la línea de fuente');
  if (campo.value !== '' || d.activeElement !== campo) fail(pref + 'tras enviar el campo debe vaciarse y recuperar el foco');

  // Doble envío: mientras hay una pregunta en vuelo, el campo, el botón y el reporte listo no envían
  fx.cola.push({ demoraMs: 400 });
  campo.value = 'Doble envío';
  $('#asis-form').requestSubmit();
  if (!$('#asis-pregunta').disabled || $('#asis-enviar').disabled !== true) fail(pref + 'en vuelo, el campo y Preguntar deben estar deshabilitados');
  campo.value = 'Segundo envío';
  $('#asis-form').requestSubmit();
  listo('alertas').click();
  await esperar(fin, 'fin del doble envío');
  if (fx.pedidos.length !== 2) fail(pref + 'doble envío: se enviaron ' + (fx.pedidos.length - 1) + ' pedidos en lugar de 1');
  campo.value = '';

  // Error 429: mensaje de límite, sin «Volver a intentar»
  fx.cola.push({ status: 429, body: { error: 'limite_diario' } });
  enviar('Pregunta con límite');
  await esperar(fin, 'respuesta 429');
  if (estado().indexOf('Se alcanzó el límite de 60 preguntas por día.') === -1) fail(pref + '429 sin mensaje de límite: ' + estado());
  if ($('[data-asis-reintentar]')) fail(pref + '429 no debe ofrecer Volver a intentar');
  if (sinRespuesta() !== 1) fail(pref + 'la pregunta del 429 debe quedar «Sin respuesta»');

  // Error 500: mensaje genérico con «Volver a intentar», que reenvía la misma pregunta sin el turno fallido
  fx.cola.push({ status: 500, body: { error: 'interno' } });
  enviar('Reintentar mi pregunta');
  await esperar(fin, 'respuesta 500');
  if (estado().indexOf('No se pudo generar la respuesta.') === -1 || !$('[data-asis-reintentar]')) fail(pref + '500 sin mensaje o sin Volver a intentar');
  var antes = fx.pedidos.length;
  $('[data-asis-reintentar]').click();
  await esperar(fin, 'reintento');
  if (fx.pedidos.length !== antes + 1 || ultimo().pregunta !== 'Reintentar mi pregunta') fail(pref + 'el reintento no reenvió la pregunta');
  // Historial: solo los pares completos (dos preguntas con respuesta); la fallida no entra
  if (ultimo().historial.length !== 4) fail(pref + 'historial del reintento: ' + ultimo().historial.length + ' turnos, se esperaban 4');
  if ($('[data-asis-reintentar]') || sinRespuesta() !== 1) fail(pref + 'tras el reintento exitoso: sin respuesta=' + sinRespuesta());

  // La respuesta es texto: el HTML que venga del modelo no se interpreta
  fx.cola.push({ status: 200, body: { ok: true, bloques: [{ tipo: 'parrafo', texto: '<img src=x>' }], fuentes: [], cuota: null } });
  enviar('Escapar');
  await esperar(fin, 'respuesta con HTML');
  if ($('#asis-historial img')) fail(pref + 'una respuesta con HTML se pintó como HTML');
  if (texto().indexOf('<img src=x>') === -1) fail(pref + 'la respuesta no mostró el texto tal cual');

  // CSV de la tabla de la primera respuesta (BOM, celdas y nombre de archivo)
  var blobs = [], descargas = [];
  var crearUrl = w.URL.createObjectURL; w.URL.createObjectURL = function (b) { blobs.push(b); return crearUrl.call(w.URL, b); };
  w.HTMLAnchorElement.prototype.click = function () { descargas.push(this.download); };
  $('#asis-historial [data-asis-csv="0"]').click();
  if (descargas.length !== 1 || !/^neumet-asistente_.*\.csv$/.test(descargas[0])) fail(pref + 'nombre del CSV: ' + descargas.join(','));
  // Blob.text() quita el BOM (decodificación UTF-8 de la especificación): se decodifica con ignoreBOM para verlo
  var bytesCsv = blobs.length ? new Uint8Array(await blobs[0].arrayBuffer()) : new Uint8Array(0);
  var csv = new w.TextDecoder('utf-8', { ignoreBOM: true }).decode(bytesCsv);
  if (csv.charCodeAt(0) !== 0xFEFF || csv.indexOf('Tipo,Vehículos\r\nDesgaste,2\r\n') === -1) fail(pref + 'contenido del CSV: ' + JSON.stringify(csv));

  // Reporte listo: manda la pregunta fija de docs/24
  listo('alertas').click();
  await esperar(fin, 'reporte listo');
  if (ultimo().pregunta !== 'Alertas activas de la flota agrupadas por tipo y severidad, con los vehículos afectados. Usar alertas_activas.') fail(pref + 'pregunta del reporte listo: ' + ultimo().pregunta);

  // Informe: bloques, gráfico sin recursos externos, descarga, impresión, repregunta, sugerencias y memoria
  var informe = { ok: true, titulo: 'Estado de la flota', modelo: 'm', cuota: null, fuentes: [],
    bloques: [
      { tipo: 'cifra', etiqueta: 'Neumáticos a retirar', valor: '4' },
      { tipo: 'grafico', clase: 'barras', titulo: 'Por marca', etiquetas: ['<img src=x>', 'Pirelli'], series: [{ nombre: 'Km', valores: [10, 20] }],
        fuente: { tool: 'alertas_activas', filas: 2 } },
      { tipo: 'semaforo', elementos: [{ etiqueta: 'Desgaste', estado: 'critico' }] },
      { tipo: 'tabla', columnas: ['Vehículo', 'Quema'], filas: [['ABC1234', 'S-001']], vehiculos: [10], cubiertas: ['S-001'] }
    ],
    aclaracion: { pregunta: '¿De qué mes?', opciones: ['Octubre', 'Noviembre'] },
    sugerencias: ['Ver el detalle por eje'],
    memoria: { cambios: [{ accion: 'creada', id: 2, texto: 'Llaman «coche» al vehículo' }, { accion: 'rechazada', id: null, texto: '', motivo: 'La memoria no guarda precios ni costos.' }],
      usada: [{ id: 2, tipo: 'vocabulario', texto: 'Llaman «coche» al vehículo' }] } };
  // Progreso: el paso se muestra antes de que llegue el resultado
  fx.cola.push({ lineas: [{ linea: { paso: 'Consultando la flota' } }, { linea: { fin: { status: 200, body: informe } }, demoraMs: 300 }] });
  enviar('Armar un informe');
  await esperar(function () { return estado().indexOf('Consultando la flota…') !== -1; }, 'paso de progreso');
  await esperar(fin, 'informe');
  if (ultimo().progreso !== true) fail(pref + 'el pedido debe solicitar progreso');
  if (!$('#asis-historial .asis-grafico svg') || !$('#asis-historial .asis-semaforo') || !$('#asis-historial .asis-cifra')) fail(pref + 'faltan bloques del informe');
  if ($('#asis-historial img') || estado().trim() !== '') fail(pref + 'HTML interpretado o estado sin limpiar: ' + estado());
  if (!$('#asis-historial [data-asis-vehiculo="10"]') || !$('#asis-historial [data-asis-quema="S-001"]')) fail(pref + 'faltan los enlaces a vehículo y neumático');
  if (texto().indexOf('La memoria no guarda precios ni costos.') === -1 || texto().indexOf('Se usó la memoria (1)') === -1) fail(pref + 'faltan los avisos de memoria');

  blobs.length = 0; descargas.length = 0;
  var botones = all('#asis-historial [data-asis-informe]');
  botones[botones.length - 1].click();
  var documento = blobs.length ? await blobs[0].text() : '';
  if (!/^neumet-informe_.*\.html$/.test(descargas[0] || '')) fail(pref + 'nombre del informe: ' + descargas[0]);
  if (documento.indexOf('<svg') === -1 || documento.indexOf("default-src 'none'") === -1 || /<script|<img|<link|src=["']http|<button/i.test(documento)) fail(pref + 'el informe descargado debe tener el gráfico y ningún script, botón ni recurso externo');
  var imprimir = w.open, abierta = '';
  w.open = function () { return null; };
  var impresiones = all('#asis-historial [data-asis-pdf]');
  impresiones[impresiones.length - 1].click();
  if (estado().indexOf('bloqueó la ventana') === -1) fail(pref + 'una ventana bloqueada debe avisarse');
  w.open = imprimir;

  // Deshacer un cambio de memoria: un solo envío aunque se pulse dos veces
  var deshacer = $('#asis-historial [data-asis-deshacer]');
  deshacer.click(); deshacer.click();
  await esperar(function () { return texto().indexOf('Cambio de memoria deshecho.') !== -1; }, 'cambio deshecho');
  var restaurar = fx.rpcs.filter(function (r) { return r.nombre === 'asistente_memoria_restaurar'; });
  if (restaurar.length !== 1 || restaurar[0].args.p_id !== 2 || restaurar[0].args.p_cliente_id !== 1) fail(pref + 'deshacer: ' + JSON.stringify(restaurar));

  // Repregunta y sugerencias: un clic pregunta; las anteriores dejan de ofrecerse
  if (all('#asis-historial [data-asis-preguntar]').length !== 3) fail(pref + 'faltan las opciones o las sugerencias');
  $('#asis-historial [data-asis-preguntar="Noviembre"]').click();
  await esperar(fin, 'respuesta a la repregunta');
  if (ultimo().pregunta !== 'Noviembre') fail(pref + 'la opción no se envió');
  if ($('#asis-historial [data-asis-preguntar]')) fail(pref + 'las opciones de un turno anterior siguen ofrecidas');

  // Un resultado cortado a mitad del progreso queda como fallo con reintento
  fx.cola.push({ lineas: [{ linea: { paso: 'Consultando la flota' } }] });
  enviar('Respuesta cortada');
  await esperar(fin, 'respuesta cortada');
  if (!$('[data-asis-reintentar]')) fail(pref + 'una respuesta cortada debe permitir reintentar');

  // Pantalla de memoria: editar con Enter, rechazo sin perder lo escrito, borrar y restaurar
  $('#asis-memoria').click();
  var modal = $('#modal-memoria'), lista = function () { return $('#asis-mem-lista').textContent; };
  await esperar(function () { return $('[data-mem-editar="2"]'); }, 'entradas de la memoria');
  if (!modal.classList.contains('show') || $('#asis-mem-lista img')) fail(pref + 'memoria sin abrir o con HTML interpretado');
  $('[data-mem-editar="2"]').click();
  fx.rechazo = { code: '23514', message: 'precios_o_costos' };
  $('#asis-mem-texto').value = 'Cuesta mil pesos';
  $('[data-mem-form]').requestSubmit();
  await esperar(function () { return $('#asis-mem-aviso').textContent.indexOf('no guarda precios') !== -1; }, 'rechazo de la memoria');
  if (!$('#asis-mem-texto') || $('#asis-mem-texto').value !== 'Cuesta mil pesos' || $('#asis-mem-texto').disabled) fail(pref + 'tras un rechazo se pierde lo escrito');
  $('#asis-mem-texto').value = 'Llaman unidad al vehículo';
  var antesGuardar = fx.rpcs.length;
  $('[data-mem-form]').requestSubmit(); $('[data-mem-form]').requestSubmit();
  await esperar(function () { return lista().indexOf('Llaman unidad al vehículo') !== -1 && !$('#asis-mem-texto'); }, 'entrada guardada');
  if (fx.rpcs.length !== antesGuardar + 1) fail(pref + 'doble envío al guardar la memoria');
  $('[data-mem-editar="2"]').click();
  $('[data-mem-borrar="2"]').click();
  await esperar(function () { return $('[data-mem-restaurar="2"]'); }, 'entrada borrada');
  $('[data-mem-restaurar="2"]').click();
  await esperar(function () { return $('[data-mem-editar="2"]'); }, 'entrada restaurada');
  $('#asis-mem-vaciar').click();
  if ($('#modal-confirm').classList.contains('show')) fail(pref + 'vaciar la memoria abre una ventana sobre otra');
  if (!$('[data-mem-editar="2"]') || $('#asis-mem-aviso').textContent.indexOf('Se borran todas') === -1) fail(pref + 'vaciar la memoria debe avisar antes de borrar');
  $('#asis-mem-vaciar').click();
  await esperar(function () { return $('#asis-mem-vaciar').disabled && !$('[data-mem-editar]'); }, 'memoria vaciada');
  $('#modal-memoria [data-action="cerrarMemoria"]').click();
  if (modal.classList.contains('show')) fail(pref + 'la memoria no se cerró');

  // Precio de referencia (perfil global): Enter guarda; un monto mal escrito no llega a la base; vacío lo quita
  if (quien === 'cliente') {
    var precios = function () { return fx.rpcs.filter(function (r) { return r.nombre === 'precio_referencia_fijar'; }); };
    $('#rep-precio-monto').value = 'doce';
    $('#rep-precio-form').requestSubmit();
    if (precios().length !== 0 || !$('#rep-precio-error').textContent) fail(pref + 'un monto inválido no debe enviarse');
    $('#rep-precio-monto').value = '1250,50';
    $('#rep-precio-form').requestSubmit();
    await esperar(function () { return !$('#rep-precio-guardar').disabled; }, 'precio guardado');
    if (precios().length !== 1 || precios()[0].args.p_monto !== 1250.5 || precios()[0].args.p_cliente_id !== 1) fail(pref + 'precio enviado: ' + JSON.stringify(precios()));
    $('#rep-precio-monto').value = '';
    $('#rep-precio-form').requestSubmit();
    await esperar(function () { return !$('#rep-precio-guardar').disabled; }, 'precio quitado');
    if (precios()[1].args.p_monto !== null) fail(pref + 'el monto vacío debe quitar el precio');
  }

  // Volver a Reportes conserva el cliente, la conversación y lo escrito
  var turnos = respuestas();
  $('#asis-pregunta').value = 'Texto sin enviar';
  $('.nav-item[data-view="stock"]').click();
  await sleep(100);
  $('.nav-item[data-view="reportes"]').click();
  await sleep(150);
  if (respuestas() !== turnos || $('#asis-pregunta').value !== 'Texto sin enviar') fail(pref + 'al volver a Reportes se perdió la conversación o lo escrito');
  if (EQUIPO && $('#rep-cliente').value !== '1') fail(pref + 'al volver a Reportes se perdió el cliente elegido');

  if (EQUIPO) {
    // Cambio de cliente con una respuesta en vuelo: la conversación se vacía, el campo queda libre y la respuesta vieja no se pinta
    fx.cola.push({ demoraMs: 400 });
    var antesVuelo = fx.pedidos.length;
    enviar('En vuelo para el cliente uno');
    // El cambio tiene que llegar con la petición ya en vuelo (pedir espera la sesión antes del fetch)
    await esperar(function () { return fx.pedidos.length > antesVuelo; }, 'pedido en vuelo');
    cambiarCliente('2');
    if ($('#asis-pregunta').disabled) fail(pref + 'al cambiar de cliente el campo debe quedar libre');
    if (texto().trim() !== '' || estado().trim() !== '') fail(pref + 'al cambiar de cliente debe vaciarse la conversación y el estado');
    await sleep(600);
    if (texto().trim() !== '' || estado().trim() !== '') fail(pref + 'la respuesta del cliente anterior se pintó después del cambio');
    enviar('Con el cliente dos');
    await esperar(fin, 'respuesta con el cliente dos');
    if (ultimo().cliente_id !== 2 || ultimo().historial.length !== 0) fail(pref + 'tras cambiar: cliente_id=' + ultimo().cliente_id + ', historial=' + ultimo().historial.length);
  }

  // Cerrar sesión con una respuesta en vuelo: no queda nada de la conversación para la sesión siguiente
  fx.cola.push({ demoraMs: 300 });
  var antesSalir = fx.pedidos.length;
  enviar('En vuelo al salir');
  await esperar(function () { return fx.pedidos.length > antesSalir; }, 'pedido en vuelo al salir');
  $('#asis-memoria').click();
  $('#logout-btn').click();
  await sleep(500);
  if (texto().trim() !== '' || $('#asis-pregunta').value !== '') fail(pref + 'tras cerrar sesión queda la conversación');
  if ($('#modal-memoria').classList.contains('show') || $('#asis-mem-lista').textContent.trim() !== '') fail(pref + 'tras cerrar sesión queda la memoria a la vista');
};
