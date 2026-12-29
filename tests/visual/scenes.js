// Escenas de QA visual: dejan una vista concreta en pantalla (con el stub de tests/smoke) para que Chrome la fotografíe.
// Las invoca tests/smoke/harness.html con ?shot=<escena>. Una escena = una captura. No hace aserciones: solo prepara la pantalla.
// Los errores de consola / recursos que ocurran mientras tanto igual hacen fallar el título (SMOKE:FAIL).
window.visualScene = async function(name, w, d, sleep, fail, log){
  var $ = function(s){ return d.querySelector(s); };
  var nav = function(v){ if(v === 'recauchutado'){ nav('stock'); var t = $('#view-stock [data-neu-tab="recauchutado"]'); if(!t || !t.offsetParent) fail('escena '+name+': sin pestaña Recauchutado'); else t.click(); return; } var b = $('.nav-item[data-view="'+v+'"]'); if(!b) fail('escena '+name+': no existe nav '+v); else b.click(); };
  var click = function(s){ var b = $(s); if(!b) fail('escena '+name+': no existe '+s); else b.click(); };
  var escribir = function(v){ var i = $('#search-vehiculos'); i.value = v; i.dispatchEvent(new w.Event('input',{bubbles:true})); return i; };
  var abrirDetalle = async function(){
    nav('vehiculos'); await sleep(600);
    var i = escribir('AB123CD'); await sleep(150);
    i.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true})); await sleep(1000);
  };
  // Coche 301 sin neumáticos (montar.fixture.js: ?montar=1)
  var abrirVacio = async function(){
    nav('vehiculos'); await sleep(600);
    var i = escribir('301'); await sleep(150);
    i.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true})); await sleep(1000);
  };
  var abrirMontar = async function(){ await abrirVacio(); click('#vd-resumen [data-action="neumatico-montar"]'); await sleep(900); };
  var rueda3 = function(){ var r = $('#vd-diagrama .vd-rueda[data-pos="3"]'); if(r) r.dispatchEvent(new w.MouseEvent('click',{bubbles:true})); else fail('escena '+name+': sin rueda 3'); };

  var escenas = {
    'login': async function(){ /* la sesión se anula con ?nosession=1 */ },
    'sin-acceso': async function(){ if(!$('#sin-acceso-screen') || $('#sin-acceso-screen').classList.contains('hidden')) fail('escena '+name+': no se ve Sin acceso'); },
    'inicio': async function(){ nav('inicio'); await sleep(800); },
    'ultimas-mediciones': async function(){ nav('inicio'); await sleep(800); var h = $('#inicio-h-ultimas'); if(h) h.scrollIntoView(); else fail('escena '+name+': sin el bloque Últimas mediciones'); await sleep(300); },
    'ciclo-vida': async function(){ nav('vehiculos'); await sleep(600); click('#tbody-vehiculos [data-va="ciclo"]'); await sleep(900); var k = $('#ciclo-km'); if(k) k.scrollIntoView(); await sleep(300); },
    'ciclo-costo': async function(){ nav('vehiculos'); await sleep(600); click('#tbody-vehiculos [data-va="ciclo"]'); await sleep(900); var k = $('#ciclo-costo'); if(k) k.scrollIntoView(); await sleep(300); },
    'vehiculos': async function(){ nav('vehiculos'); await sleep(700); },
    'vehiculos-agregar': async function(){ nav('vehiculos'); await sleep(700); var b = $('#btn-veh-agregar'); if(!b || !b.offsetParent) fail('escena '+name+': sin botón Agregar vehículo'); else b.click(); await sleep(300); },
    'vehiculos-busqueda': async function(){ nav('vehiculos'); await sleep(600); escribir('7'); await sleep(300); },
    'detalle': async function(){ await abrirDetalle(); },
    'detalle-rueda': async function(){ await abrirDetalle(); rueda3(); await sleep(900); },
    // RN-08: rueda bajo el límite de retiro (2,5 mm en P4): sin «Rotar», con «Retirar ya» y el retiro.
    'detalle-rueda-retiro': async function(){ await abrirDetalle(); var r = $('#vd-diagrama .vd-rueda[data-pos="4"]'); if(r) r.dispatchEvent(new w.MouseEvent('click',{bubbles:true})); else fail('escena '+name+': sin rueda 4'); await sleep(900); },
    'detalle-filtro': async function(){ await abrirDetalle(); var c = $('#vd-resumen .vd-chip[data-filtro="mayor"]'); if(c) c.click(); else fail('escena '+name+': sin chip de filtro'); await sleep(300); },
    'detalle-calidad': async function(){ await abrirDetalle(); var sm = $('#vd-calidad summary'); if(sm) sm.click(); else fail('escena '+name+': sin indicador de calidad'); await sleep(300); var c = $('#vd-calidad'); if(c) c.scrollIntoView(); await sleep(200); },
    'detalle-rueda-calidad': async function(){ await abrirDetalle(); rueda3(); await sleep(800); var h = Array.prototype.filter.call(d.querySelectorAll('#vd-panel h4'), function(x){ return /Calidad/.test(x.textContent); })[0]; if(h) h.scrollIntoView(); else fail('escena '+name+': sin sección de calidad'); await sleep(300); },
    'trabajos': async function(){ nav('trabajos'); await sleep(700); },
    'inspecciones': async function(){ nav('trabajos'); await sleep(500); click('#trab-a-inspecciones'); await sleep(600); click('#insp-lista summary'); await sleep(200); },
    'inspeccionados': async function(){ nav('trabajos'); await sleep(500); click('#trab-a-mes'); await sleep(600); },
    'calidad-lista': async function(){ nav('inicio'); await sleep(800); click('#inicio-contenido [data-action="irA"][data-args=\'["calidad"]\']'); await sleep(800); },
    'calidad-corregir': async function(){ nav('inicio'); await sleep(800); click('#inicio-contenido [data-action="irA"][data-args=\'["calidad"]\']'); await sleep(800); click('#cal-contenido [data-action="calidad-corregir"]'); await sleep(500); },
    'calidad-invalidar': async function(){ nav('inicio'); await sleep(800); click('#inicio-contenido [data-action="irA"][data-args=\'["calidad"]\']'); await sleep(800); click('#cal-contenido [data-action="calidad-invalidar"]'); await sleep(600); },
    'detalle-vacio': async function(){ await abrirVacio(); },
    'detalle-vacio-rueda': async function(){ await abrirVacio(); var r = $('#vd-diagrama .vd-rueda[data-pos="4"]'); if(r) r.dispatchEvent(new w.MouseEvent('click',{bubbles:true})); else fail('escena '+name+': sin rueda 4'); await sleep(700); },
    'montar-neumatico': async function(){ await abrirMontar(); },
    'montar-nueva': async function(){ await abrirMontar(); click('#mont-tab-nuevo'); await sleep(300); },
    'montar-siguiente': async function(){ await abrirMontar(); click('input[name="mont-cubierta"]'); await sleep(200); click('#mont-confirmar'); await sleep(900); click('#mont-tab-nuevo'); await sleep(300); },
    'retirar-neumatico': async function(){ await abrirMontar(); click('input[name="mont-cubierta"]'); await sleep(200); click('#mont-confirmar'); await sleep(900); click('#mont-cerrar'); await sleep(600); var r = $('#vd-diagrama .vd-rueda[data-pos="1"]'); if(r) r.dispatchEvent(new w.MouseEvent('click',{bubbles:true})); await sleep(500); click('#vd-panel [data-action="neumatico-retirar"]'); await sleep(900); },
    'detalle-rueda-km': async function(){ await abrirDetalle(); var r = $('#vd-diagrama .vd-rueda[data-pos="6"]'); if(r) r.dispatchEvent(new w.MouseEvent('click',{bubbles:true})); else fail('escena '+name+': sin rueda 6'); await sleep(900); },
    'detalle-rueda-costo': async function(){ await abrirDetalle(); var r = $('#vd-diagrama .vd-rueda[data-pos="3"]'); if(r) r.dispatchEvent(new w.MouseEvent('click',{bubbles:true})); else fail('escena '+name+': sin rueda 6'); await sleep(900); },
    'detalle-rueda-largo': async function(){ await abrirDetalle(); rueda3(); await sleep(900); var h = Array.prototype.filter.call(d.querySelectorAll('#vd-panel h4'), function(x){ return /Historial reciente/.test(x.textContent); })[0]; if(h) h.scrollIntoView(); else fail('escena '+name+': sin sección Historial reciente'); await sleep(300); },
    'cambio-neumatico': async function(){ await abrirDetalle(); rueda3(); await sleep(600); click('#vd-panel [data-action="neumatico-cambiar"]'); await sleep(900); },
    'cambio-cubierta': async function(){ await abrirDetalle(); rueda3(); await sleep(600); click('#vd-panel [data-action="neumatico-cambiar"]'); await sleep(900); $('#cambio-confirmar').scrollIntoView(); },
    'cambio-almacenar': async function(){ await abrirDetalle(); rueda3(); await sleep(600); click('#vd-panel [data-action="neumatico-cambiar"]'); await sleep(900); click('input[name="cambio-destino"][value="almacenado"]'); await sleep(300); $('#cambio-retorno-wrap').scrollIntoView(); },
    'stock-alta': async function(){ nav('stock'); await sleep(800); click('#btn-cubierta-nueva'); await sleep(500); },
    // Alta por lote con tres filas: la última sin quema para mostrar el error en su fila (aria-invalid y borde rojo).
    'stock-lote': async function(){
      nav('stock'); await sleep(800); click('#btn-cubierta-nueva'); await sleep(500);
      $('#lt-marca').value = 'Pirelli'; $('#lt-medida').value = '205/55 R16'; $('#lt-mm').value = '16';
      click('#modal-lote [data-action="loteAgregarFila"]'); click('#modal-lote [data-action="loteAgregarFila"]'); await sleep(100);
      var quemas = $('#lote-filas').querySelectorAll('.lote-quema'), dots = $('#lote-filas').querySelectorAll('.lote-dot');
      quemas[0].value = 'S-100'; dots[0].value = '0826'; quemas[1].value = 'S-101'; dots[1].value = '0826';
      dots[2].value = '0827'; $('#lote-form').requestSubmit(); await sleep(400);
    },
    'confirmar-intercambio': async function(){ await abrirDetalle(); rueda3(); await sleep(700); var sel = $('#vd-rotar-destino'); var br = $('#vd-panel [data-action="neumatico-rotar-pos"]'); if(!sel || !br){ fail('escena '+name+': sin selector de rotar'); return; } sel.value = '1'; sel.dispatchEvent(new w.Event('change',{bubbles:true})); br.click(); await sleep(500); var m = $('#rotar-motivo'); if(!m){ fail('escena '+name+': sin diálogo de rotar'); return; } m.value = 'swap_20000'; m.dispatchEvent(new w.Event('change',{bubbles:true})); click('#rotar-confirmar'); await sleep(600); },
    'rotar-dialogo': async function(){ await abrirDetalle(); var r1 = $('#vd-diagrama .vd-rueda[data-pos="1"]'); if(r1) r1.dispatchEvent(new w.MouseEvent('click',{bubbles:true})); else fail('escena '+name+': sin rueda 1'); await sleep(700); var sel = $('#vd-rotar-destino'); var br = $('#vd-panel [data-action="neumatico-rotar-pos"]'); if(!sel || !br){ fail('escena '+name+': sin selector de rotar'); return; } sel.value = '2'; sel.dispatchEvent(new w.Event('change',{bubbles:true})); br.click(); await sleep(700); },
    'rotar-disco': async function(){ await abrirDetalle(); var r1 = $('#vd-diagrama .vd-rueda[data-pos="1"]'); if(r1) r1.dispatchEvent(new w.MouseEvent('click',{bubbles:true})); else fail('escena '+name+': sin rueda 1'); await sleep(700); var sel = $('#vd-rotar-destino'); var br = $('#vd-panel [data-action="neumatico-rotar-pos"]'); if(!sel || !br){ fail('escena '+name+': sin selector de rotar'); return; } sel.value = 'disco'; sel.dispatchEvent(new w.Event('change',{bubbles:true})); br.click(); await sleep(700); },
    'alinear': async function(){ await abrirDetalle(); var b = $('#vd-alinear-btn'); if(!b){ fail('escena '+name+': sin botón Registrar alineación'); return; } b.click(); await sleep(700); },
    // Diálogo de distribución con la tarjeta 6x2 marcada (las tarjetas son radios: el clic la marca)
    'cambiar-distribucion': async function(){ await abrirDetalle(); click('#vd-cab [data-action="vehiculo-cambiar-distribucion"]'); await sleep(600); click('#veh-dist-distribucion input[value="6x2"]'); await sleep(300); },
    'confirmar-eliminar': async function(){ nav('clientes'); await sleep(800); click('#tbody-clientes button[data-a="del"]'); await sleep(500); },
    'stock-mover': async function(){ nav('stock'); await sleep(800); click('[data-cubierta="31"] [data-action="cubiertaMover"]'); await sleep(500); },
    'stock-busqueda': async function(){ nav('inicio'); await sleep(600); var i = $('#busq-global-input'); i.value = 's-0'; i.dispatchEvent(new w.Event('input',{bubbles:true})); await sleep(700); },
    'alertas': async function(){ nav('alertas'); await sleep(800); },
    'flota': async function(){ nav('flota'); await sleep(800); },
    'dispositivos': async function(){ nav('dispositivos'); await sleep(800); },
    'empresa-usuarios': async function(){ nav('empresa-usuarios'); await sleep(800); },
    'empresa-sucursales': async function(){
      nav('sucursales'); await sleep(900);
      // Sin desborde horizontal: el contenedor de cada tabla no se desplaza y ningún control sale del ancho visible (a 390 px la tabla medía 560 px).
      var v = $('#view-sucursales'); if(!v){ fail('escena '+name+': sin vista Sucursales'); return; }
      var ancho = d.documentElement.clientWidth;
      Array.prototype.forEach.call(v.querySelectorAll('.table-wrap'), function(t){ if(t.scrollWidth > t.clientWidth + 1) fail('escena '+name+': la tabla se desplaza en horizontal ('+t.scrollWidth+' > '+t.clientWidth+')'); });
      Array.prototype.forEach.call(v.querySelectorAll('table, input, select, button'), function(e){ if(e.offsetParent && e.getBoundingClientRect().right > ancho + 1) fail('escena '+name+': '+e.tagName+' sale del ancho visible ('+Math.round(e.getBoundingClientRect().right)+' > '+ancho+')'); });
    },
    'empresa-umbrales': async function(){ nav('empresa-umbrales'); await sleep(800); },
    'empresa-moneda': async function(){ nav('empresa-umbrales'); await sleep(800); var f = d.getElementById('emp-moneda-form'); if(f) f.scrollIntoView(); await sleep(200); },
    'reportes': async function(){ nav('reportes'); await sleep(800); },
    'reportes-cpk': async function(){ nav('reportes'); await sleep(900); var c = $('#rep-cpk-card'); if(!c || c.hidden) fail('escena '+name+': sin Costo por km'); else c.scrollIntoView(); await sleep(300); },
    'reportes-montados': async function(){ nav('reportes'); await sleep(800); var c = $('#rep-cliente'); if(c.getClientRects().length){ c.value = '1'; c.dispatchEvent(new w.Event('change',{bubbles:true})); await sleep(600); } /* el equipo Neumet elige cliente antes */ click('[data-action="segVer"]'); await sleep(700); var l = $('#seg-lista'); if(!l || !l.querySelector('tbody tr')) fail('escena '+name+': informe sin filas'); else $('.rep-seg').scrollIntoView(); await sleep(300); },
    'odometros': async function(){ nav('vehiculos'); await sleep(900); click('#btn-odometros'); await sleep(700); if(!$('#odo-lista input')) fail('escena '+name+': sin vehículos'); },
    'stock-detalle': async function(){ nav('stock'); await sleep(900); click('#stk-lista .stk-ver'); await sleep(700); if(!$('#modal-neumatico').classList.contains('show')) fail('escena '+name+': sin detalle'); },
    'mediciones': async function(){ nav('mediciones'); await sleep(800); },
    'mediciones-rueda': async function(){
      nav('mediciones'); await sleep(800);
      var elegir = function(id){ var s = $(id); s.value = s.options[1].value; s.dispatchEvent(new w.Event('change',{bubbles:true})); };
      if($('#med-cliente-select').getClientRects().length){ elegir('#med-cliente-select'); await sleep(700); }
      elegir('#med-vehiculo-select'); await sleep(900);
      var g = $('#med-truck-svg g[cursor="pointer"]'); if(!g){ fail('escena '+name+': sin ruedas'); return; }
      g.dispatchEvent(new w.MouseEvent('click',{bubbles:true})); await sleep(700); $('#med-detail-card').scrollIntoView(); await sleep(200);
    },
    'mediciones-dispositivo': async function(){ nav('mediciones'); await sleep(800); click('[data-mode="dispositivo"]'); await sleep(700); click('#med-device-list .device-item'); await sleep(700); click('#med-sessions-list .session-item'); await sleep(700); },
    'stock-editar': async function(){ nav('stock'); await sleep(800); click('[data-cubierta="31"] [data-action="cubiertaEditar"]'); await sleep(500); },
    'stock-sin-resultados': async function(){ nav('stock'); await sleep(800); var i = $('#search-stock'); i.value = 'zzz'; i.dispatchEvent(new w.Event('input',{bubbles:true})); await sleep(300); },
    'clientes': async function(){ nav('clientes'); await sleep(800); },
    'cliente-nuevo': async function(){ nav('clientes'); await sleep(800); click('[data-action="openClienteModal"]'); await sleep(400); },
    'balance': async function(){ nav('balance'); await sleep(1200); },
    'balance-grafico': async function(){ nav('balance'); await sleep(1200); $('#balance-chart-card').scrollIntoView(); await sleep(300); },
    'gasto-nuevo': async function(){ nav('balance'); await sleep(900); click('[data-action="openGastoModal"]'); await sleep(400); },
    'dispositivo-nuevo': async function(){ nav('dispositivos'); await sleep(800); click('[data-action="openDispositivoModal"]'); await sleep(500); },
    'ficha-accesos': async function(){ nav('clientes'); await sleep(800); click('#tbody-clientes [data-action="abrirFichaCliente"]'); await sleep(900); $('#ficha-seccionales').scrollIntoView(); await sleep(300); },
    'asistente': async function(){
      w.__asisFx.cola.push({ status: 200, body: { ok: true, titulo: 'Reporte mensual', bloques: [
        { tipo: 'titulo', texto: 'Resumen de junio' },
        { tipo: 'cifra', etiqueta: 'Alertas activas', valor: '4', fuente: { tool: 'alertas_activas', desde: null, hasta: null, filas: 4, recortado: false } },
        { tipo: 'grafico', clase: 'barras', titulo: 'Alertas por tipo', etiquetas: ['Cambiar', 'Revisar'], series: [{ nombre: 'Alertas', valores: [3, 1] }] },
        { tipo: 'semaforo', titulo: 'Estado', elementos: [{ etiqueta: 'Coche 106', estado: 'critico', valor: '2 mm' }, { etiqueta: 'Coche 107', estado: 'bien' }] },
        { tipo: 'acciones', titulo: 'Qué hacer', elementos: [{ texto: 'Cambiar el neumático delantero izquierdo', vehiculoId: 10 }] }
      ], fuentes: [], modelo: 'x', cuota: { usadas: 1, limite: 60 } } });
      nav('reportes'); await sleep(900); click('#asis-listos [data-reporte]'); await sleep(900);
      $('#asis-historial').scrollIntoView(); await sleep(300);
    },
    'asistente-memoria': async function(){ nav('reportes'); await sleep(900); click('#asis-memoria'); await sleep(600); },
    'ficha': async function(){ nav('clientes'); await sleep(800); click('#tbody-clientes [data-action="abrirFichaCliente"]'); await sleep(900); },
    'stock': async function(){ nav('stock'); await sleep(800); },
    'recauchutado': async function(){ nav('recauchutado'); await sleep(800); },
    'recauchutado-aceptar': async function(){ nav('recauchutado'); await sleep(800); click('[data-proceso="3"] [data-args*="aceptar"]'); await sleep(500); },
    'reca-enviar': async function(){ nav('recauchutado'); await sleep(800); click('#btn-reca-enviar'); await sleep(500); },
    'busqueda': async function(){ var i = $('#busq-global-input'); i.value = 'cam'; i.dispatchEvent(new w.Event('input',{bubbles:true})); await sleep(700); },
    'selector-seccional': async function(){ nav('flota'); await sleep(800); }
  };
  if(!escenas[name]){ fail('escena desconocida: '+name); return; }
  await escenas[name]();
  await sleep(300);
  var nv = $('.nav-item.active'), vw = $('.view.active');
  log.push('escena='+name+' nav='+(nv ? nv.dataset.view : '-')+' vista='+(vw ? vw.id : '-'));
  // Ninguna escena desborda a lo ancho (barra superior en 390 px incluida: selector de sucursal y buscador dentro del viewport).
  var de = d.documentElement;
  if(de.scrollWidth > w.innerWidth + 1) { var of = Array.prototype.filter.call(d.querySelectorAll('.view.active *'), function(x){ return x.getBoundingClientRect().right > w.innerWidth + 1 && !x.closest('.vd-datos-scroll'); }).slice(0, 3).map(function(x){ var a=[],p=x; while(p && p!==d.body && a.length<6){ a.push(p.tagName+'.'+String(p.className && p.className.baseVal!==undefined ? p.className.baseVal : p.className).slice(0,18)+'='+Math.round(p.getBoundingClientRect().width)); p=p.parentElement; } var rc=x.getBoundingClientRect(); return a.join('<')+' @'+Math.round(rc.left)+','+Math.round(rc.right)+' :: '+x.tagName + (x.id ? '#'+x.id : '') + '.' + String(x.className && x.className.baseVal !== undefined ? x.className.baseVal : x.className).slice(0, 40); }).join(' '); fail('escena '+name+': desborde horizontal ('+de.scrollWidth+' > '+w.innerWidth+') '+of); }
  var tb = $('.topbar');
  if(tb) Array.prototype.forEach.call(tb.querySelectorAll('.sec-selector, .busq-barra, .breadcrumb'), function(e){ if(e.getClientRects().length && e.getBoundingClientRect().right > w.innerWidth + 1) fail('escena '+name+': la barra superior se sale por la derecha ('+(e.className||e.id)+')'); });
  var colgadas = {'view-vehiculo-detalle':'vehiculos','view-ficha':'clientes','view-calidad':'inicio','view-recauchutado':'stock','view-inspecciones':'trabajos','view-inspeccionados':'trabajos'};
  if(nv && vw && (colgadas[vw.id] ? colgadas[vw.id] !== nv.dataset.view : vw.id !== 'view-'+nv.dataset.view)) fail('escena '+name+': el menu resalta "'+nv.dataset.view+'" pero la vista activa es '+vw.id);
};
