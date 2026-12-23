// Stock de cubiertas individuales: validación del formulario, argumentos de las RPC, filtros, orden, errores y buscador.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  CONDICIONES, CONDICIONES_MANUALES, etiquetaCondicion, claseCondicion, nombreUbicacion, parsePrecio, parseFecha,
  validarCubierta, validarEdicion, argsMoverCubierta, filtrarCubiertas, ordenarCubiertas, resumenCubiertas,
  etiquetaCubierta, cubiertasMontables, traducirErrorStock, buscarCubiertas, resolverBusquedaConStock,
  validarLote, paramsLote, precioPorMm, parseDot, parseMmInicial, errorLote, filasLote, MAX_LOTE, mmSugerido,
} from '../../assets/js/domain/stock-cubiertas.js';

const sucursales = [{ id: 1, nombre: 'Montevideo' }, { id: 2, nombre: 'Salto' }];
const cubs = [
  { id: 1, cliente_id: 7, numero_quema: 'S-010', marca: 'Michelin', modelo: 'X Multi Z', condicion: 'nuevo', sucursal_id: 1, fecha_compra: '2026-01-10', precio_unidad: '455.00' },
  { id: 2, cliente_id: 7, numero_quema: 'S-002', marca: 'Pirelli', modelo: null, condicion: 'usado', sucursal_id: 2 },
  { id: 3, cliente_id: 7, numero_quema: 'S-001', marca: 'Bridgestone', modelo: 'R249', condicion: 'reparado', sucursal_id: null },
  { id: 4, cliente_id: 8, numero_quema: 'Z-100', marca: 'Goodyear', modelo: 'G661', condicion: 'recauchutado', sucursal_id: 1 },
];
const hoy = '2026-11-08';

describe('condiciones', () => {
  test('los cuatro términos exactos y las dos manuales', () => {
    assert.deepEqual(CONDICIONES.map(c => c.label), ['Nuevo', 'Usado', 'Reparado', 'Recauchutado']);
    assert.deepEqual(CONDICIONES_MANUALES.map(c => c.id), ['reparado', 'recauchutado']);
  });
  test('etiqueta y clase; valores desconocidos no rompen', () => {
    assert.equal(etiquetaCondicion('recauchutado'), 'Recauchutado');
    assert.equal(etiquetaCondicion('roto'), 'roto');
    assert.equal(etiquetaCondicion(null), '—');
    assert.equal(claseCondicion('nuevo'), 'cond-nuevo');
    assert.equal(claseCondicion('roto'), 'cond-usado');
  });
});

describe('ubicación', () => {
  test('sucursal del cliente o «Sin sucursal»', () => {
    assert.equal(nombreUbicacion(2, sucursales), 'Salto');
    assert.equal(nombreUbicacion('2', sucursales), 'Salto');
    assert.equal(nombreUbicacion(null, sucursales), 'Sin sucursal');
    assert.equal(nombreUbicacion('', sucursales), 'Sin sucursal');
    assert.equal(nombreUbicacion(99, sucursales), 'Sin sucursal');
    assert.equal(nombreUbicacion(1, null), 'Sin sucursal');
  });
});

describe('precio y fecha', () => {
  test('precio opcional con hasta 2 decimales', () => {
    assert.deepEqual(parsePrecio(''), { ok: true, valor: null });
    assert.deepEqual(parsePrecio(null), { ok: true, valor: null });
    assert.deepEqual(parsePrecio('455'), { ok: true, valor: 455 });
    assert.deepEqual(parsePrecio('455,5'), { ok: true, valor: 455.5 });
    assert.deepEqual(parsePrecio('0'), { ok: true, valor: 0 });
    for (const malo of ['-1', 'abc', '1.234', '1e3', '12,', '10000000000']) assert.equal(parsePrecio(malo).ok, false, malo);
  });
  test('fecha opcional, válida y no futura', () => {
    assert.deepEqual(parseFecha('', hoy), { ok: true, valor: null });
    assert.deepEqual(parseFecha('2026-11-08', hoy), { ok: true, valor: '2026-11-08' });
    assert.match(parseFecha('2026-11-09', hoy).error, /futura/);
    assert.equal(parseFecha('08/11/2026', hoy).ok, false);
    assert.equal(parseFecha('2026-13-40', hoy).ok, false);
  });
});

