// Recorrido de humo del stock de cubiertas individuales (vista Stock y buscador global). Lo invoca harness.html:
// await window.stockFlow(w, d, sleep, fail, log, cliMode, secUser). Datos: stub.js (cubiertas S-001, S-002, S-010, S-011 del cliente 1 y
// Z-900 del cliente 2) y sucursales de seccionales.fixture.js; las RPC stock_cubierta_* las registra stock.fixture.js.
window.stockFlow = async function(w, d, sleep, fail, log, cliMode, secUser){
  var fx = w.__stockFx, $ = function(s){ return d.querySelector(s); }, all = function(s){ return Array.prototype.slice.call(d.querySelectorAll(s)); };
  var visible = function(el){ return !!el && el.getClientRects().length > 0; };
  var filas = function(){ return all('#stk-lista .stk-fila'); };
  var quemas = function(){ return filas().map(function(f){ return f.querySelector('.stk-quema').firstChild.textContent.trim(); }); };
  var rpcs = function(n){ return fx.rpcs.filter(function(r){ return r.name === n; }); };
  var set = function(id, v){ var el = $(id); el.value = v; el.dispatchEvent(new w.Event(el.tagName === 'SELECT' ? 'change' : 'input', {bubbles: true})); };
  var rol = secUser ? 'sucursal' : (cliMode ? 'global' : 'admin');
  var nav = function(v){ $('.nav-item[data-view="' + v + '"]').click(); };

  nav('stock'); await sleep(600);
  var esperadas = cliMode ? ['S-001', 'S-002', 'S-010', 'S-011'] : ['S-001', 'S-002', 'S-010', 'S-011', 'Z-900'];
  if(quemas().join() !== esperadas.join()) fail('stock(' + rol + '): cubiertas listadas: ' + quemas().join());
  if(!/Nuevo/.test($('#stk-lista').textContent) || !/Usado/.test($('#stk-lista').textContent) || !/Reparado/.test($('#stk-lista').textContent) || !/Recauchutado/.test($('#stk-lista').textContent)) fail('stock(' + rol + '): faltan las condiciones en la lista');
  if($('#stk-lista').innerHTML.indexOf('<Multi>') !== -1) fail('stock: HTML sin escapar en el modelo');
  if(!/X <Multi> Z/.test($('#stk-lista').textContent)) fail('stock: no muestra el modelo con signos');
  if(!/Sin sucursal/.test($('#stk-lista').textContent) || !/Montevideo/.test($('#stk-lista').textContent)) fail('stock: ubicaciones');
  if(!/^\d+ neumáticos Nuevo \d+ /.test($('#stk-resumen').textContent)) fail('stock: resumen: ' + $('#stk-resumen').textContent);
  // Rendimiento: km totales por cubierta («aprox.» y nota si no son confiables; «Sin dato» sin lectura) y CPK solo con permiso de costos.
  var rendDe = function(q){ var f = filas().filter(function(x){ return x.querySelector('.stk-quema').firstChild.textContent.trim() === q; })[0]; return f ? f.querySelector('.stk-rend') : null; };
  var rd1 = rendDe('S-001'), rd2 = rendDe('S-002'), rd3 = rendDe('S-010');
  if(!rd1 || !/^19\.000 km/.test(rd1.textContent)) fail('stock(' + rol + '): rendimiento de S-001: ' + (rd1 && rd1.textContent));
  if(!rd2 || !/^43\.200 km aprox\./.test(rd2.textContent) || rd2.title.indexOf('Estimado') !== 0) fail('stock(' + rol + '): rendimiento de S-002 sin aprox. o sin nota: ' + (rd2 && rd2.textContent));
  if(!rd3 || !/Sin dato/.test(rd3.textContent)) fail('stock(' + rol + '): rendimiento de S-010 sin «Sin dato»: ' + (rd3 && rd3.textContent));
  if(!secUser && (!rd1 || !/UYU 0,100 por km/.test(rd1.textContent))) fail('stock(' + rol + '): CPK de S-001 no se ve con permiso: ' + (rd1 && rd1.textContent));
  if(secUser && filas().some(function(f){ return /por km/.test(f.querySelector('.stk-rend').textContent); })) fail('stock(sucursal): ve CPK sin permiso de costos');
  // Precio por mm (455 / (16 − 2 del umbral del cliente) = 32,50): el administrador de empresa lo ve; el perfil de sucursal, no.
  // El equipo Neumet no se comprueba aquí: su lista de clientes la sirve clientes.fixture.js, sin umbral.
  if(rol !== 'admin' && /\$ 32,50 por mm/.test($('#stk-lista').textContent) === !!secUser) fail('stock(' + rol + '): precio por mm de S-001: ' + $('#stk-lista').textContent.slice(0, 200));
  // Exportar CSV: el perfil de sucursal no lo ve; los demás lo ven y, sin cliente elegido (admin), avisa.
  if(secUser !== (w.getComputedStyle($('#btn-stock-csv')).display === 'none')) fail('stock(' + rol + '): visibilidad de Exportar CSV');
  if(!secUser && !cliMode){
    $('#btn-stock-csv').click(); await sleep(300);
    if($('#toast-msg').textContent !== 'Elegir un cliente para exportar sus neumáticos') fail('stock(admin): aviso sin cliente: ' + $('#toast-msg').textContent);
  }
  if(cliMode && !secUser){
    $('#btn-stock-csv').click(); await sleep(400);
    if(!/^CSV exportado \(\d+ filas\)$/.test($('#toast-msg').textContent)) fail('stock(global): toast del CSV: ' + $('#toast-msg').textContent);
  }
  // «Lotes anteriores»: el rol cliente ve un solo cliente (sin columna Cliente) y los encabezados no se fuerzan a mayúsculas.
  if(visible($('#stock-lotes'))){
    var thCli = visible($('#th-stock-cliente'));
    if(thCli === cliMode) fail('stock(' + rol + '): columna Cliente de lotes visible=' + thCli);
    if(w.getComputedStyle($('#stock-lotes th')).textTransform !== 'none') fail('stock: encabezados de lotes con mayúsculas forzadas');
    if(all('#tbody-stock tr[data-srow]').some(function(tr){ return tr.children.length !== (cliMode ? 6 : 7); })) fail('stock(' + rol + '): columnas de lotes no coinciden con el encabezado');
  }
  // Sin segunda persona, exclamaciones ni «Todavía» en la vista
  if(/[¡!]|\bTodavía\b|\bacá\b/.test($('#view-stock').textContent)) fail('stock: texto fuera de la guía');

  // Perfil de sucursal: no ve el alta ni las acciones
  if(secUser){
    if(visible($('#btn-cubierta-nueva'))) fail('stock(sucursal): ve «Agregar neumático»');
    if(all('#stk-lista [data-action^="cubierta"]').length) fail('stock(sucursal): ve acciones sobre cubiertas');
    // H5: sin pestañas el título «Stock» se ve y no queda una cabecera vacía de 60 px sobre la lista.
    var titS = $('#view-stock .page-title');
    if(!titS || !visible(titS) || titS.textContent.trim() !== 'Stock') fail('stock(sucursal): falta el título visible «Stock»');
    var cabS = $('#view-stock .page-header');
    if(cabS && cabS.getBoundingClientRect().height < 20) fail('stock(sucursal): cabecera de Stock colapsada');
    log.push('stock-flow(sucursal): ok');
    return;
  }
  // El equipo Neumet mira el stock pero no escribe (docs/17 PR 9): solo el administrador de la empresa ve el alta
  if(rol === 'admin' && visible($('#btn-cubierta-nueva'))) fail('stock(admin): el equipo Neumet ve «Agregar neumático»');
  if(rol !== 'admin' && !visible($('#btn-cubierta-nueva'))) fail('stock(' + rol + '): falta «Agregar neumático»');
  if(rol === 'global' && visible($('#filter-cliente-stock'))) fail('stock(global): ve el filtro de cliente');
  if(rol === 'admin' && !visible($('#filter-cliente-stock'))) fail('stock(admin): falta el filtro de cliente');

  // Filtros: sucursal, condición, búsqueda por quema
  set('#filter-sucursal-stock', 'ninguna'); await sleep(100);
  var sin = cliMode ? ['S-002'] : ['S-002', 'Z-900'];
  if(quemas().join() !== sin.join()) fail('stock: filtro «Sin sucursal»: ' + quemas().join());
  set('#filter-sucursal-stock', ''); set('#filter-condicion-stock', 'reparado'); await sleep(100);
  if(quemas().join() !== 'S-010') fail('stock: filtro de condición: ' + quemas().join());
  set('#filter-condicion-stock', ''); set('#search-stock', 's001'); await sleep(100);
  if(quemas().join() !== 'S-001') fail('stock: búsqueda por quema sin guion: ' + quemas().join());
  set('#search-stock', 'nada que coincida'); await sleep(100);
  if(filas().length || !/Ningún neumático coincide/.test($('#stk-lista').textContent) || !/Cambiar la búsqueda o el filtro/.test($('#stk-lista').textContent)) fail('stock: estado vacío del filtro');
  set('#search-stock', ''); await sleep(100);
  if(!cliMode){
    set('#filter-cliente-stock', '2'); await sleep(100);
    if(quemas().join() !== 'Z-900') fail('stock(admin): filtro de cliente: ' + quemas().join());
    set('#filter-cliente-stock', ''); await sleep(100);
  }

  if(rol === 'admin'){
    if(all('#stk-lista [data-action^="cubierta"]').length) fail('stock(admin): ve acciones de escritura sobre cubiertas');
    var n0 = fx.rpcs.length;
    ['cubiertaNueva', 'cubiertaEditar', 'cubiertaMover', 'cubiertaEliminar', 'cubiertaGuardar'].forEach(function(a){ if(w.document.querySelector('#view-stock [data-action="' + a + '"]') && visible(w.document.querySelector('#view-stock [data-action="' + a + '"]'))) fail('stock(admin): ve ' + a); });
    if(fx.rpcs.length !== n0 || fx.rpcs.some(function(r){ return /^stock_cubiertas?_/.test(r.name); })) fail('stock(admin): el equipo Neumet llamó a una RPC de escritura de cubiertas');
    log.push('stock-flow(admin): solo lectura');
    return;
  }

  // Ancho (H1 de la auditoría): de 360 a 1400 px el documento no se desplaza en horizontal y las acciones de cada fila quedan dentro de la tarjeta.
  var marco = w.frameElement, anchoOriginal = marco.style.width;
  var medidas = [];
  for(var wi = 0, anchos = [360, 390, 940, 1100, 1280, 1400]; wi < anchos.length; wi++){
    marco.style.width = anchos[wi] + 'px'; await sleep(250);
    var de = d.documentElement, tarjeta = $('#stk-lista .stk-lista').getBoundingClientRect(), maxFila = 0;
    if(de.scrollWidth > de.clientWidth) fail('stock(' + anchos[wi] + 'px): el documento se desplaza en horizontal (' + de.scrollWidth + ' > ' + de.clientWidth + ')');
    all('#stk-lista .stk-fila').forEach(function(f){
      maxFila = Math.max(maxFila, f.getBoundingClientRect().height);
      Array.prototype.forEach.call(f.querySelectorAll('.stk-acc > button, .stk-acc > .menu-mas'), function(b){
        var r = b.getBoundingClientRect();
        if(r.left < tarjeta.left - 1 || r.right > tarjeta.right + 1) fail('stock(' + anchos[wi] + 'px): una acción se sale de la tarjeta (' + Math.round(r.left) + '-' + Math.round(r.right) + ' vs ' + Math.round(tarjeta.left) + '-' + Math.round(tarjeta.right) + ')');
      });
    });
    medidas.push(anchos[wi] + ':' + Math.round(maxFila));
    // Las acciones de cada fila van en una sola línea: sus botones comparten la misma altura de arriba. No se mide la altura de
    // la fila porque ahora muestra también la medida, el DOT y el precio por mm (F8 ola 5).
    // A 1280 px (ancho de uso real) las acciones comparten línea con los datos: la lista no gasta un renglón por fila.
    if(anchos[wi] === 1280) all('#stk-lista .stk-fila').forEach(function(f){
      var ac = f.querySelector('.stk-acc').getBoundingClientRect(), qu = f.querySelector('.stk-quema').getBoundingClientRect();
      if(ac.top > qu.bottom) fail('stock(1280px): las acciones bajan a otro renglón');
    });
    if(anchos[wi] >= 940) all('#stk-lista .stk-fila').forEach(function(f){
      var bs = Array.prototype.slice.call(f.querySelectorAll('.stk-acc > button, .stk-acc > .menu-mas'));
      if(bs.some(function(b){ return Math.abs(b.getBoundingClientRect().top - bs[0].getBoundingClientRect().top) > 2; })) fail('stock(' + anchos[wi] + 'px): las acciones se apilan');
    });
  }
  marco.style.width = anchoOriginal; await sleep(250);
  log.push('stock-anchos(altura máxima de fila): ' + medidas.join(' '));

  // Agregar neumáticos por lote (modal-lote, solo el administrador de la empresa): validación local, quema repetida que devuelve
  // la base, doble envío y éxito con los argumentos de stock_cubiertas_agregar_lote (sin cliente: lo toma de la empresa).
  $('#btn-cubierta-nueva').click(); await sleep(300);
  if(!$('#modal-lote').classList.contains('show')) { fail('stock: el modal de alta por lote no se abrió'); return; }
  if(visible($('#lt-cliente-wrap'))) fail('stock: el administrador de empresa no elige cliente al dar de alta');
  if(!visible($('#lt-precio-wrap'))) fail('stock: el alta por lote no muestra el precio con permiso de costos');
  var opcionesSuc = all('#lt-sucursal option').map(function(o){ return o.textContent; });
  if(opcionesSuc[0] !== 'Sin sucursal' || opcionesSuc.indexOf('Montevideo') === -1 || opcionesSuc.indexOf('Ajena') !== -1) fail('stock: sucursales del alta por lote: ' + opcionesSuc.join('|'));
  var antes = rpcs('stock_cubiertas_agregar_lote').length;
  var quemaEn = function(i){ return all('#lote-filas .lote-quema')[i]; }, dotEn = function(i){ return all('#lote-filas .lote-dot')[i]; };
  // Datos comunes del lote (la validación mira primero los comunes, luego las filas).
  $('#lt-marca').value = 'Pirelli'; $('#lt-medida').value = '205/55 R16'; $('#lt-mm').value = '16'; $('#lt-fecha').value = '2026-05-01';
  $('#lt-precio').value = '390.5'; $('#lt-proveedor').value = 'Neumáticos Sur'; $('#lt-factura').value = 'F-77'; $('#lt-soporte').value = 'Remito 12';
  $('#lt-sucursal').value = '1';
  // «Enter» con la quema vacía (la fila tiene DOT): el error va a la fila y no se llama a la RPC (docs/14 §5, regla 3).
  dotEn(0).value = '0826';
  $('#lote-form').requestSubmit(); await sleep(200);
  if(rpcs('stock_cubiertas_agregar_lote').length !== antes || !/número de quema/.test($('#lote-error').textContent)) fail('stock: lote con la quema vacía: ' + $('#lote-error').textContent);
  quemaEn(0).value = ' S-100 '; dotEn(0).value = '0826';
  $('#lt-marca').value = ''; $('#lote-form').requestSubmit(); await sleep(200);
  if(rpcs('stock_cubiertas_agregar_lote').length !== antes || !/Falta la marca/.test($('#lote-error').textContent)) fail('stock: lote sin marca llegó a la RPC: ' + $('#lote-error').textContent);
  $('#lt-marca').value = 'Pirelli';
  $('#modal-lote [data-action="loteAgregarFila"]').click(); await sleep(100);
  quemaEn(1).value = 'S-101';
  // La base rechaza una quema repetida: el modal sigue abierto, la fila queda marcada y las filas conservan sus datos.
  fx.rpcError = {code: '23505', message: 'Ya existe una cubierta con la quema S-101'};
  $('#lote-form').requestSubmit(); await sleep(300);
  fx.rpcError = null;
  if(rpcs('stock_cubiertas_agregar_lote').length !== antes + 1) fail('stock: el lote con quema repetida no llamó a la RPC');
  if(!/Ya existe un neumático con la quema S-101/.test($('#lote-error').textContent) || !$('#modal-lote').classList.contains('show')) fail('stock: quema repetida del lote sin mensaje o modal cerrado: ' + $('#lote-error').textContent);
  if(!all('#lote-filas .lote-fila')[1].classList.contains('lote-fila-error') || quemaEn(0).value.trim() !== 'S-100' || dotEn(0).value !== '0826' || quemaEn(1).value.trim() !== 'S-101') fail('stock: el lote no marcó la fila repetida o perdió datos');
  // Doble Enter: se envía una sola vez; con la base bien, el modal se cierra y el aviso cuenta las cubiertas.
  $('#lote-form').requestSubmit(); $('#lote-form').requestSubmit(); await sleep(500);
  if(rpcs('stock_cubiertas_agregar_lote').length !== antes + 2) fail('stock: doble Enter en el lote llegó a la RPC ' + (rpcs('stock_cubiertas_agregar_lote').length - antes - 1) + ' veces');
  var lote = rpcs('stock_cubiertas_agregar_lote'), la = lote[lote.length - 1].args;
  var esperadoLote = {p_comun: {marca: 'Pirelli', medida: '205/55 R16', profundidad_inicial_mm: 16, fecha_compra: '2026-05-01', precio: 390.5, proveedor: 'Neumáticos Sur', factura: 'F-77', soporte: 'Remito 12', sucursal_id: 1}, p_cubiertas: [{numero_quema: 'S-100', dot: '0826'}, {numero_quema: 'S-101'}], p_cliente_id: null};
  if(JSON.stringify(la) !== JSON.stringify(esperadoLote)) fail('stock: args de stock_cubiertas_agregar_lote: ' + JSON.stringify(la));
  if($('#modal-lote').classList.contains('show')) fail('stock: el modal de lote no se cerró tras guardar');
  if($('#toast-msg').textContent !== '2 neumáticos agregados al stock') fail('stock: aviso del lote: ' + $('#toast-msg').textContent);

  // Editar: la quema no se edita; solo se envía lo que cambió; la condición solo admite Reparado o Recauchutado
  d.querySelector('[data-cubierta="31"] [data-action="cubiertaEditar"]').click(); await sleep(300);
  if(!$('#cb-quema').disabled || $('#cb-quema').value !== 'S-001') fail('stock: la quema debe verse y no editarse');
  if(!visible($('#cb-condicion-wrap')) || $('#cb-dot').value !== '0825') fail('stock: edición: la condición debe verse y el DOT venir cargado');
  var cond = all('#cb-condicion option').map(function(o){ return o.textContent; });
  if(cond.join('|') !== 'Nuevo (actual)|Reparado|Recauchutado') fail('stock: opciones de condición: ' + cond.join('|'));
  $('#cb-guardar').click(); await sleep(200);
  if(!/No hay cambios/.test($('#cb-error').textContent) || rpcs('stock_cubierta_editar').length) fail('stock: guardar sin cambios llegó a la RPC');
  $('#cb-condicion').value = 'reparado'; $('#cb-marca').value = ' Michelin XZ '; $('#cb-guardar').click(); await sleep(400);
  var ed = rpcs('stock_cubierta_editar');
  if(ed.length !== 1 || JSON.stringify(ed[0].args) !== JSON.stringify({p_id: 31, p_datos: {marca: 'Michelin XZ', condicion: 'reparado'}})) fail('stock: args de stock_cubierta_editar: ' + JSON.stringify(ed.map(function(e){ return e.args; })));
  if($('#modal-cubierta').classList.contains('show')) fail('stock: el modal de edición no se cerró');
  // El DOT se corrige aparte: solo viaja ese campo (la marca y la condición ya están guardadas en la lista).
  d.querySelector('[data-cubierta="31"] [data-action="cubiertaEditar"]').click(); await sleep(300);
  $('#cb-dot').value = '1024'; $('#cb-guardar').click(); await sleep(400);
  var ed2 = rpcs('stock_cubierta_editar');
  if(ed2.length !== 2 || JSON.stringify(ed2[1].args) !== JSON.stringify({p_id: 31, p_datos: {dot: '1024'}})) fail('stock: args de la corrección del DOT: ' + JSON.stringify(ed2.map(function(e){ return e.args; })));

  // Acciones de la fila: «Enviar a recauchutar» queda a la vista; Editar, Cambiar sucursal y Eliminar van en el menú «Más» (H1 de la auditoría:
  // cuatro botones se apilaban y desbordaban la tarjeta).
  var fila31 = d.querySelector('[data-cubierta="31"]');
  var visibles = function(f){ return Array.prototype.filter.call(f.querySelectorAll('.stk-acc button'), visible).map(function(b){ return b.textContent.trim(); }).join('|'); };
  if(visibles(fila31) !== 'Más') fail('stock: en una neumático nuevo «Enviar a recauchutar» va en el menú: ' + visibles(fila31));
  if(visibles(d.querySelector('[data-cubierta="32"]')) !== 'Enviar a recauchutar|Más') fail('stock: acciones visibles de una cubierta usada');
  var itemsMenu = function(f){ return Array.prototype.map.call(f.querySelectorAll('.menu-mas-item'), function(b){ return b.textContent.trim(); }).join('|'); };
  if(itemsMenu(fila31) !== 'Editar|Cambiar sucursal|Enviar a recauchutar|Eliminar') fail('stock: ítems del menú Más: ' + itemsMenu(fila31));
  var mas31 = fila31.querySelector('[data-menu-mas-btn]'), lista31 = fila31.querySelector('.menu-mas-lista');
  if(mas31.getAttribute('aria-expanded') !== 'false' || visible(lista31)) fail('stock: el menú Más debe empezar cerrado');
  // Teclado y lector de pantalla: abre con aria-expanded y foco al primer ítem; Esc cierra y devuelve el foco al botón.
  mas31.focus(); mas31.dispatchEvent(new w.MouseEvent('click', {bubbles: true, detail: 0})); await sleep(100);
  if(mas31.getAttribute('aria-expanded') !== 'true' || !visible(lista31)) fail('stock: Más no abrió el menú');
  if(d.activeElement !== lista31.querySelector('.menu-mas-item')) fail('stock: abrir con teclado debe enfocar el primer ítem');
  var rl = lista31.getBoundingClientRect(), rt = fila31.ownerDocument.defaultView.innerWidth;
  if(rl.left < 0 || rl.right > rt) fail('stock: el menú Más se sale de la pantalla: ' + rl.left + '-' + rl.right);
  d.activeElement.dispatchEvent(new w.KeyboardEvent('keydown', {key: 'ArrowDown', bubbles: true})); await sleep(50);
  if(d.activeElement.textContent.trim() !== 'Cambiar sucursal') fail('stock: ArrowDown no pasó al segundo ítem');
  d.activeElement.dispatchEvent(new w.KeyboardEvent('keydown', {key: 'Escape', bubbles: true})); await sleep(100);
  if(mas31.getAttribute('aria-expanded') !== 'false' || visible(lista31) || d.activeElement !== mas31) fail('stock: Esc no cerró el menú o no devolvió el foco al botón');
  // Un clic fuera lo cierra; otro menú abierto cierra al anterior (nunca dos a la vez).
  mas31.click(); await sleep(100);
  d.querySelector('[data-cubierta="32"] [data-menu-mas-btn]').click(); await sleep(100);
  if(mas31.getAttribute('aria-expanded') !== 'false' || all('.menu-mas-lista').filter(visible).length !== 1) fail('stock: dos menús Más abiertos a la vez');
  $('#stk-resumen').click(); await sleep(100);
  if(all('.menu-mas-lista').filter(visible).length) fail('stock: un clic fuera no cerró el menú');
  // Elegir un ítem abre su modal, cierra el menú y deja el foco en el botón Más (de donde el modal lo recupera al cerrarse).
  mas31.click(); await sleep(100);
  Array.prototype.filter.call(lista31.querySelectorAll('.menu-mas-item'), function(b){ return b.textContent.trim() === 'Editar'; })[0].click(); await sleep(300);
  if(!$('#modal-cubierta').classList.contains('show') || visible(lista31) || mas31.getAttribute('aria-expanded') !== 'false') fail('stock: Editar desde el menú no abrió el modal o no cerró el menú');
  $('#modal-cubierta [data-action="cubiertaCerrar"]').click(); await sleep(200);
  var sinFiltro = fx.rpcs.length;
  // «Enviar a recauchutar» abre el modal con la cubierta elegida, sugiere proveedores ya usados y, con doble Enter, envía una sola vez.
  fila31.querySelector('[data-action="recaEnviar"]').click(); await sleep(600);
  if(!$('#modal-reca').classList.contains('show') || $('#reca-cubierta').value !== '31') fail('stock: «Enviar a recauchutar» no abrió el modal con la cubierta elegida: ' + $('#reca-cubierta').value);
  if(!visible($('#reca-cubierta-buscar'))) fail('stock: falta el buscador de cubiertas en el modal');
  if(!/S-001\s+Michelin X <Multi> Z\s+Nuevo/.test($('#reca-cubierta-lista').textContent)) fail('stock: el buscador no muestra la cubierta elegida: ' + $('#reca-cubierta-lista').textContent);
  // El radio debe quedar a la izquierda con su tamaño natural, no ocupando todo el ancho de la fila.
  var radio31 = $('#reca-cubierta-lista .reca-cubierta-fila input[value="31"]');
  var rect31 = radio31.getBoundingClientRect();
  var filaRect31 = radio31.closest('.reca-cubierta-fila').getBoundingClientRect();
  if(rect31.width > filaRect31.width / 4) fail('stock: el radio del buscador ocupa todo el ancho de la fila');
  // El buscador filtra por quema, marca o modelo.
  set('#reca-cubierta-buscar', 'Pirelli'); await sleep(100);
  if($('#reca-cubierta-lista').textContent.indexOf('S-002') === -1 || $('#reca-cubierta-lista').textContent.indexOf('S-001') !== -1) fail('stock: el buscador no filtró por marca: ' + $('#reca-cubierta-lista').textContent);
  set('#reca-cubierta-buscar', ''); await sleep(100);
  // Tras filtrar y volver a mostrar todas, se vuelve a elegir S-001 para no depender de que la selección anterior sobreviva.
  $('#reca-cubierta-lista .reca-cubierta-fila input[value="31"]').click(); await sleep(100);
  if($('#reca-cubierta').value !== '31') fail('stock: S-001 no quedó seleccionada tras el reset del buscador');
  var prov = all('#reca-proveedores option').map(function(o){ return o.value; }).sort().join('|');
  if(prov !== 'Recauchutadora Norte|Recauchutadora Sur' || $('#reca-proveedor').getAttribute('list') !== 'reca-proveedores') fail('stock: sugerencias de proveedor: ' + prov);
  $('#reca-proveedor').value = 'Recauchutadora Sur';
  $('#reca-form').requestSubmit(); $('#reca-form').requestSubmit(); await sleep(500);
  var env = fx.rpcs.slice(sinFiltro).filter(function(r){ return r.name === 'recauchutado_enviar'; });
  if(env.length !== 1 || env[0].args.p_neumatico_id !== 31 || env[0].args.p_proveedor !== 'Recauchutadora Sur') fail('stock: doble Enter envió ' + env.length + ' veces: ' + JSON.stringify(env));
  if($('#toast-msg').textContent !== 'S-001 enviado a Recauchutadora Sur') fail('stock: aviso del envío: ' + $('#toast-msg').textContent);
  if($('#modal-reca').classList.contains('show')) fail('stock: el modal de envío no se cerró');
  fx.rpcs = fx.rpcs.filter(function(r){ return r.name !== 'recauchutado_enviar'; });
  fila31 = d.querySelector('[data-cubierta="31"]');
  fila31.querySelector('[data-action="recaEnviar"]').click(); await sleep(600);
  $('#modal-reca [data-action="recaCerrar"]').click(); await sleep(200);

  // Si no se pueden leer los recauchutados, «Enviar a recauchutar» avisa una vez del fallo y no abre el modal (sin segundo aviso engañoso).
  var ceR = w.console.error; w.console.error = function(){};
  fx.failTable = 'recauchutados';
  fila31.querySelector('[data-action="recaEnviar"]').click(); await sleep(600);
  fx.failTable = null; w.console.error = ceR;
  if($('#modal-reca').classList.contains('show') || /ya no se puede enviar/.test($('#toast-msg').textContent)) fail('stock: con la lectura caída «Enviar a recauchutar» no debe abrir el modal ni avisar «ya no se puede»: ' + $('#toast-msg').textContent);

  // Con la vida 3 (S-011, recauchutada 3 veces) sigue ofreciéndose «Enviar a recauchutar»: la vida no tiene tope (F8 ola 5).
  var textos34 = visibles(d.querySelector('[data-cubierta="34"]')) + '#' + itemsMenu(d.querySelector('[data-cubierta="34"]'));
  if(textos34 !== 'Enviar a recauchutar|Más#Editar|Cambiar sucursal|Eliminar') fail('stock: una cubierta en vida 3 debe ofrecer «Enviar a recauchutar»: ' + textos34);

  // Cambiar sucursal: destino distinto; mismo destino no llama a la RPC
  d.querySelector('[data-cubierta="31"] [data-action="cubiertaMover"]').click(); await sleep(300);
  if($('#cubierta-mover-title').textContent !== 'Cambiar sucursal') fail('stock: título del traslado: ' + $('#cubierta-mover-title').textContent);
  if(!$('#modal-cubierta-mover').classList.contains('show')) { fail('stock: el modal de traslado no se abrió'); return; }
  if(!/Quema S-001/.test($('#cubierta-mover-sub').textContent) || !/Montevideo/.test($('#cubierta-mover-sub').textContent)) fail('stock: subtítulo del traslado: ' + $('#cubierta-mover-sub').textContent);
  $('#cbm-guardar').click(); await sleep(200);
  if(rpcs('stock_cubierta_mover').length || !/ya está en esa ubicación/.test($('#cbm-error').textContent)) fail('stock: traslado al mismo lugar llegó a la RPC');
  $('#cbm-sucursal').value = ''; $('#cbm-guardar').click(); await sleep(400);
  var mv = rpcs('stock_cubierta_mover');
  if(mv.length !== 1 || JSON.stringify(mv[0].args) !== JSON.stringify({p_id: 31, p_sucursal_id: null})) fail('stock: args de stock_cubierta_mover: ' + JSON.stringify(mv.map(function(e){ return e.args; })));
  if($('#modal-cubierta-mover').classList.contains('show')) fail('stock: el modal de traslado no se cerró');

  // Eliminar: pide confirmación; con error de la base muestra el mensaje
  d.querySelector('[data-cubierta="32"] [data-action="cubiertaEliminar"]').click(); await sleep(200);
  if(!$('#modal-confirm').classList.contains('show') || !/S-002/.test($('#confirm-msg').textContent)) fail('stock: falta la confirmación para eliminar');
  $('#confirm-cancel').click(); await sleep(100);
  if(rpcs('stock_cubierta_eliminar').length) fail('stock: eliminó sin confirmar');
  var ce3 = w.console.error; w.console.error = function(){};
  fx.rpcError = {code: '55000', message: 'la cubierta ya tuvo uso (montajes, mediciones o eventos): no se puede eliminar'};
  d.querySelector('[data-cubierta="32"] [data-action="cubiertaEliminar"]').click(); await sleep(200);
  $('#confirm-ok').click(); await sleep(300);
  w.console.error = ce3; fx.rpcError = null;
  if(!/ya tuvo uso/.test($('#toast-msg').textContent)) fail('stock: error de eliminación sin traducir: ' + $('#toast-msg').textContent);
  d.querySelector('[data-cubierta="32"] [data-action="cubiertaEliminar"]').click(); await sleep(200);
  $('#confirm-ok').click(); await sleep(400);
  var el = rpcs('stock_cubierta_eliminar');
  if(el.length !== 2 || el[1].args.p_id !== 32) fail('stock: args de stock_cubierta_eliminar: ' + JSON.stringify(el.map(function(e){ return e.args; })));

  // Buscador global: una quema en stock lo encuentra y abre Stock filtrado
  nav('inicio'); await sleep(400);
  var inp = $('#busq-global-input');
  inp.value = 's-010'; inp.dispatchEvent(new w.Event('input', {bubbles: true})); await sleep(700);
  var op = all('.busq-resultados .busq-op').filter(function(b){ return /Quema S-010/.test(b.textContent); })[0];
  if(!op) { fail('buscador: no encontró la cubierta S-010 en stock: ' + all('.busq-resultados').map(function(u){ return u.textContent; }).join('|')); return; }
  if(!/En stock/.test(op.textContent) || !/Reparado/.test(op.textContent) || !/Salto/.test(op.textContent)) fail('buscador: detalle del neumático: ' + op.textContent);
  op.click(); await sleep(700);
  if(!$('#view-stock').classList.contains('active')) fail('buscador: no abrió Stock');
  if($('#search-stock').value !== 'S-010' || quemas().join() !== 'S-010') fail('buscador: Stock no quedó filtrado por la quema: ' + $('#search-stock').value + ' / ' + quemas().join());
  // Enter con una única coincidencia abre Stock directamente
  nav('inicio'); await sleep(300);
  var inp2 = $('#busq-global-input');
  inp2.value = 'S-011'; inp2.dispatchEvent(new w.Event('input', {bubbles: true})); await sleep(500);
  inp2.form.dispatchEvent(new w.Event('submit', {bubbles: true, cancelable: true})); await sleep(700);
  if(!$('#view-stock').classList.contains('active') || quemas().join() !== 'S-011') fail('buscador: Enter no abrió Stock filtrado: ' + quemas().join());
  set('#search-stock', ''); await sleep(100);
  log.push('stock-flow(' + rol + '): lotes=' + rpcs('stock_cubiertas_agregar_lote').length + ' ediciones=' + ed.length + ' traslados=' + mv.length + ' bajas=' + el.length);
};
