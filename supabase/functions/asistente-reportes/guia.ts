// Guía de la plataforma que responde `ayuda_plataforma` (docs/24 §5): reglas de negocio y cómo hacer las tareas. Se
// versiona acá; un cambio de pantalla o de regla se refleja en este archivo en el mismo PR.

export const GUIA: Record<string, string[]> = {
  desgaste: [
    'El desgaste y las alertas usan la huella mínima de las tres medidas de un neumático.',
    'Retiro a 3 mm. En el eje de dirección, «Pasar atrás» a 8 mm o menos y «Pasar atrás ya» bajo 6 mm.',
    'Estados: nuevo, poco desgaste, mayor desgaste y desgaste límite, según los umbrales que configura cada empresa.',
    'La proyección de semanas hasta el retiro usa la tasa de desgaste de las mediciones; sin mediciones suficientes no se estima.',
  ],
  mediciones: [
    'Las mediciones llegan desde la app móvil con el calibre.',
    'Se recomienda medir cada mes. «Sin medir» indica que pasaron más días que los configurados (30 por defecto) o que el neumático nunca se midió.',
    'Una medición dudosa queda marcada como sospechosa; desde el detalle del vehículo se puede corregir, invalidar o revalidar.',
    'Las mediciones invalidadas no cuentan en ningún reporte.',
  ],
  montaje: [
    'El montaje se hace desde Vehículos: abrir el vehículo, elegir una posición vacía y el neumático del stock.',
    'Desde el detalle del vehículo se desmonta, rota o cambia un neumático, y se registra el odómetro.',
    'El auxilio es la posición 99 y no genera alertas.',
    'La distribución de ejes del vehículo (4x2, 6x2, 6x4, 8x2 u 8x4) define cuántas ruedas se esperan.',
  ],
  stock: [
    'Stock muestra los neumáticos guardados, en reparación y dados de baja. El alta puede ser de uno o de varios por lote.',
    'Solo el perfil global de la empresa gestiona el stock.',
  ],
  recauchutado: [
    'El recauchutado se envía desde Stock, se dictamina (apto o rechazado) y se recibe: el neumático suma una vida.',
  ],
  bajas: [
    'La baja de un neumático es definitiva y exige un motivo del catálogo.',
    'El análisis de rendimiento usa los neumáticos dados de baja.',
  ],
  costos: [
    'Los costos y el costo por km los ven el equipo Neumet y el perfil global; el perfil de sucursal no.',
    'El costo por km de un grupo es ponderado: suma de costos sobre suma de km. Con menos de 5 neumáticos se informa «muestra baja».',
    'Los montos en monedas distintas no se suman.',
    'El ahorro por recauchutado necesita el precio de referencia de un neumático nuevo, que fija el perfil global en Reportes.',
  ],
  alertas: [
    'Alertas por desgaste límite, dirección, desgaste irregular o lateral, primera rotación y km por mm.',
    'Solo el desgaste límite es crítico (rojo); el resto es de atención (amarillo).',
    'Una alerta se puede reconocer, silenciar o resolver desde Alertas.',
  ],
  memoria: [
    'El asistente guarda preferencias, vocabulario, criterios y reportes favoritos de la empresa, y avisa cuando lo hace.',
    'En «Memoria del asistente» se puede ver, editar, borrar y restaurar cada entrada. Es común a toda la empresa.',
    'La memoria no guarda precios, datos personales ni claves.',
  ],
};