describe('validarCubierta (Agregar neumático)', () => {
  const ok = { quema: ' S-100 ', marca: ' Michelin ', modelo: '', fechaCompra: '2026-05-01', precio: '', sucursalId: '' };
  test('cliente global: argumentos de stock_cubierta_agregar, recortados y con nulos', () => {
    assert.deepEqual(validarCubierta(ok, { hoy }), { ok: true, args: {
      p_numero_quema: 'S-100', p_marca: 'Michelin', p_modelo: null, p_fecha_compra: '2026-05-01', p_precio: null, p_sucursal_id: null } });
  });
  test('con modelo, precio y sucursal', () => {
    const r = validarCubierta({ ...ok, modelo: 'X', precio: '99.5', sucursalId: '2' }, { hoy });
    assert.equal(r.args.p_modelo, 'X'); assert.equal(r.args.p_precio, 99.5); assert.equal(r.args.p_sucursal_id, 2);
  });
  test('admin: exige y envía el cliente', () => {
    assert.match(validarCubierta(ok, { esAdmin: true, hoy }).error, /cliente/);
    assert.equal(validarCubierta({ ...ok, clienteId: '7' }, { esAdmin: true, hoy }).args.p_cliente_id, 7);
    assert.equal('p_cliente_id' in validarCubierta(ok, { hoy }).args, false);
  });
  test('rechazos: quema, marca, largos, fecha y precio', () => {
    assert.match(validarCubierta({ ...ok, quema: '  ' }, { hoy }).error, /quema/);
    assert.match(validarCubierta({ ...ok, quema: 'Q'.repeat(41) }, { hoy }).error, /40/);
    assert.match(validarCubierta({ ...ok, marca: ' ' }, { hoy }).error, /marca/);
    assert.match(validarCubierta({ ...ok, marca: 'M'.repeat(61) }, { hoy }).error, /60/);
    assert.match(validarCubierta({ ...ok, modelo: 'M'.repeat(61) }, { hoy }).error, /60/);
    assert.match(validarCubierta({ ...ok, fechaCompra: '2027-01-01' }, { hoy }).error, /futura/);
    assert.match(validarCubierta({ ...ok, precio: '-5' }, { hoy }).error, /precio/i);
    assert.equal(validarCubierta(null, { hoy }).ok, false);
  });
});

describe('validarEdicion', () => {
  const actual = { id: 1, marca: 'Michelin', modelo: 'X Multi Z', fecha_compra: '2026-01-10', precio_unidad: '455.00', condicion: 'nuevo' };
  const igual = { marca: 'Michelin', modelo: 'X Multi Z', fechaCompra: '2026-01-10', precio: '455', condicion: '' };
  test('sin cambios no llama a la RPC', () => {
    assert.match(validarEdicion(actual, igual, { hoy }).error, /No hay cambios/);
  });
  test('solo envía lo que cambió', () => {
    const r = validarEdicion(actual, { ...igual, marca: 'Goodyear', precio: '' }, { hoy });
    assert.deepEqual(r.args, { p_id: 1, p_datos: { marca: 'Goodyear', precio: null } });
  });
  test('borrar el modelo y la fecha', () => {
    const r = validarEdicion(actual, { ...igual, modelo: ' ', fechaCompra: '' }, { hoy });
    assert.deepEqual(r.args.p_datos, { modelo: null, fecha_compra: null });
  });
  test('condición: solo reparado o recauchutado', () => {
    assert.deepEqual(validarEdicion(actual, { ...igual, condicion: 'recauchutado' }, { hoy }).args.p_datos, { condicion: 'recauchutado' });
    assert.deepEqual(validarEdicion(actual, { ...igual, condicion: 'reparado' }, { hoy }).args.p_datos, { condicion: 'reparado' });
    assert.match(validarEdicion(actual, { ...igual, condicion: 'x' }, { hoy }).error, /Reparado o Recauchutado/);
    assert.match(validarEdicion({ ...actual, condicion: 'usado' }, { ...igual, condicion: 'nuevo' }, { hoy }).error, /Reparado o Recauchutado/);
    assert.match(validarEdicion(actual, { ...igual, condicion: 'usado' }, { hoy }).error, /Reparado o Recauchutado/);
  });
  test('misma condición que la actual no se envía', () => {
    assert.match(validarEdicion({ ...actual, condicion: 'reparado' }, { ...igual, condicion: 'reparado' }, { hoy }).error, /No hay cambios/);
  });
  test('rechazos de formato', () => {
    assert.match(validarEdicion(actual, { ...igual, marca: '' }, { hoy }).error, /marca/);
    assert.match(validarEdicion(actual, { ...igual, precio: 'x' }, { hoy }).error, /precio/i);
    assert.match(validarEdicion(actual, { ...igual, fechaCompra: '2027-02-02' }, { hoy }).error, /futura/);
  });
});

