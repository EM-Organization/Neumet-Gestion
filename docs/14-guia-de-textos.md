# 14 · Guía de textos y de simplicidad del panel

> **Prioridad** (decisión del dueño, 2026-12-29): si esta guía contradice la skill `unslop-ui`, manda la skill, y el PR que aplica el punto actualiza esta guía. Ver `CLAUDE.md`.

Reglas para todo texto visible: títulos, botones, estados vacíos, placeholders, avisos (toasts), diálogos y tooltips (secciones 1 a 4), y principio de simplicidad para el operario que rige toda decisión de UX/UI (sección 5). Complementa el apartado de copy de `docs/13-checklist-revision-prs.md`.

## 1. Reglas

1. Tono profesional y neutro. Sin humor, exclamaciones, emojis ni diminutivos.
2. Frases cortas. Si un texto no ayuda a decidir o a actuar, se elimina.
3. Nada que explique lo evidente (un título «Vehículos» no necesita el subtítulo «Lista de vehículos»).
4. **Forma de dirigirse al usuario**: el panel no usa segunda persona (ni «vos» ni «tú» ni «usted»). Las instrucciones van en infinitivo («Elegir posición», «Completar los datos») y los estados en forma nominal o impersonal («Sin mediciones registradas», «Sin permiso para editar umbrales»). Así el tono es el mismo en todas las pantallas y no depende del país del usuario.
5. Los errores dicen qué falta o qué pasó y, si existe, qué hacer, en una frase: «Falta el nombre o el cliente», «No se pudo guardar. Reintentar».
6. Los estados vacíos dicen qué pasa y, si hay una acción posible, la ofrecen: «Sin vehículos registrados», «Ningún vehículo coincide. Revisar la matrícula o el número de coche.»
7. El estado nunca se comunica solo con color: siempre hay texto y símbolo. El rojo se reserva a neumáticos en desgaste límite.
8. Puntos suspensivos con el carácter «…» (no tres puntos) en estados de carga.
9. Fechas siempre `dd/mm/aaaa` (con hora, `dd/mm/aaaa, hh:mm`), con `fmtFecha` y `fmtFechaHora` de `domain/formato.js`.
10. Los comentarios del código explican el porqué, no narran lo obvio; sin tono informal.

Formularios y diálogos:

- Obligatoriedad: solo se marca «(opcional)» en la etiqueta; sin asteriscos ni «(obligatorio)».
- Botones con verbo y objeto («Registrar costo», «Guardar cambios»), no «Guardar», «Aceptar» o «Enviar» a secas.
- Un error se muestra una vez: si el diálogo queda abierto, va dentro del diálogo y no se repite en un aviso.

## 2. Ejemplos antes y después

| Antes | Después |
|---|---|
| Hola, Transportes Alfa | Inicio (con el nombre del cliente en el subtítulo) |
| Bienvenido / Iniciá sesión para continuar | Acceso (sin subtítulo: el botón ya dice «Iniciar sesión») |
| Todavía no hay vehículos. Cuando se registren vehículos van a aparecer acá. | Sin vehículos registrados |
| Revisá la matrícula o el número de coche. | Revisar la matrícula o el número de coche. |
| Elegí la posición… | Elegir posición… |
| Tocá una rueda del diagrama para ver su estado, sus mediciones y sus alertas. | Elegir una rueda del diagrama para ver su estado, mediciones y alertas. |
| Completá nombre y cliente | Falta el nombre o el cliente |
| No tenés permiso para cambiar neumáticos de este vehículo | Sin permiso para cambiar neumáticos de este vehículo |
| Revisá tu conexión e intentá de nuevo. | Revisar la conexión y reintentar. |
| No pudimos cargar los datos | No se pudieron cargar los datos |
| Creá tu primer cliente con el botón de arriba | Usar «Nuevo cliente» para crear el primero |
| Probá con otro término o filtro | Cambiar la búsqueda o el filtro |
| Guardá estas credenciales ahora: no se volverán a mostrar. | Guardar estas credenciales: no se vuelven a mostrar. |
| Vehículos que más urgen / Por debajo del límite: conviene cambiarlos. | Requieren atención (una frase de causa por vehículo) |
| Placeholder «Ej: Unidad 07» | Placeholder «Unidad 07» |

