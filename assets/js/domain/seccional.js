// Dominio: filtrado por sucursal (sucursal) del perfil global. Funciones PURAS (sin DOM ni supabase) para node:test.
// La seguridad la da la RLS (un perfil de sucursal solo recibe sus filas); esto solo acota lo ya visible
// cuando un perfil GLOBAL elige una sucursal en el selector.

import { estadoContable } from './auxilio.js';

const num = v => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v))) ? null : Number(v);

// Set de ids de vehículo de una sucursal ('' = todas => null, sin filtro). vehs: [{id, sucursal_id}].
export function idsVehiculosDeSucursal(vehs, sucursalId) {
  if (sucursalId === '' || sucursalId === null || sucursalId === undefined) return null;
  const want = String(sucursalId);
  return new Set((vehs || []).filter(v => v.sucursal_id !== null && v.sucursal_id !== undefined && String(v.sucursal_id) === want)
    .map(v => String(v.id)));
}

// Filtra filas que traen vehiculo_id (v_estado_neumaticos, v_alertas...). ids null => sin filtro.
export function filtrarPorVehiculos(rows, ids, key = 'vehiculo_id') {
  if (!ids) return rows || [];
  return (rows || []).filter(r => ids.has(String(r[key])));
}

// Equivalente de una fila de v_resumen_flota_cliente para un subconjunto (una sucursal), calculada en cliente.
export function resumenDesdeFilas(estadoRows, alertas, { clienteId = null, nombre = '', nVehiculos = null } = {}) {
  const rows = estadoRows || [];
  const cnt = e => rows.filter(r => estadoContable(r) === e).length;
  const sev = s => (alertas || []).filter(a => num(a.severidad) === s).length;
  let ultima = null;
  for (const r of rows) if (r.ultima_medicion_at && (!ultima || r.ultima_medicion_at > ultima)) ultima = r.ultima_medicion_at;
  return {
    cliente_id: clienteId,
    nombre,
    n_vehiculos_activos: nVehiculos ?? new Set(rows.map(r => r.vehiculo_id)).size,
    n_neumaticos_con_datos: rows.filter(r => r.estado !== 'desconocido').length,
    n_ok: cnt('nuevo'),
    n_bajo: cnt('poco_desgaste'),
    n_mayor_desgaste: cnt('mayor_desgaste'),
    n_critico: cnt('desgaste_limite'),
    n_sin_datos: cnt('desconocido'),
    n_alertas_sev1: sev(1),
    n_alertas_sev2: sev(2),
    n_alertas_sev3: sev(3),
    ultima_medicion_at: ultima,
  };
}

// ¿Debe mostrarse el selector? Solo a un perfil global con al menos una sucursal.
export function mostrarSelector({ esSeccional, sucursales }) {
  return !esSeccional && (sucursales || []).length > 0;
}

// Vistas que de verdad filtran por la sucursal elegida en la barra superior (cada una usa filtrarConsulta/filtrarFilas).
// Fuera de ellas el selector no hace nada, así que no se muestra: Stock tiene su propio filtro de ubicación; Recauchutado,
// Sucursales y Empresa no filtran; el detalle de un vehículo es de un solo vehículo. `calidad` cuelga de Inicio. Flota,
// Mediciones y Dispositivos también filtran, pero son de administración y el selector solo existe para clientes.
export const VISTAS_CON_SELECTOR = ['inicio', 'vehiculos', 'alertas', 'reportes', 'calidad', 'flota', 'mediciones', 'dispositivos', 'trabajos', 'inspecciones', 'inspeccionados'];
export const selectorEnVista = vista => VISTAS_CON_SELECTOR.includes(vista);
// La sucursal elegida solo filtra donde el selector se ve. Fuera de esas vistas (detalle de un vehículo, Stock, la búsqueda
// de la barra desde ellas) un filtro invisible dejaría sin resultados a una búsqueda sin dar ninguna pista del motivo.
export const seleccionAplica = (vista, seleccion) => !!seleccion && selectorEnVista(vista);

// Estado vacío con una sucursal elegida: nombra la sucursal y dice qué hacer (docs/14 §1: qué pasó y qué hacer). `nombre` vacío = sin filtro.
export const AYUDA_TODAS_SUCURSALES = 'Elegir «Todas las sucursales» para ver el resto.';
export const enSucursal = (texto, nombre) => (nombre ? `${texto} en ${nombre}` : texto);

// Traduce errores de la base al ABM de sucursales (mensajes en español para el admin).
export function mensajeErrorSeccional(err) {
  const code = err && err.code;
  if (code === '23505') return 'Ya existe una sucursal con ese nombre en este cliente';
  if (code === '23503') return 'No se puede: la sucursal tiene vehículos, dispositivos o usuarios asociados. Reasignarlos antes';
  if (code === '23514') return 'Nombre de sucursal inválido (1 a 100 caracteres)';
  if (code === '42501') return 'Sin permiso para gestionar sucursales';
  return 'No se pudo completar la operación';
}

export function validarNombreSeccional(nombre) {
  const n = String(nombre ?? '').trim();
  if (!n) return { ok: false, error: 'Falta el nombre de la sucursal' };
  if (n.length > 100) return { ok: false, error: 'El nombre no puede superar 100 caracteres' };
  return { ok: true, valor: n };
}

// Mensaje de la función crear-usuario-seccional.
export function mensajeErrorCrearUsuario(status, serverMsg) {
  if (status === 409) return 'Ya existe un usuario con ese email';
  if (status === 401 || status === 403) return 'Sin permiso para crear usuarios';
  if (status === 404) return 'El cliente o la sucursal ya no existe';
  if (status === 400 && serverMsg) return String(serverMsg);
  return 'No se pudo crear el usuario';
}

export function cuerpoCrearUsuario({ clienteId, sucursalId, email, password }) {
  const body = { cliente_id: Number(clienteId), email: String(email || '').trim() };
  if (sucursalId !== '' && sucursalId !== null && sucursalId !== undefined) body.sucursal_id = Number(sucursalId);
  if (password) body.password = password;
  return body;
}
