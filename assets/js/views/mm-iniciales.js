// Profundidad inicial del neumático nuevo en «Cambiar» y «Montar»: se completa sola con la última cargada para la misma
// marca y modelo, así el operario no la escribe dos veces. Lo escrito a mano nunca se pisa.
import { db } from '../core/supabase.js';
import { mmSugerido } from '../domain/stock-cubiertas.js';
import { claveBusqueda } from '../domain/vehiculo-busqueda.js';
import { comaDecimal } from '../domain/formato.js';

const $ = id => document.getElementById(id);

// Del más reciente al más antiguo; sin recauchutados (vida 0). Si la lectura falla no hay sugerencia y el campo se escribe a mano.
export async function cargarHistorialMm(clienteId) {
  const r = await db.from('neumaticos').select('marca,modelo,profundidad_inicial_mm').eq('cliente_id', clienteId).eq('vida', 0)
    .not('profundidad_inicial_mm', 'is', null).order('id', { ascending: false }).limit(500);
  return r.error ? [] : (r.data || []);
}

// Un controlador por formulario. `sugerir` se llama en cada cambio; solo actúa si cambió la marca, el modelo o si es recauchutado.
export function campoMm(id) {
  let clave = null, puesto = '';
  return {
    // `conservar`: la siguiente posición de una carga manual suele ser del mismo lote y mantiene el valor.
    limpiar(conservar = false) { clave = null; if (!conservar) { puesto = ''; $(id).value = ''; } },
    sugerir({ historial, marca, modelo, recauchutado = false }) {
      const nueva = [claveBusqueda(marca), claveBusqueda(modelo), recauchutado].join('|');
      if (nueva === clave) return;
      clave = nueva;
      const el = $(id);
      if (el.value.trim() !== '' && el.value !== puesto) return;
      const mm = recauchutado ? null : mmSugerido(historial, marca, modelo);
      puesto = mm === null ? '' : comaDecimal(mm);
      el.value = puesto;
    },
  };
}