test('argsMoverCubierta: vacío = sin sucursal', () => {
  assert.deepEqual(argsMoverCubierta('5', '2'), { p_id: 5, p_sucursal_id: 2 });
  assert.deepEqual(argsMoverCubierta(5, ''), { p_id: 5, p_sucursal_id: null });
  assert.deepEqual(argsMoverCubierta(5, null), { p_id: 5, p_sucursal_id: null });
});

describe('filtros y orden', () => {
  const ids = f => filtrarCubiertas(cubs, f).map(c => c.id);
  test('sin filtros devuelve todo', () => { assert.deepEqual(ids({}), [1, 2, 3, 4]); assert.deepEqual(ids(undefined), [1, 2, 3, 4]); });
  test('por sucursal, incluida «sin sucursal»', () => {
    assert.deepEqual(ids({ sucursal: '1' }), [1, 4]);
    assert.deepEqual(ids({ sucursal: '2' }), [2]);
    assert.deepEqual(ids({ sucursal: 'ninguna' }), [3]);
  });
  test('por condición y por cliente', () => {
    assert.deepEqual(ids({ condicion: 'nuevo' }), [1]);
    assert.deepEqual(ids({ condicion: 'usado' }), [2]);
    assert.deepEqual(ids({ cliente: '8' }), [4]);
  });
  test('búsqueda por quema, marca o modelo sin distinguir mayúsculas ni separadores', () => {
    assert.deepEqual(ids({ texto: 's-010' }), [1]);
    assert.deepEqual(ids({ texto: 'S010' }), [1]);
    assert.deepEqual(ids({ texto: 'pirelli' }), [2]);
    assert.deepEqual(ids({ texto: 'multi' }), [1]);
    assert.deepEqual(ids({ texto: 'zzz' }), []);
    assert.deepEqual(ids({ texto: '   ' }), [1, 2, 3, 4]);
  });
  test('los filtros se combinan', () => {
    assert.deepEqual(ids({ sucursal: '1', condicion: 'recauchutado' }), [4]);
    assert.deepEqual(ids({ sucursal: '1', condicion: 'usado' }), []);
  });
  test('orden natural por quema', () => {
    assert.deepEqual(ordenarCubiertas(cubs).map(c => c.numero_quema), ['S-001', 'S-002', 'S-010', 'Z-100']);
    assert.deepEqual(ordenarCubiertas(null), []);
  });
  test('resumen por condición, solo las que tienen unidades', () => {
    const r = resumenCubiertas(cubs);
    assert.equal(r.total, 4);
    assert.deepEqual(r.porCondicion.map(c => `${c.label}:${c.n}`), ['Nuevo:1', 'Usado:1', 'Reparado:1', 'Recauchutado:1']);
    assert.deepEqual(resumenCubiertas([]), { total: 0, porCondicion: [] });
  });
});

