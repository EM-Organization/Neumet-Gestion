// Fixture del arnés de humo del asistente de reportes (docs/24 §2). Se carga en el iframe DESPUÉS de los demás fixtures:
// intercepta fetch a /functions/v1/asistente-reportes. Ninguna prueba llama a la función real.
//   window.__asisPedidos: cuerpo de cada pedido recibido (es el mismo arreglo que fx.pedidos)
//   fx.cola: respuestas forzadas para los próximos pedidos: { status, body, demoraMs, cuelga }
//   Sin cola: respuesta de prueba con un párrafo, una tabla y su fuente. Una forzada con `lineas` llega como NDJSON.
// También emula la memoria (tabla y RPC) y el precio de referencia: fx.memoria son las filas, fx.rpcs las llamadas y
// fx.rechazo el error que devuelve la próxima escritura.
(function () {
  var fx = window.__asisFx = { pedidos: [], cola: [] };
  window.__asisPedidos = fx.pedidos;
  var base = window.fetch;
  var OK = {
    ok: true,
    bloques: [
      { tipo: 'parrafo', texto: 'Hay 2 alertas activas.' },
      { tipo: 'tabla', columnas: ['Tipo', 'Vehículos'], filas: [['Desgaste', '2']] }
    ],
    fuentes: [{ tool: 'alertas_activas', desde: null, hasta: null, filas: 2, recortado: false }],
    modelo: 'nemotron',
    cuota: { usadas: 1, limite: 60 }
  };
  fx.rpcs = [];
  fx.rechazo = null;
  var fila = function (id, tipo, texto, estado) {
    return { id: id, cliente_id: 1, tipo: tipo, texto: texto, estado: estado, autor: 'admin@test.local', editada_at: '2026-06-10T12:00:00Z', vence_at: null };
  };
  fx.memoria = [fila(2, 'vocabulario', 'Llaman «coche» al vehículo', 'activa'), fila(1, 'preferencia', 'Respuestas cortas <img src=x>', 'borrada')];
  var crear = window.supabase.createClient;
  window.supabase.createClient = function () {
    var c = crear.apply(this, arguments), from = c.from, rpc = c.rpc;
    c.from = function (tabla) {
      if (tabla !== 'asistente_memoria') return from.apply(this, arguments);
      var q = { select: function () { return q; }, eq: function () { return q; }, order: function () { return q; }, limit: function () { return q; },
        then: function (ok, no) { return Promise.resolve({ data: fx.memoria.map(function (m) { return Object.assign({}, m); }), error: null }).then(ok, no); } };
      return q;
    };
    c.rpc = function (nombre, args) {
      if (!/^(asistente_memoria_|precio_referencia_)/.test(nombre)) return rpc.apply(this, arguments);
      fx.rpcs.push({ nombre: nombre, args: args });
      var error = fx.rechazo; fx.rechazo = null;
      if (!error) fx.memoria.forEach(function (m) {
        if (args.p_id !== null && m.id !== args.p_id) return;
        if (nombre === 'asistente_memoria_borrar') m.estado = 'borrada';
        if (nombre === 'asistente_memoria_restaurar') m.estado = 'activa';
        if (nombre === 'asistente_memoria_guardar') m.texto = args.p_texto;
      });
      return new Promise(function (ok) { setTimeout(function () { ok({ data: error ? null : {}, error: error }); }, 30); });
    };
    return c;
  };
  function lineas(ls) {
    var bytes = new TextEncoder().encode(ls.map(function (l) { return JSON.stringify(l.linea) + '\n'; }).join(''));
    var partes = ls.map(function (l) { return { demoraMs: l.demoraMs || 0, bytes: new TextEncoder().encode(JSON.stringify(l.linea) + '\n') }; });
    return Promise.resolve({ status: 200, ok: true, headers: new Headers({ 'content-type': 'application/x-ndjson' }),
      body: new ReadableStream({ start: function (c) {
        var i = 0;
        (function seguir() {
          if (i >= partes.length) return c.close();
          var p = partes[i++];
          // La línea llega partida en dos trozos, como puede pasar en la red.
          setTimeout(function () { var m = p.bytes.length >> 1; c.enqueue(p.bytes.slice(0, m)); c.enqueue(p.bytes.slice(m)); seguir(); }, p.demoraMs);
        })();
      } }) });
  }
  function respuesta(status, body) {
    return Promise.resolve({ status: status, ok: status < 300, json: function () { return Promise.resolve(body); } });
  }
  // La espera respeta el AbortController del panel: si se aborta (60 s o cambio de cliente), rechaza como lo hace fetch real.
  function esperar(ms, signal) {
    return new Promise(function (ok, no) {
      if (signal.aborted) return no(new DOMException('abortado', 'AbortError'));
      var t = setTimeout(ok, ms);
      signal.addEventListener('abort', function () { clearTimeout(t); no(new DOMException('abortado', 'AbortError')); });
    });
  }

  window.fetch = function (url, opts) {
    if (!/\/functions\/v1\/asistente-reportes/.test(String(url))) return base.apply(this, arguments);
    fx.pedidos.push(JSON.parse(opts.body));
    var forzada = fx.cola.shift();
    if (forzada && forzada.cuelga) {
      return new Promise(function (ok, no) {
        opts.signal.addEventListener('abort', function () { no(new DOMException('abortado', 'AbortError')); });
      });
    }
    if (forzada && forzada.lineas) return lineas(forzada.lineas);
    var salida = {
      status: (forzada && forzada.status) || 200,
      body: forzada && forzada.body !== undefined ? forzada.body : OK,
      demoraMs: (forzada && forzada.demoraMs) || 0
    };
    return esperar(salida.demoraMs, opts.signal).then(function () { return respuesta(salida.status, salida.body); });
  };
})();