## 3. Términos

| Usar | No usar |
|---|---|
| neumático (montado, en stock o en general; un solo nombre en toda la interfaz) | cubierta, goma, llanta |
| posición, con nombre en las listas («Delantera izquierda», «Eje 2 derecha exterior») y mini vehículo; el número de posición solo en el diagrama del detalle y en el taller | lugar; «P1, P2…» en listas |
| ubicación (solo en Stock: la sucursal donde está el neumático, o «Sin sucursal») | ubicación para una rueda de un vehículo (ahí se dice posición) |
| Nuevo, Usado, Reparado, Recauchutado (condición de la banda; Nuevo pasa solo a Usado al primer montaje) | reencauche, reencauchado, retread, «de segunda» |
| interno / centro / externo (huellas de la banda) | izquierda / derecha, borde |
| sucursal | seccional, filial (en la interfaz) |
| matrícula | patente (en la interfaz; la columna de la base se llama `patente`) |
| número de coche | número interno, nº de unidad, nombre del vehículo |
| número de quema | número de serie, código de quema |
| km que ya traía el neumático | km de fábrica, km iniciales |
| Km recorridos (km en vehículos: tramos cerrados más el tramo actual); Km totales (km previos más recorridos); «Sin dato» cuando faltan odómetros | 0 km cuando el dato no existe; «km estimados» sin motivo |
| Estimado: faltan lecturas de odómetro; Estimado: hay lecturas de odómetro decrecientes; Sin dato: faltan lecturas de odómetro (notas de confiabilidad, siempre en texto) | tono de alarma o color como único indicador |
| Costo; Costo por km; Registrar costo; Muestra baja (menos de 5 neumáticos); «Comparar marcas sin ajustar por eje, carga y época puede engañar.»; «Sin costos registrados»; Monedas mixtas | gasto, precio por kilómetro, «CPK» en la interfaz |
| vehículo | camión, unidad (el vehículo se identifica por «Coche 106») |
| medición | lectura |
| correo | email, mail |
| reporte (pantalla y archivo que se imprime); informe solo para la respuesta descargable del asistente | «informe» y «reporte» en una misma tarjeta |
| dispositivo, medidor | sensor, calibre |
| **Símbolos de estado** (`ESTADOS.<id>.simbolo`, siempre con el texto): ✓ Buen estado, ▲ Poco desgaste, ◆ Mayor desgaste (naranja), × Desgaste límite (rojo, lo crítico) | un mismo símbolo en dos estados (× es solo de Desgaste límite; ◆ es solo de Mayor desgaste; ◎ es solo de la alerta «Revisar») |
| **Vocabulario único de estado** (se toma de `domain/estado-desgaste.js`, nunca se duplica): Buen estado, Poco desgaste, Mayor desgaste, Desgaste límite, Sin datos; y dos banderas independientes: «Desgaste acelerado» (solo velocidad) y «Desgaste irregular» (diferencia entre las huellas de una medición) | «Nuevo» ni «Desconocido» como estado, «Desgaste mayor al normal», rojo, amarillo, verde. «Buen estado o poco desgaste» nombra la suma de los dos primeros (no «en buen estado» a secas) |
| Requieren atención | Urgentes, en problemas |
| × Cambiar (alerta roja, neumático en desgaste límite); ◎ Revisar (alerta amarilla: pide mirar, no cambiar); Pasar atrás y Pasar atrás ya (dirección, con los umbrales de cada empresa); Abierta, Reconocida, Silenciada; Reconocer, Silenciar 7 días, Resolver; «Umbral de desgaste límite» (mm) | alarma, incidente, ticket, «cerrar»; ▲ o ◆ como símbolo de una alerta (▲ es «Poco desgaste», ◆ es «Mayor desgaste»); rojo en una alerta amarilla; «Retirar» o «Cambiar» en dirección |
| Próximos cambios | Pronósticos, predicciones |
| Montar neumático (poner uno en una posición vacía), Cargar neumáticos (montar varios en un vehículo sin ellos), Retirar neumático (sin reemplazo) | Colocar, instalar, sacar |
| posición vacía (rueda punteada: sin neumático montado) | rueda libre, hueco; no confundir con «sin datos» (neumático montado sin mediciones) |
| medición con observaciones, En revisión, Invalidar, Marcar como válida | medición rara, errónea, borrar medición |
| Cambiar neumático (acción del taller) | Reemplazar, sustituir |
| Rotar | Permutar, intercambiar |
| Primera rotación (el primer cambio de posición de un neumático nuevo; «Primera rotación a 20.000 km» con el umbral de la empresa) | swap, «Swap» |
| Margen para cerrar la alerta (sobre el umbral de retiro, de 0 a 3 mm) | histéresis |