describe('selector del cambio de neumático', () => {
  test('etiqueta con quema, cubierta, condición y ubicación', () => {
    assert.equal(etiquetaCubierta(cubs[0], sucursales), 'S-010 · Michelin X Multi Z · Nuevo · Montevideo');
    assert.equal(etiquetaCubierta(cubs[2], sucursales), 'S-001 · Bridgestone R249 · Reparado · Sin sucursal');
    assert.equal(etiquetaCubierta({ condicion: 'usado' }, []), 'Sin quema · Sin marca · Usado · Sin sucursal');
  });
  test('solo cubiertas sin vehículo y almacenadas, por quema', () => {
    const filas = [
      { id: 1, numero_quema: 'S-2', vehiculo_id: null, estado: 'almacenado' },
      { id: 2, numero_quema: 'S-1', vehiculo_id: null },
      { id: 3, numero_quema: 'S-3', vehiculo_id: 10, estado: 'montado' },
      { id: 4, numero_quema: 'S-4', vehiculo_id: null, estado: 'baja' },
    ];
    assert.deepEqual(cubiertasMontables(filas).map(c => c.id), [2, 1]);
    assert.deepEqual(cubiertasMontables(null), []);
  });
});

describe('traducirErrorStock', () => {
  test('mensajes de una frase para cada caso', () => {
    assert.match(traducirErrorStock({ code: '42501', message: 'permiso denegado' }), /Sin permiso/);
    assert.match(traducirErrorStock({ code: '42501', message: 'new row violates row-level security policy' }), /Sin permiso/);
    assert.match(traducirErrorStock({ code: '23505', message: 'el número de quema ya está registrado en otro neumático' }), /número de quema ya está registrado/);
    assert.match(traducirErrorStock({ code: 'P0002', message: 'cubierta inexistente' }), /ya no existe/);
    assert.match(traducirErrorStock({ code: '55000', message: 'la cubierta ya tuvo uso (montajes, mediciones o eventos): no se puede eliminar' }), /ya tuvo uso/);
    assert.match(traducirErrorStock({ code: '55000', message: 'la cubierta ya tuvo uso (montajes, mediciones o eventos): no se puede eliminar' }), /Gestionarlo desde el vehículo o desde Recauchutado/);
    assert.match(traducirErrorStock({ code: '55000', message: 'la cubierta está montada en un vehículo: no se gestiona desde el stock' }), /montado/);
    assert.match(traducirErrorStock({ code: '22023', message: 'condición inválida: solo reparado o recauchutado' }), /Reparado o Recauchutado/);
    assert.match(traducirErrorStock({ code: '22023', message: 'indicar la marca' }), /marca/);
    assert.match(traducirErrorStock({ code: '23514', message: 'la fecha de compra no puede ser futura' }), /fecha/);
    assert.match(traducirErrorStock({ code: '23514', message: 'precio fuera de rango' }), /precio/);
    assert.match(traducirErrorStock({ code: '22023', message: 'otra cosa' }), /inválidos/);
    assert.match(traducirErrorStock(null), /Reintentar/);
  });
  test('sin segunda persona ni tono informal', () => {
    for (const e of [{ code: '42501' }, { code: '23505' }, { code: 'P0002' }, { code: '55000' }, {}]) {
      assert.doesNotMatch(traducirErrorStock(e), /\b(vos|tú|usted)\b|[a-záéíóú]+(á|és)\b!|!|\.\.\./);
    }
  });
});

