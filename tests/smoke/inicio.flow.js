// Recorrido de humo de Inicio (¿qué requiere mi atención hoy?), visibilidad del menú por rol y accesibilidad básica.
// Lo invoca harness.html: await window.inicioFlow(w, d, sleep, fail, log, cliMode). Corre justo tras el login, sin navegar antes.
window.inicioFlow = async function(w, d, sleep, fail, log, cliMode){
  var $ = function(s){ return d.querySelector(s); }, all = function(s){ return Array.prototype.slice.call(d.querySelectorAll(s)); };
  var rol = cliMode ? 'cliente' : 'admin';
  var visible = function(el){ return !!el && el.getClientRects().length > 0; };
  var key = function(k, shift){ d.dispatchEvent(new w.KeyboardEvent('keydown', {key:k, shiftKey:!!shift, bubbles:true, cancelable:true})); };

  // --- Inicio es la vista de entrada para ambos roles ---
  await sleep(600);
  if(!$('#view-inicio').classList.contains('active')) fail('inicio('+rol+'): no es la vista inicial');
  if($('#breadcrumb-current').textContent !== 'Inicio') fail('inicio('+rol+'): breadcrumb '+$('#breadcrumb-current').textContent);
  var cont = $('#inicio-contenido');
  var txt = cont.textContent.replace(/\s+/g, ' ');
  // Fixtures de flota: 7 neumáticos (3 nuevo, 3 desgaste límite en 2 vehículos, 1 desconocido) en 4 vehículos
  if(!/3 de 7 neumáticos están en buen estado o con poco desgaste/.test(txt)) fail('inicio('+rol+'): falta la frase de proporción: '+txt.slice(0,200));
  if(all('#inicio-contenido .inicio-seg').length < 3) fail('inicio('+rol+'): falta la barra segmentada');
  var filas = all('#inicio-contenido [data-action="verVehiculo"]');
  if(!filas.length) fail('inicio('+rol+'): sin lista de vehículos que requieren atención');
  if(!/Requieren atención/.test(txt) || !/Próximos cambios/.test(txt)) fail('inicio('+rol+'): faltan bloques');
  if(!/1 neumático en desgaste límite/.test(txt)) fail('inicio('+rol+'): falta la causa del vehículo en desgaste límite');
  if(!/~6 semanas/.test(txt)) fail('inicio('+rol+'): faltan los próximos cambios con semanas');
  if(!/Dispositivos: \d+ de \d+ activos/.test(txt)) fail('inicio('+rol+'): falta la línea de dispositivos');
  // Un solo enlace a Alertas, con el filtro «Abiertas» (docs/10 ola 5): «Ver alertas abiertas (N)».
  var enlAbiertas = $('#inicio-contenido [data-action="alertasVerAbiertas"]');
  if(!enlAbiertas || !/Ver alertas abiertas \(\d+\)/.test(enlAbiertas.textContent)) fail('inicio('+rol+'): falta «Ver alertas abiertas (N)»');
  // Dispositivos: el cliente ve el dato sin enlace (no gestiona hardware); administración abre la vista.
  var enlDisp = $('#inicio-contenido [data-action="irA"][data-args=\'["dispositivos"]\']');
  if(cliMode && enlDisp) fail('inicio(cliente): enlaza a Dispositivos');
  if(!cliMode && !enlDisp) fail('inicio(admin): los dispositivos sin actividad no enlazan a Dispositivos');
  // Últimas mediciones (fixture de flota.fixture.js): 4 vehículos, una fila cada uno con su peor cambio
  var um = all('#inicio-contenido #inicio-h-ultimas ~ ul > li');
  if(um.length !== 4) fail('inicio('+rol+'): últimas mediciones: se esperaban 4 vehículos, hay '+um.length);
  else {
    var t0 = um[0].textContent.replace(/\s+/g, ' ');
    if(!/Coche 101/.test(t0) || /Camión/.test(t0) || /Coche 101 · Coche/.test(t0) || !/AB123CD/.test(t0) || !/14\/06\/2026/.test(t0)) fail('inicio('+rol+'): últimas mediciones: falta nombre, matrícula, coche o fecha: '+t0);
    // Una fila por vehículo: el peor cambio (estado primero, luego la mayor caída) y su diferencia en mm.
    if(!/Buen estado/.test(t0) ||!/\u22120,4/.test(t0)) fail('inicio('+rol+'): últimas mediciones: falta la comparativa: '+t0);
    // Sin repetir «(informativo)» por fila: va una vez en el pie del bloque.
    var infos = ($('#inicio-h-ultimas').parentNode.textContent.match(/\(informativo\)/g) || []).length;
    if(infos !== 1 || /\(informativo\)/.test(t0)) fail('inicio('+rol+'): "(informativo)" debe aparecer una vez en Últimas mediciones: '+infos);
    // RN-01 (regresión): sin fila en v_estado_neumaticos no hay huellas, así que el mini no pinta ninguna rueda por desgaste.
    // El promedio de la visita (3,67) se muestra solo como dato informativo; no puede dar un mínimo ni un estado.
    var t3 = um[3].textContent.replace(/\s+/g, ' ');
    if(um[3].querySelectorAll('.mini-veh .mv-rueda[fill]').length) fail('inicio('+rol+'): visita sin huellas (v_estado vacío) pinta ruedas por desgaste (RN-01): '+t3);
    if(!/Sin datos · Sin medición previa/.test(t3)) fail('inicio('+rol+'): visita sin huellas: debe decir Sin datos y Sin medición previa: '+t3);
    var t2 = um[2].textContent.replace(/\s+/g, ' ');
    // Camión 02: el de desgaste límite (−0,4) es el peor cambio aunque la otra rueda cayó más: el estado manda sobre la caída.
    // Regresión (revisión de T6): la caída de 1,8 mm de la otra rueda es desgaste alto y no puede quedar oculta; «Ver» abre esa rueda.
    if(!/Desgaste límite · cambio \u22120,4 mm · Caída alta en \S.* \(\u22121,8 mm\)/.test(t2)) fail('inicio('+rol+'): Camión 02 debe mostrar el peor cambio y el desgaste alto de la otra rueda: '+t2);
    var argsAlto = JSON.parse(um[2].querySelector('[data-action="verVehiculo"]').getAttribute('data-args'));
    if(argsAlto[1] !== 2) fail('inicio('+rol+'): «Ver» de Camión 02 debe preseleccionar la rueda con desgaste alto (2): '+JSON.stringify(argsAlto));
    // Unidad <Crítica>: el desgaste alto está en la misma rueda del peor cambio: basta la marca, sin repetir la posición.
    var t1 = um[1].textContent.replace(/\s+/g, ' ');
    if(!/\u22122,4 mm · Caída alta(?! en)/.test(t1)) fail('inicio('+rol+'): Unidad <Crítica> sin «Caída alta» en su peor cambio: '+t1);
    if(/Caída alta/.test(t0) || /Caída alta/.test(t3)) fail('inicio('+rol+'): «Caída alta» en un vehículo sin caídas de más de 1 mm');
    if(um[1].textContent.indexOf('<Crítica>') === -1 || um[1].innerHTML.indexOf('<Crítica>') !== -1) fail('inicio: nombre en últimas mediciones sin escapar');
    um[1].querySelector('[data-action="verVehiculo"]').click(); await sleep(700);
    if(!$('#view-vehiculo-detalle').classList.contains('active')) fail('inicio('+rol+'): la fila de últimas mediciones no abre el detalle');
    $('.nav-item[data-view="inicio"]').click(); await sleep(500);
  }
  var rpcs = (w.__flotaFx && w.__flotaFx.rpcs) || [];
  if(!rpcs.length || rpcs[0][1].p_limite !== 8) fail('inicio('+rol+'): no pidió ultimas_mediciones con p_limite 8');
  // El rojo solo para lo crítico: el punto de neumáticos en límite y «× N cambiar» del recuadro; ni tarjetas ni otros chips rojos en Inicio
  all('#inicio-contenido .badge.red').forEach(function(b){ if(!b.closest('.inicio-linea')) fail('inicio('+rol+'): chip rojo en Inicio fuera del recuadro: '+b.textContent.trim()); });
  // Con el fixture de flota hay neumáticos en desgaste límite: el recuadro lleva un único chip rojo, «× N cambiar»
  var rojoRec = all('#inicio-contenido .inicio-linea .badge.red');
  if(rojoRec.length !== 1 || !/×/.test(rojoRec[0].textContent) || !/cambiar/.test(rojoRec[0].textContent)) fail('inicio('+rol+'): el recuadro debe tener un único chip rojo «× N cambiar»');
  all('#inicio-contenido .inicio-card').forEach(function(c){
    var cs = w.getComputedStyle(c);
    if(/rgb\(192, 57, 43\)/.test(cs.borderLeftColor+cs.backgroundColor)) fail('inicio('+rol+'): tarjeta con borde o fondo rojo');
  });
  if(all('#inicio-contenido .inicio-fila .inicio-punto.limite').length !== 2) fail('inicio('+rol+'): debe haber un punto rojo por cada vehículo en desgaste límite (2)');
  var titulo = $('#inicio-title').textContent;
  if(titulo !== 'Inicio') fail('inicio('+rol+'): título '+titulo);
  if(/Todavía no hay datos|Todavía no hay vehículos/.test(txt)) fail('inicio('+rol+'): muestra "sin datos" teniendo datos');
  var listaClientes = /Clientes con más urgencias/.test(txt);
  if(cliMode && listaClientes) fail('inicio(cliente): ve la lista de clientes (solo admin)');
  if(!cliMode && !listaClientes) fail('inicio(admin): falta la lista de clientes');
  if(d.body.innerHTML.indexOf('<Crítica>') !== -1) fail('inicio: nombre de vehículo sin escapar');
  log.push('inicio('+rol+'): '+txt.slice(0,160));
  // Orden: Requieren atención + Próximos cambios, luego el resumen de proporciones, luego Últimas mediciones
  var hAt = $('#inicio-h-atencion'), hPx = $('#inicio-h-proximos'), hRs = $('#inicio-h-resumen'), hUl = $('#inicio-h-ultimas');
  var antes = function(a, b){ return !!(a.compareDocumentPosition(b) & w.Node.DOCUMENT_POSITION_FOLLOWING); };
  if(!hAt || !hPx || !hRs || !hUl || !antes(hAt, hPx) || !antes(hPx, hRs) || !antes(hRs, hUl)) fail('inicio('+rol+'): el orden debe ser Requieren atención, Próximos cambios, resumen y Últimas mediciones');
  // Sin las secciones el resto del recorrido solo lanzaría un TypeError («reading 'closest'») que tapa la causa real ya registrada arriba.
  if(!hPx) return;
  // Sin etiquetas «P1, P2…»: posiciones con nombre y mini vehículo
  if(/(^|[^A-Za-z0-9])P\d/.test(txt.replace(/CR0001|XY987ZZ|AB123CD|NN0003/g, ''))) fail('inicio('+rol+'): quedan etiquetas «P<n>»: '+txt.slice(0,200));
  if(!/Delantera izquierda/.test(txt)) fail('inicio('+rol+'): falta el nombre de la posición');
  var minis = all('#inicio-contenido .mini-veh');
  if(minis.length < 5) fail('inicio('+rol+'): faltan mini vehículos: '+minis.length);
  minis.forEach(function(m){ if(!m.getAttribute('aria-label') || m.querySelectorAll('.mv-rueda').length < 10) fail('inicio('+rol+'): mini vehículo sin aria-label o sin ruedas'); if(m.getBoundingClientRect().height < 40) fail('inicio('+rol+'): mini vehículo demasiado pequeño'); });
  var cardPx = hPx.closest('section');
  if(cardPx.querySelectorAll('.mini-veh').length !== cardPx.querySelectorAll('li').length || cardPx.querySelectorAll('.mini-veh .mv-dest').length !== cardPx.querySelectorAll('li').length) fail('inicio('+rol+'): cada próximo cambio debe resaltar su rueda');
  var coloreadas = all('#inicio-contenido .mini-veh .mv-rueda[fill]').length;
  if(!coloreadas) fail('inicio('+rol+'): ruedas sin color por desgaste');
  var btnPx = cardPx.querySelector('button.inicio-ver');
  if(!btnPx || !btnPx.textContent.trim()) fail('inicio('+rol+'): el nombre del vehículo no es un enlace');
  else {
    var argsPx = JSON.parse(btnPx.dataset.args);
    // Clic en la fila, fuera del nombre: hace lo mismo que el nombre.
    cardPx.querySelector('.inicio-fila-causa').click(); await sleep(900);
    if(!$('#view-vehiculo-detalle').classList.contains('active')) fail('inicio('+rol+'): la fila no abre el detalle');
    var sel = $('#vd-diagrama .vd-rueda.sel');
    if(argsPx.length !== 2 || !sel || Number(sel.dataset.pos) !== Number(argsPx[1])) fail('inicio('+rol+'): la fila no selecciona la rueda '+argsPx[1]);
    $('.nav-item[data-view="inicio"]').click(); await sleep(600);
  }
  // Sin buscador propio en Inicio: el de la barra superior es el único y se ve en esta pantalla.
  if($('.inicio-hero') || $('#busq-inicio')) fail('inicio('+rol+'): sobra el buscador grande de Inicio');
  if(!visible($('#busq-global-input'))) fail('inicio('+rol+'): el buscador de la barra no se ve en Inicio');

  // --- Buscador de Inicio (el de la barra): Enter abre el detalle con una coincidencia; lista si hay varias ---
  var bi = $('#busq-global-input');
  if(!bi || !visible(bi)) fail('inicio('+rol+'): falta el buscador de la barra');
  else {
    if(bi.placeholder !== 'Matrícula, coche o quema') fail('inicio: placeholder del buscador: '+bi.placeholder);
    var escribirB = async function(inp, v){ inp.value = v; inp.dispatchEvent(new w.Event('input',{bubbles:true})); await sleep(350); };
    var enviar = async function(inp){ inp.form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true})); await sleep(700); };
    await escribirB(bi, 'cam'); await enviar(bi);
    if(all('#busq-global-res .busq-op').length < 2) fail('inicio: varias coincidencias deben mostrar lista');
    if($('#view-vehiculo-detalle').classList.contains('active')) fail('inicio: con varias coincidencias no debe abrir el detalle');
    await escribirB(bi, 'sab 1234'); // matrícula guardada como SAB-1234, escrita con espacio
    if(all('#busq-global-res .busq-op').length !== 1) fail('inicio: la matrícula con guion/espacio no se encuentra');
    await escribirB(bi, 'ab123cd'); await enviar(bi);
    if(!$('#view-vehiculo-detalle').classList.contains('active')) fail('inicio: Enter con una coincidencia no abre el detalle');
    if($('.nav-item.active').dataset.view !== 'vehiculos') fail('detalle: el menú debe resaltar Vehículos');
    if($('#breadcrumb-parent').hidden || !/Inicio/.test($('#breadcrumb-parent').textContent)) fail('detalle: la miga debe mostrar Inicio: '+$('#breadcrumb-parent').textContent);
    $('#breadcrumb-parent').click(); await sleep(500);
    if(!$('#view-inicio').classList.contains('active')) fail('detalle: la miga no regresa a Inicio');
    $('.nav-item[data-view="inicio"]').click(); await sleep(400);
    await escribirB(bi, '205'); await enviar(bi); // por número de coche
    if(!$('#view-vehiculo-detalle').classList.contains('active')) fail('inicio: el número de coche no abre el detalle');
    $('.nav-item[data-view="inicio"]').click(); await sleep(400);
    // Por número de quema: el resultado nombra la quema y Enter abre el vehículo donde está montado el neumático
    await escribirB(bi, 'q 7788');
    var opq = all('#busq-global-res .busq-op');
    if(opq.length !== 1 || opq[0].textContent.indexOf('Quema Q-7788') === -1) fail('inicio: la quema no lista el vehículo con su quema: '+$('#busq-global-res').textContent);
    await enviar(bi);
    if(!$('#view-vehiculo-detalle').classList.contains('active') || $('#vd-cab').textContent.indexOf('Camión 01') === -1) fail('inicio: la quema no abre el vehículo donde está montado');
    $('.nav-item[data-view="inicio"]').click(); await sleep(400);
    await escribirB(bi, 'Q-9999');
    if(!/Ningún vehículo coincide/.test($('#busq-global-res').textContent)) fail('inicio: una quema inexistente debe decir que no hay coincidencias');
    await escribirB(bi, 'zzz'); 
    if(!/Ningún vehículo coincide/.test($('#busq-global-res').textContent)) fail('inicio: falta el mensaje sin coincidencias');
    bi.value = ''; bi.dispatchEvent(new w.Event('input',{bubbles:true})); await sleep(100);
  }
  // Lista "Requieren atención" -> detalle
  var primera = $('#inicio-contenido .inicio-fila[data-action="verVehiculo"]');
  if(primera){ primera.click(); await sleep(700);
    if(!$('#view-vehiculo-detalle').classList.contains('active')) fail('inicio: la fila no abre el detalle');
    $('.nav-item[data-view="inicio"]').click(); await sleep(500); }

  // --- Sin "Conectando…" permanente: el aviso de conexión solo existe ante un problema real ---
  var pill = $('#status-pill');
  if(!pill.hidden || visible(pill)) fail('conexion('+rol+'): el aviso de conexión se ve con todo funcionando');
  if(/Conectando/.test(d.body.innerText)) fail('conexion('+rol+'): se lee "Conectando…"');
  var textoPill = pill.textContent;
  if(!/Sin conexión/.test(textoPill) || !pill.querySelector('[data-action="reintentarConexion"]')) fail('conexion: el aviso de problema no tiene texto claro ni reintento');
  // Problema real: al perder la red aparece el aviso con reintento; "Reintentar" lo oculta y recarga la vista.
  w.dispatchEvent(new w.Event('offline')); await sleep(50);
  if(pill.hidden || !visible(pill)) fail('conexion: no aparece el aviso al perder la red');
  pill.querySelector('[data-action="reintentarConexion"]').click(); await sleep(300);
  if(!pill.hidden) fail('conexion: "Reintentar" no oculta el aviso');

  // --- Menú por rol ---
  var navVisible = function(v){ return visible($('.nav-item[data-view="'+v+'"]')); };
  ['inicio','vehiculos','alertas','stock','reportes'].concat(cliMode ? [] : ['dispositivos']).forEach(function(v){
    if(!navVisible(v)) fail('menu('+rol+'): falta '+v);
  });
  ['salud','dashboard','ficha','recauchutado'].forEach(function(v){ if($('.nav-item[data-view="'+v+'"]')) fail('menu('+rol+'): sigue la entrada '+v); });
  var visibles = all('.nav-item[data-view]').filter(function(n){ return visible(n); }).map(function(n){ return n.dataset.view; });
  if(cliMode){
    // Menú: Inicio, Trabajos, Vehículos, Neumáticos (Stock y Recauchutado son pestañas), Alertas, Reportes. Sucursales vive en la sección Empresa,
    // junto a Usuarios y Umbrales, y solo para el administrador de empresa (cliente sin sucursal); el de sucursal no la ve.
    var esperado = /[?&]secuser=1/.test(w.parent.location.search) ? 'inicio,trabajos,vehiculos,stock,alertas,reportes' : 'inicio,trabajos,vehiculos,stock,alertas,reportes,sucursales,empresa-usuarios,empresa-umbrales';
    if(visibles.join(',') !== esperado) fail('menu(cliente): menú inesperado: '+visibles.join(','));
    if(!/[?&]secuser=1/.test(w.parent.location.search)){
      var navs = all('.sidebar-nav > *'), iEmp = navs.findIndex(function(n){ return n.classList.contains('nav-section') && n.textContent.trim() === 'Empresa'; });
      var iSuc = navs.indexOf($('.nav-item[data-view="sucursales"]'));
      if(iEmp < 0 || iSuc < iEmp) fail('menu(cliente): Sucursales debe estar bajo la sección Empresa');
    }
    // Defensa en el router: aunque se fuerce la vista Dispositivos (botón de menú oculto o acción), el cliente sigue en Inicio
    $('.nav-item[data-view="dispositivos"]').click(); await sleep(400);
    if($('#view-dispositivos').classList.contains('active') || !$('#view-inicio').classList.contains('active')) fail('dispositivos(cliente): el router abrió la vista');
    var forzar = d.createElement('button'); forzar.setAttribute('data-action','irA'); forzar.setAttribute('data-args','["dispositivos"]'); d.body.appendChild(forzar);
    forzar.click(); await sleep(400); forzar.remove();
    if($('#view-dispositivos').classList.contains('active') || !$('#view-inicio').classList.contains('active')) fail('dispositivos(cliente): irA("dispositivos") abrió la vista');
    if($('.nav-item.active').dataset.view !== 'inicio') fail('dispositivos(cliente): el menú no resalta Inicio tras el rechazo');
    all('[data-admin-only]').forEach(function(el){ if(visible(el)) fail('menu(cliente): elemento admin visible: '+(el.id||el.className||el.textContent.trim().slice(0,30))); });
    if(/administración|mi panel|mi resumen|mediciones|balance|clientes/i.test($('.sidebar-nav').innerText)) fail('menu(cliente): se lee texto de administración');
    if(visible($('[data-action="openStockModal"]'))) fail('stock(cliente): ve el alta de compras');
  } else {
    ['flota','mediciones','clientes','balance'].forEach(function(v){ if(!navVisible(v)) fail('menu(admin): falta '+v); });
    ['empresa-usuarios','empresa-umbrales'].forEach(function(v){ if(navVisible(v)) fail('menu(admin): el equipo Neumet ve la sección Empresa: '+v); });
    if(!navVisible('dispositivos')) fail('menu(admin): el equipo Neumet no ve Dispositivos');
    if(d.querySelector('.nav-item[data-view="empresa-dispositivos"]') || d.querySelector('#view-empresa-dispositivos')) fail('menu(admin): sigue existiendo empresa-dispositivos');
    if(!/administración/i.test($('.sidebar-nav').innerText)) fail('menu(admin): falta sección Administración');
  }
  var activos = all('.nav-item.active');
  if(activos.length !== 1 || activos[0].dataset.view !== 'inicio' || activos[0].getAttribute('aria-current') !== 'page') fail('menu: Inicio debe ser el único activo con aria-current');
  all('.nav-item').forEach(function(n){ if(n.tagName !== 'BUTTON') fail('menu: el ítem '+n.dataset.view+' no es un botón (no se alcanza con teclado)'); });

  // --- Recorrido de TODO el menú: vista activa, ítem resaltado único y título coherentes (sin errores de consola: lo vigila el arnés) ---
  for(var mi = 0; mi < visibles.length; mi++){
    var vv = visibles[mi];
    $('.nav-item[data-view="'+vv+'"]').click(); await sleep(500);
    var act = all('.nav-item.active');
    if(act.length !== 1 || act[0].dataset.view !== vv) fail('menu('+rol+'): al abrir '+vv+' el resaltado es '+act.map(function(n){ return n.dataset.view; }).join(','));
    if(!$('#view-'+vv) || !$('#view-'+vv).classList.contains('active')) fail('menu('+rol+'): '+vv+' no muestra su vista');
    if(all('.view.active').length !== 1) fail('menu('+rol+'): más de una vista activa en '+vv);
    if(!$('#breadcrumb-current').textContent.trim()) fail('menu('+rol+'): '+vv+' sin título');
    var bus = vv === 'vehiculos' ? '#search-vehiculos' : '#busq-global-input';
    if(!visible($(bus))) fail('buscador ('+rol+'): no hay buscador visible en '+vv);
  }
  // --- Buscador global (barra superior, atajo "/") desde otra pantalla ---
  $('.nav-item[data-view="vehiculos"]').click(); await sleep(500);
  d.body.focus(); key('/');
  if(d.activeElement !== $('#search-vehiculos')) fail('buscador('+rol+'): "/" en Vehículos no enfoca su buscador');
  $('.nav-item[data-view="alertas"]').click(); await sleep(400);
  var bg = $('#busq-global-input');
  d.body.focus(); key('/'); 
  if(d.activeElement !== bg) fail('buscador global('+rol+'): "/" no enfoca el buscador');
  bg.value = 'ab 123-cd'; bg.dispatchEvent(new w.Event('input',{bubbles:true})); await sleep(400);
  if(all('#busq-global-res .busq-op').length !== 1) fail('buscador global('+rol+'): no encuentra AB123CD escrito como "ab 123-cd"');
  bg.form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true})); await sleep(800);
  if(!$('#view-vehiculo-detalle').classList.contains('active')) fail('buscador global('+rol+'): Enter no abre el detalle');
  if($('#breadcrumb-parent').hidden || !/Alertas/.test($('#breadcrumb-parent').textContent)) fail('buscador global: la miga debe mostrar Alertas');
  if(bg.value !== '') fail('buscador global: no se limpia tras abrir');
  var tinp = d.createElement('input'); d.body.appendChild(tinp); tinp.focus(); tinp.dispatchEvent(new w.KeyboardEvent('keydown',{key:'/',bubbles:true,cancelable:true}));
  if(d.activeElement !== tinp) fail('buscador global: "/" no debe robar el foco de otro campo');
  tinp.remove();
  $('.nav-item[data-view="inicio"]').click(); await sleep(500);

  // --- Accesibilidad estática ---
  all('th').forEach(function(th){ if(!th.getAttribute('scope')) fail('a11y: <th> sin scope: '+th.textContent.trim().slice(0,30)); });
  all('label[for]').forEach(function(l){ if(!d.getElementById(l.getAttribute('for'))) fail('a11y: label for="'+l.getAttribute('for')+'" sin control'); });
  all('input:not([type=hidden]):not([type=checkbox]),select,textarea').forEach(function(c){
    if(c.closest('#view-ficha .ficha-umbrales')) return; // generado por otra vista
    var etiquetado = (c.id && d.querySelector('label[for="'+c.id+'"]')) || c.closest('label') || c.getAttribute('aria-label') || c.getAttribute('aria-labelledby');
    if(!etiquetado) fail('a11y: control sin etiqueta: '+(c.id||c.name||c.type)+' '+c.outerHTML.slice(0,100));
  });
  if($('#sr-live').getAttribute('aria-live') !== 'polite' || $('#sr-alert').getAttribute('role') !== 'alert') fail('a11y: faltan regiones vivas para avisos');
  if(!$('.skip-link')) fail('a11y: falta el enlace "Saltar al contenido"');

  // --- Modal: role=dialog, foco dentro, Tab atrapado, Esc cierra y devuelve el foco ---
  // El administrador de empresa abre el alta por lote de cubiertas (Stock); el equipo Neumet, el ciclo de vida desde Vehículos
  // (ya no tiene formularios de alta: docs/17 PR 9).
  // El usuario de sucursal no tiene ningún diálogo de alta: su cobertura es la de los otros dos perfiles.
  var sinDialogo = /[?&]secuser=1/.test(window.location.search);
  var modalSel = cliMode ? '#modal-lote' : '#modal-ciclo';
  if(!sinDialogo){
  $('.nav-item[data-view="' + (cliMode ? 'stock' : 'vehiculos') + '"]').click(); await sleep(500);
  var abre = cliMode ? $('#btn-cubierta-nueva') : $('#tbody-vehiculos [data-va="ciclo"]');
  if(!abre) { fail('modal: sin botón para abrir el diálogo de prueba'); return; }
  abre.focus();
  abre.click(); await sleep(400);
  var dlg = $(modalSel + ' .modal');
  if(dlg.getAttribute('role') !== 'dialog' || dlg.getAttribute('aria-modal') !== 'true') fail('modal: sin role=dialog/aria-modal');
  if(!dlg.getAttribute('aria-labelledby')) fail('modal: sin aria-labelledby');
  if(!dlg.contains(d.activeElement)) fail('modal: el foco no entró al diálogo');
  var foco = all(modalSel + ' .modal button, ' + modalSel + ' .modal input, ' + modalSel + ' .modal select, ' + modalSel + ' .modal textarea').filter(function(e){ return !e.disabled && visible(e); });
  foco[foco.length - 1].focus(); key('Tab');
  if(d.activeElement !== foco[0]) fail('modal: Tab desde el último control no vuelve al primero');
  key('Tab', true);
  if(d.activeElement !== foco[foco.length - 1]) fail('modal: Shift+Tab desde el primero no va al último');
  key('Escape'); await sleep(200);
  if($(modalSel).classList.contains('show')) fail('modal: Esc no cierra');
  if(d.activeElement !== abre) fail('modal: el foco no vuelve al botón que lo abrió');
  }
  // --- Cliente CON vehículos pero sin neumáticos medidos (vistas derivadas vacías): NO es "sin datos" ---
  var fxv = w.__flotaFx;
  if(fxv){
    // Si ultimas_mediciones falla (p. ej. migración sin aplicar), solo ese bloque muestra el error
    fxv.rpcError = true;
    $('.nav-item[data-view="inicio"]').click(); await sleep(500);
    var tErr = $('#inicio-contenido').textContent;
    if(!/Requieren atención/.test(tErr) || !/Últimas mediciones/.test(tErr)) fail('inicio('+rol+'): un fallo de ultimas_mediciones rompe el resto de Inicio');
    if(!$('#inicio-contenido #inicio-h-ultimas ~ .error-state')) fail('inicio('+rol+'): sin error en el bloque de últimas mediciones');
    fxv.rpcError = false;
    fxv.vacio = true;
    $('.nav-item[data-view="inicio"]').click(); await sleep(500);
    var txt = $('#inicio-contenido').textContent;
    if(/Sin vehículos registrados/.test(txt)) fail('inicio('+rol+'): "sin datos" con vehículos registrados: '+txt.slice(0,80));
    if(!/vehículos registrados, sin mediciones/.test(txt)) fail('inicio('+rol+'): falta el estado "vehículos sin mediciones": '+txt.slice(0,80));
    if(cliMode && $('#inicio-contenido [data-action="irA"]:not([data-args=\'["calidad"]\'])')) fail('inicio(cliente): el estado sin mediciones ofrece ir a Dispositivos');
    if(!cliMode && !$('#inicio-contenido [data-action="irA"]')) fail('inicio(admin): el estado sin mediciones no ofrece acción');
    fxv.vacio = false;
  }
  log.push('inicio('+rol+'): menu+a11y ok');
  $('.nav-item[data-view="inicio"]').click(); await sleep(300);
};
