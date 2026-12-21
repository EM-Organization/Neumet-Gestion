// Datos de «Trabajos» (?trabajos=1): respuestas de plan_de_trabajo, inspecciones_dia e inspeccion_revisar.
(function () {
  if (!/[?&]trabajos=1/.test(window.parent.location.search)) return;
  var fx = window.__trabajosFx = { rpcs: [], error: null };
  var plan = {
    totales: { vehiculos_con_acciones: 1, acciones: 2 }, pagina: 1, hay_mas: false,
    vehiculos: [{ vehiculo_id: 10, vehiculo: 'Camión 01', patente: 'AB123CD', acciones: [
      { posicion: 1, accion: 'retirar', valor_mm: 2.5 }, { posicion: null, accion: 'primera_rotacion', valor_mm: null }] }],
  };
  var insp = {
    fecha: '2026-06-14',
    vehiculos: [{ vehiculo_id: 10, nombre: '<Camión>', patente: 'AB123CD', tipo_ruedas: 10, distribucion: null, km: 3000, revisada_at: null,
      posiciones: [{ posicion: 1, mm: 9, mm_antes: 11, antes_at: '2026-05-14T12:00:00Z', km: 3000, sospechosa: false },
        { posicion: 2, mm: 8, mm_antes: null, antes_at: null, km: null, sospechosa: true }] }],
  };
  var mes = { mes: '2026-06', total_vehiculos: 1, pagina: 1, por_pagina: 200, vehiculos: [{ id: '10', numero_coche: '<245>', matricula: 'AB123CD', configuracion: '6x2', sucursal: null, ultima_inspeccion: '2026-06-14T14:32:00-03:00', cantidad_inspecciones: 2, mm_minimo: 3.5 }] };
  var crear = window.supabase.createClient;
  window.supabase.createClient = function () {
    var c = crear.apply(this, arguments), rpc = c.rpc;
    c.rpc = function (nombre, args) {
      var datos = { plan_de_trabajo: plan, inspecciones_dia: insp, inspeccion_revisar: null, vehiculos_inspeccionados: mes }[nombre];
      if (datos === undefined) return rpc.apply(this, arguments);
      fx.rpcs.push({ nombre: nombre, args: args });
      return Promise.resolve(fx.error ? { data: null, error: fx.error } : { data: JSON.parse(JSON.stringify(datos)), error: null });
    };
    return c;
  };
})();