describe('buscador: neumáticos en stock por quema', () => {
  const vehiculos = [
    { id: 10, nombre: '101', patente: 'DEMO001', numero: '101', quemas: ['Q01-01'] },
    { id: 11, nombre: '102', patente: 'DEMO002', numero: '102' },
  ];
  test('quema exacta o por prefijo; ignora separadores y mayúsculas', () => {
    assert.deepEqual(buscarCubiertas(cubs, 's-001').map(c => c.id), [3]);
    assert.deepEqual(buscarCubiertas(cubs, 'S001').map(c => c.id), [3]);
    assert.deepEqual(buscarCubiertas(cubs, 'S-0').map(c => c.id), [3, 2, 1]);
    assert.deepEqual(buscarCubiertas(cubs, '001'), []);        // en medio de la quema no cuenta
    assert.deepEqual(buscarCubiertas(cubs, ''), []);
    assert.deepEqual(buscarCubiertas(null, 'S'), []);
    assert.deepEqual(buscarCubiertas([{ id: 9, numero_quema: null }], 'S'), []);
  });
  test('una quema solo de stock abre Stock', () => {
    const r = resolverBusquedaConStock(vehiculos, cubs, 'S-001');
    assert.equal(r.accion, 'abrir-stock');
    assert.equal(r.cubierta.id, 3);
    assert.equal(r.items[0].tipo, 'cubierta');
  });
  test('una quema de un neumático montado sigue abriendo el vehículo', () => {
    const r = resolverBusquedaConStock(vehiculos, cubs, 'Q01-01');
    assert.equal(r.accion, 'abrir');
    assert.equal(r.vehiculo.id, 10);
    assert.deepEqual(r.items.map(i => i.tipo), ['vehiculo']);
  });
  test('varias cubiertas: lista; vehículos y cubiertas juntos: lista con ambos', () => {
    const l = resolverBusquedaConStock(vehiculos, cubs, 'S-0');
    assert.equal(l.accion, 'lista'); assert.equal(l.total, 3);
    assert.ok(l.items.every(i => i.tipo === 'cubierta'));
    const mix = resolverBusquedaConStock([{ id: 1, nombre: 'S-0 coche', patente: 'S0AAA', numero: '1' }], cubs, 'S0');
    assert.equal(mix.accion, 'lista');
    assert.deepEqual(mix.items.map(i => i.tipo), ['vehiculo', 'cubierta', 'cubierta', 'cubierta']);
  });
  test('sin coincidencias, vacío y sin neumáticos', () => {
    assert.equal(resolverBusquedaConStock(vehiculos, cubs, 'nada').accion, 'ninguno');
    assert.equal(resolverBusquedaConStock(vehiculos, cubs, '  ').accion, 'vacio');
    const r = resolverBusquedaConStock(vehiculos, [], 'DEMO001');
    assert.equal(r.accion, 'abrir'); assert.equal(r.vehiculo.id, 10);
    assert.equal(resolverBusquedaConStock(vehiculos, null, 'S-001').accion, 'ninguno');
  });
});

// Alta por lote (F8 ola 5). Fecha fija «hoy» 2026-11-28 (sábado, semana ISO 48) para que el DOT futuro sea determinista.
const HOY = '2026-11-28';
const base = { marca: 'Michelin', mmIniciales: '16', filas: [{ quema: 'L-1', dot: '' }] };