El buscador de la barra superior y el de Inicio usan el texto «Matrícula, coche o quema» (la quema abre el vehículo donde está montado el neumático o, si es un neumático en stock, la pantalla Stock filtrada por esa quema). El filtro de la lista de Vehículos usa «Matrícula o número de coche».

El campo `vehiculos.nombre` se presenta siempre como «Número de coche»: «Coche 106» cuando el nombre son solo dígitos; los nombres anteriores con texto se muestran tal cual.

## 3 bis. Criterio de «recauchutado» frente a «reencauche»

En la interfaz nueva se usa **recauchutado** (la condición «Recauchutado» y el destino «Recauchutado» al cambiar un neumático). Se alinearon solo los textos visibles donde el cambio es trivial y seguro: el destino del cambio de neumático, la etiqueta del tipo de evento, el mensaje de vida máxima («3 recauchutados») y la línea «recauchutado N» del panel de la rueda. **No** se cambian: los identificadores de código y de base de datos (`reencauche` como tipo de evento y destino de la RPC, `vida`), los comentarios históricos, ni los documentos de análisis (`docs/09`, `docs/15`, `docs/16`), que describen el dominio con ese término. Un texto nuevo usa siempre «recauchutado».

## 4. Revisión

El revisor busca en el diff: segunda persona («-á», «-és» en imperativos y «tu/tus»), exclamaciones, emojis, «Todavía», «acá», tres puntos en lugar de «…», placeholders con «Ej:» y comentarios que repiten el código. Un PR que añade un texto nuevo lo hace según esta guía.

## 5. Simplicidad para el operario

**El panel se usa solo en escritorio** (decisión del usuario, 2026-11-27): se diseña y se revisa a 1280x720. No se invierte en móvil, pero no se rompe lo que ya funciona ni sus pruebas.

Decisión del 2026-11-13, confirmada con un cliente: el operario tiene pocos conocimientos de tecnología. La plataforma debe ser intuitiva, con flujos claros, pocos clics y «enter», sin pasos innecesarios ni confusos. Este principio rige cada decisión de UX/UI y se revisa en cada PR que toca la interfaz (casilla en `docs/13`). Reglas verificables:

1. **Un camino principal por pantalla**: una sola acción primaria, visible sin desplazarse, con el botón primario claramente distinguible. Las acciones secundarias no compiten con ella.
2. **Clics contados**: las tareas frecuentes (medir, cambiar, rotar, montar neumáticos) tienen un máximo de clics declarado en el PR. La referencia es el conteo de la auditoría pendiente (`docs/10`, Pendientes) y, mientras no exista, el conteo que declara el propio PR sobre `main`. Un cambio no puede aumentarlo sin justificarlo.
3. **Teclado**: en un formulario, «Enter» envía; el foco empieza en el primer campo útil y el orden de tabulación sigue el orden de lectura.
4. **Valores por defecto sensatos**: lo que casi siempre es igual viene completado (fecha de hoy, posición o vehículo en contexto). El operario corrige, no escribe desde cero. Ningún dato medido (odómetro, profundidades) se precompleta con un valor anterior: el último odómetro conocido puede mostrarse como referencia, pero el campo queda vacío hasta que el operario ingresa la lectura del día (dato no medido es nulo, nunca cero; `docs/16`, principio 5).
5. **Sin confirmaciones redundantes**: se confirma solo lo destructivo o irreversible. Lo reversible se hace y se ofrece deshacer cuando exista.
6. **Sin pasos ni campos que el sistema pueda deducir**: no se pide un dato que ya está en el contexto (salvo los datos medidos, regla 4), y los campos opcionales no estorban el camino principal.
7. **Lenguaje llano**: mensajes y etiquetas sin jerga técnica ni códigos internos; el error dice qué pasó y qué hacer (regla 5 de la sección 1).
8. **Una pantalla, una tarea**: no se exige entender la estructura de datos (tablas, vidas, eventos) para completar una tarea.
9. **Acción principal a la vista**: la acción principal de cada pantalla se ve a 1280x720 sin desplazarse.
10. **Como máximo 5 columnas por tabla**; el resto va al detalle o a «Más».
11. **Una acción visible por fila**; las demás van en «Más».
12. **Cada dato una sola vez por pantalla**, y los contadores en cero se ocultan.
13. **Panel del detalle de vehículo, excepción del 2026-11-28 (decisión del dueño)**: todo el detalle del neumático va a la vista, ordenado en tarjetas de un solo tema, sin «Ver más» ni desplazamiento interno (docs/21 §6). En el resto de los paneles sigue valiendo: como máximo 5 bloques abiertos; el resto va en «Ver más».
14. **Sin códigos internos ni jerga**: nada de códigos como RN-xx ni nombres de columnas; sin «swap» ni «histéresis» (ver §3).
15. **Las acciones destructivas van separadas de la acción principal.** En el detalle de vehículo, «Eliminar vehículo» queda en la cabecera (sin menú «Más»), la última, aparte y con confirmación (decisión del 2026-11-28).

## 6. Tipografía

Decisión del dueño del 2026-11-28: una sola tipografía, tres tamaños y dos grosores en toda la plataforma. El 2026-12-29 la familia pasó de Inter a **IBM Plex Sans** (skill `unslop-ui`, punto 13): es una letra de origen técnico, distingue I, l y 1 en matrículas y códigos de quema, tiene cifras de ancho fijo y ocupa algo menos de ancho que Inter.

| Regla | Valor |
|---|---|
| Familia | **IBM Plex Sans**, también en títulos, matrículas, números de coche, códigos y gráficos. Sin segunda tipografía |
| Tamaños | **20 px** (`--t-titulo`): títulos y cifras destacadas. **16 px** (`--t-texto`): texto, tablas, botones y formularios. **13 px** (`--t-nota`): etiquetas, chips y notas |
| Grosores | **400** (normal) y **700** (negrita) |

- La jerarquía se da con tamaño, grosor y color. Las cifras usan ancho tabular.
- Los tamaños y la familia salen de las variables de `assets/css/tokens.css`; en SVG se escriben los mismos valores.
- Alcance: panel, textos de los gráficos, informes imprimibles e islas de `src/`. El logo no cambia.
- La landing pública (`index.html` de la raíz) usa la misma familia y los mismos grosores, con tamaños propios para titulares (32 y 48 px).
- Sin mayúsculas forzadas ni letras espaciadas en etiquetas y encabezados de tabla.
- Excepciones: el informe descargado del asistente, que no puede cargar fuentes externas y cae en la tipografía del sistema si el equipo no tiene IBM Plex Sans; y los diagramas SVG que se escalan con la pantalla, donde el tamaño declarado es el nominal.
- `tests/unit/tipografia.test.mjs` falla ante otra familia, tamaño o grosor.