describe('validarLote', () => {
  test('marca vacía y mm iniciales ausentes, cero o mayores a 30 dan error; 30 es válido', () => {
    assert.match(validarLote({ ...base, marca: '' }, { hoy: HOY }).error, /marca/);
    assert.match(validarLote({ ...base, mmIniciales: '' }, { hoy: HOY }).error, /mm iniciales/);
    assert.equal(validarLote({ ...base, mmIniciales: '0' }, { hoy: HOY }).ok, false);
    assert.equal(validarLote({ ...base, mmIniciales: '30.1' }, { hoy: HOY }).ok, false);
    assert.equal(validarLote({ ...base, mmIniciales: '30' }, { hoy: HOY }).ok, true);
    assert.equal(validarLote({ ...base, mmIniciales: '16,5' }, { hoy: HOY }).ok, true);
  });

  test('DOT: 0825 y 5325 (semana 53 de 2025) son válidos; semana 00 o 54, año ausente o letras dan el texto de la base', () => {
    const con = dot => validarLote({ ...base, filas: [{ quema: 'L-1', dot }] }, { hoy: HOY });
    assert.equal(con('0825').ok, true);
    assert.equal(con('5325').ok, true);
    assert.equal(con('').ok, true, 'DOT vacío es opcional');
    for (const malo of ['5425', '0025', '825', '08A5']) {
      const r = con(malo);
      assert.equal(r.ok, false, malo);
      assert.equal(r.error, 'DOT inválido: deben ser 4 dígitos, semana y año (por ejemplo 0825)');
      assert.equal(r.fila, 0);
    }
  });

  test('DOT posterior a la semana actual es error; la semana actual es válida', () => {
    assert.equal(parseDot('4826', HOY).ok, true, 'semana 48 de 2026, la de hoy');
    assert.equal(parseDot('4926', HOY).error, 'El DOT no puede ser posterior a la semana actual');
    assert.equal(parseDot('0127', HOY).error, 'El DOT no puede ser posterior a la semana actual');
  });

  test('quema repetida se detecta sin distinguir mayúsculas ni espacios y nombra la quema y la fila', () => {
    const r = validarLote({ ...base, filas: [{ quema: 'L-9' }, { quema: ' l-9 ' }] }, { hoy: HOY });
    assert.equal(r.ok, false);
    assert.equal(r.error, 'Quema repetida en el lote: l-9');
    assert.equal(r.fila, 1);
  });

  test('1 a 200 cubiertas es válido; 201 da error', () => {
    const filas = n => Array.from({ length: n }, (_, i) => ({ quema: `Q-${i + 1}` }));
    assert.equal(MAX_LOTE, 200);
    assert.equal(validarLote({ ...base, filas: filas(200) }, { hoy: HOY }).ok, true);
    assert.equal(validarLote({ ...base, filas: filas(201) }, { hoy: HOY }).error, 'El lote debe tener entre 1 y 200 neumáticos');
  });

  test('sin filas con contenido da «Agregar al menos un neumático»', () => {
    assert.equal(validarLote({ ...base, filas: [] }, { hoy: HOY }).error, 'Agregar al menos un neumático');
    assert.equal(validarLote({ ...base, filas: [{ quema: '', dot: '' }, { quema: '  ' }] }, { hoy: HOY }).error, 'Agregar al menos un neumático');
  });

  test('las filas vacías intermedias se ignoran y no cuentan para el límite', () => {
    const r = validarLote({ ...base, filas: [{ quema: 'A-1' }, { quema: '' }, { quema: 'A-2', dot: '0825' }] }, { hoy: HOY });
    assert.equal(r.ok, true);
    assert.deepEqual(filasLote([{ quema: 'A-1' }, { quema: '', dot: '' }, { quema: 'A-2' }]).map(x => x.fila), [0, 2]);
  });

  test('admin sin cliente elegido da «Falta el cliente»', () => {
    assert.equal(validarLote(base, { esAdmin: true, hoy: HOY }).error, 'Falta el cliente');
    assert.equal(validarLote({ ...base, clienteId: '7' }, { esAdmin: true, hoy: HOY }).ok, true);
  });
});

describe('paramsLote', () => {
  test('no manda campos vacíos, el precio solo con costos y los números como número', () => {
    const f = { ...base, precio: '450000', proveedor: '', sucursalId: '', filas: [{ quema: 'L-1' }, { quema: 'L-2', dot: '0825' }] };
    const sinCostos = paramsLote(f, { hoy: HOY });
    assert.deepEqual(sinCostos.p_comun, { marca: 'Michelin', profundidad_inicial_mm: 16 });
    assert.equal(typeof sinCostos.p_comun.profundidad_inicial_mm, 'number');
    assert.deepEqual(sinCostos.p_cubiertas, [{ numero_quema: 'L-1' }, { numero_quema: 'L-2', dot: '0825' }]);
    assert.equal(sinCostos.p_cliente_id, null);
    const conCostos = paramsLote(f, { hoy: HOY, conCostos: true });
    assert.equal(conCostos.p_comun.precio, 450000);
  });

  test('admin manda p_cliente_id como número; sucursal, cuando se elige, va en p_comun', () => {
    const r = paramsLote({ ...base, clienteId: '7', sucursalId: '3' }, { esAdmin: true, hoy: HOY });
    assert.equal(r.p_cliente_id, 7);
    assert.equal(r.p_comun.sucursal_id, 3);
  });

  test('las fechas de compra vacías no salen y las ocupadas van como AAAA-MM-DD', () => {
    assert.equal('fecha_compra' in paramsLote(base, { hoy: HOY }).p_comun, false);
    assert.equal(paramsLote({ ...base, fechaCompra: '2026-03-02' }, { hoy: HOY }).p_comun.fecha_compra, '2026-03-02');
  });
});

describe('precioPorMm', () => {
  test('precio entre los mm que se gastan hasta el umbral, a 2 decimales', () => {
    assert.equal(precioPorMm(450000, 16, 2), 32142.86);
    assert.equal(precioPorMm('450000', '16', '2'), 32142.86);
  });

  test('sin dato o sin mm por gastar da null («—» en pantalla)', () => {
    assert.equal(precioPorMm(450000, 2, 2), null);
    assert.equal(precioPorMm(450000, 1, 2), null);
    assert.equal(precioPorMm(null, 16, 2), null);
    assert.equal(precioPorMm(450000, null, 2), null);
    assert.equal(precioPorMm(450000, 16, null), null);
  });
});

describe('parseMmInicial y errorLote', () => {
  test('mm iniciales vacío es null; con coma es válido', () => {
    assert.deepEqual(parseMmInicial(''), { ok: true, valor: null });
    assert.deepEqual(parseMmInicial('16,5'), { ok: true, valor: 16.5 });
  });

  test('un 23505 o un 22023 de quema repetida devuelven la quema para marcar la fila', () => {
    assert.equal(errorLote({ code: '23505', message: 'Ya existe una cubierta con la quema L-1' }).quema, 'L-1');
    assert.equal(errorLote({ code: '22023', message: 'Quema repetida en el lote: L-1' }).quema, 'L-1');
    assert.equal(errorLote({ code: '42501', message: 'permission denied' }).quema, null);
  });
});

describe('neumáticos sin quema: se identifican por su código', () => {
  const sinQuema = [{ id: 1, codigo: '8641', marca: 'Michelin', estado: 'almacenado' }, { id: 2, codigo: '950', marca: 'Fate', estado: 'almacenado' }];
  test('se filtran, se ordenan y se nombran por el código', () => {
    assert.deepEqual(filtrarCubiertas(sinQuema, { texto: '864' }).map(c => c.id), [1]);
    assert.deepEqual(ordenarCubiertas(sinQuema).map(c => c.id), [2, 1]);
    assert.match(etiquetaCubierta(sinQuema[0], []), /^Código 8641 · Michelin/);
  });
  test('buscador global: solo el código exacto, y nunca le gana a un número de coche', () => {
    const coches = [{ id: 9, nombre: 'Coche 950', patente: 'AAA950', numero: '950' }];
    assert.deepEqual(buscarCubiertas(sinQuema, '86'), []);
    assert.equal(resolverBusquedaConStock(coches, sinQuema, '8641').accion, 'abrir-stock');
    const r = resolverBusquedaConStock(coches, sinQuema, '950');
    assert.equal(r.accion, 'abrir');
    assert.equal(r.vehiculo.id, 9);
  });
});

describe('mmSugerido', () => {
  const h = [
    { marca: 'MICHELIN', modelo: 'X Multi Z', profundidad_inicial_mm: '16.5' }, { marca: 'Michelin', modelo: 'X Multi Z', profundidad_inicial_mm: 15 },
    { marca: 'Fate', modelo: null, profundidad_inicial_mm: 14 },
  ];
  test('la última cargada para la misma marca y modelo, sin distinguir mayúsculas ni espacios', () => {
    assert.equal(mmSugerido(h, 'michelin', 'x multi-z'), 16.5);
    assert.equal(mmSugerido(h, 'Fate', ''), 14);
  });
  test('otro modelo, sin marca o sin historial: sin sugerencia', () => {
    assert.equal(mmSugerido(h, 'Michelin', ''), null);
    assert.equal(mmSugerido(h, '', 'X Multi Z'), null);
    assert.equal(mmSugerido(null, 'Fate', ''), null);
  });
});
