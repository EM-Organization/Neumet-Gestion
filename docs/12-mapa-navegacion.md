# 12 · Mapa de navegación del panel

Qué ve cada rol, a dónde lleva cada elemento y qué se puede hacer en cada pantalla. Está sacado del código (`adminpanel/index.html`, `assets/js/core/nav.js`, `assets/js/core/buscador.js`, `assets/js/views/`). Si algo no coincide con lo que se ve en el panel, el código manda: corregir este documento.

**Fuente de verdad del menú.** Este mapa (en especial la sección 4, «Tabla de destinos del menú») es la fuente de verdad de qué ítems tiene el menú, a dónde lleva cada uno y dónde se busca cada tarea. Un PR que agrega, mueve, renombra o duplica un ítem o una pestaña actualiza este mapa en el mismo PR, y el revisor lo comprueba con la pregunta fija de [docs/13](13-checklist-revision-prs.md) sección 3. Una tarea frecuente no se ofrece en dos lugares sin justificarlo aquí.

## 1. Cambios respecto al mapa anterior

| Problema detectado | Resolución |
|---|---|
| Inicio no orientaba y mostraba casi todo en rojo | Inicio es un panel de decisión: buscador, proporciones de la flota, vehículos que requieren atención, próximos cambios. El rojo queda solo como punto o chip de neumáticos en desgaste límite |
| El buscador solo existía dentro de Vehículos | Buscador en la barra superior de todas las pantallas (atajo `/`). En Vehículos lo reemplaza el buscador propio de la lista; Inicio usa el de la barra superior |
| Stock era una pestaña escondida en Vehículos | Pestaña **Stock** del ítem **Neumáticos** del menú. El administrador de empresa agrega y gestiona sus propias cubiertas (una por una, con quema, condición y sucursal); los lotes anteriores quedan como bloque de solo lectura |
| «Estado de la flota» duplicaba a Inicio para el cliente | El cliente no la ve: su equivalente es **Vehículos**, ordenado por urgencia con el estado de cada uno. El administrador la conserva en Administración como vista entre clientes |
| Clientes y Ficha de cliente eran dos entradas | Una sola entrada, **Clientes**. El nombre de un cliente abre su ficha, con «Volver a Clientes» y migas «Clientes › Nombre» |
| Vehículos mencionados sin enlace al detalle | Todo vehículo de Inicio, Alertas, Estado de la flota y Reportes abre el detalle |
| Dispositivos no aporta al cliente (no gestiona hardware) | La vista es solo de administración: sin ítem de menú para el cliente y el router la rechaza (`registerView(..., { soloAdmin: true })`: `switchView` devuelve a Inicio al cliente que la pida por menú, enlace o acción). El estado de sus equipos queda en Inicio como dato, sin enlace |
| Inicio no mostraba qué se midió últimamente | Bloque «Últimas mediciones»: los 8 vehículos medidos más recientemente, una fila por vehículo con su peor cambio frente a la medición anterior |
| Inicio mostraba las posiciones como «P1, P2…», sin significado a la vista | Mini vehículo (SVG liviano, vista desde arriba) con las ruedas coloreadas por desgaste y la rueda en cuestión resaltada, más el nombre de la posición en texto («Delantera izquierda», «Eje 2 derecha exterior»; convención en `assets/js/domain/posicion.js`). Se usa en Requieren atención, Próximos cambios, Últimas mediciones, Alertas y la tabla de km del ciclo de vida |
| El buscador de Inicio ocupaba media pantalla antes que las decisiones, y el resumen de proporciones iba antes de ellas | Inicio no tiene buscador propio: usa el de la barra superior. Requieren atención va a todo el ancho; el resumen «N de M neumáticos en buen estado o con poco desgaste» va en dos columnas junto a Próximos cambios, y las cifras que valen 0 no se dibujan |
| Migas y menú activo incoherentes | `registerView(..., { menu })` define qué ítem queda resaltado; las migas muestran «Padre › Actual». Las dos pestañas de Neumáticos llevan la misma miga («Neumáticos › Stock» / «Neumáticos › Recauchutado») y sin título repetido bajo las pestañas; el detalle de vehículo lleva miga dinámica a su origen («Vehículos › Coche NNN», «Alertas › Coche NNN», «Inicio › Coche NNN», «Estado de la flota › Coche NNN») |
| El selector «Sucursal» de la barra superior aparecía en todas las vistas aunque no filtrara | Solo se muestra donde filtra (`selectorEnVista` en `domain/seccional.js`: Inicio, Vehículos, Alertas, Reportes, calidad, flota, mediciones y dispositivos); Stock lo toma como valor inicial de su filtro de sucursal (también «Todas»: quita el filtro que traía). **La sucursal elegida filtra solo donde el selector se ve** (`seleccionAplica` en `domain/seccional.js`): en el detalle de un vehículo, en Stock y en la búsqueda de la barra desde ellos la selección se ignora, de modo que buscar un camión de otra sucursal lo encuentra y la referencia de tasas del detalle usa toda la flota. Se eligió ignorarla y no mostrar un indicador para no sumar elementos a la pantalla. En 390 px baja a su propia fila a todo el ancho |

## 2. Rol cliente (gomero / gestor de flota)

Nomenclatura (plan de [docs/17](17-plan-roles-admin.md), F10 en curso): el perfil global es el «Administrador de empresa» y el perfil de sucursal el «Usuario de sucursal»; la base conserva los valores `cliente` y `admin`. Esta sección usa ambos nombres: «perfil global» equivale a «administrador de empresa».

Menú lateral: **Inicio · Trabajos (solo roles de la empresa; pestañas Esta semana, Inspecciones y Del mes) · Vehículos · Neumáticos · Alertas · Reportes**. «Neumáticos» agrupa dos pestañas, **Stock** y **Recauchutado** (esta última solo para el administrador de empresa y el equipo Neumet, este en solo lectura). El administrador de empresa ve además **Sucursales** dentro de la sección **Empresa** (con Usuarios y Umbrales). En Umbrales, además de los valores de desgaste, está la **Caída brusca desde (mm)** (baja de la huella mínima entre dos mediciones que deja la nueva como sospechosa; entre 0 y 30, un decimal) y la tarjeta **Moneda de los costos** (con la que se precargan los costos y las aceptaciones de recauchutado; los costos ya cargados no cambian); el perfil de sucursal y el equipo Neumet no la ven. Con perfil global aparece además el selector **Sucursal** (Todas / Montevideo / Salto…) que filtra todas las pantallas; un perfil de sucursal no lo ve porque la base ya le limita los datos.

```mermaid
flowchart TD
  L[Login] --> I[Inicio]
  M[Menú lateral] --> I
  M --> V[Vehículos]
  M --> A[Alertas]
  M --> N[Neumáticos]
  N --> S[Pestaña Stock]
  N -->|solo administrador de empresa| RC[Pestaña Recauchutado]
  S -->|administrador de empresa: agregar, editar, cambiar sucursal, enviar a recauchutar, eliminar| SC[Cubierta: formulario o traslado]
  M --> R[Reportes]
  M -->|Empresa: solo administrador de empresa| SU[Sucursales]
  SU -->|crear, renombrar, eliminar| SU
  SU -->|mover vehículo, sin confirmación y con aviso| SU
  V -->|solo administrador de empresa: Agregar vehículo| VA[Diálogo Agregar vehículo]
  B[Buscador de la barra superior - tecla /] -->|matrícula, número de coche o quema| VD[Detalle de vehículo]
  B -->|quema de una cubierta en stock| S
  I -->|Fila de Requieren atención| VD
  I -->|Fila de Próximos cambios| VD
  I -->|Fila de Últimas mediciones| VD
  I -->|Ver alertas abiertas| A
  V -->|buscador de la lista| VD
  V -->|fila de vehículo| VD
  A -->|Ver vehículo| VD
  R -->|Ver vehículo| VD
  VD -->|Miga al origen| ORIGEN[Pantalla de origen]
  VD -->|click en una rueda| PR[Panel de la rueda]
  PR --> CN[Cambiar neumático]
  PR --> RO[Rotar con otra posición, sin confirmar]
  VD -->|solo administrador de empresa| OD[Odómetro y ciclo de vida]
  R -->|CSV / versión imprimible| X[Descarga]
```

Orden de Inicio (de arriba abajo): Requieren atención (todo el ancho) · aviso de revisión · Próximos cambios y resumen «N de M neumáticos en buen estado o con poco desgaste» (dos columnas en escritorio) · Últimas mediciones · Clientes con más urgencias (solo administración) · línea de dispositivos. Las cifras del resumen que valen 0 no se dibujan; si no hay neumáticos medidos, dice «Sin neumáticos medidos».

Cada fila de vehículo trae un mini vehículo y el nombre como enlace («Coche 106»); toda la fila abre el detalle y deja seleccionada la rueda señalada (`verVehiculo` acepta la posición como segundo argumento; si el vehículo no tiene datos de esa posición, abre sin selección). Las posiciones se nombran así: eje 1 «Delantera izquierda/derecha»; ejes siguientes «Eje N izquierda/derecha» y, si son duales, «exterior» o «interior» (la más cercana al chasis); posición 99 «Auxilio». En las listas compactas, más de tres posiciones se resumen como «N posiciones».

Inicio incluye una línea con los dispositivos activos y los que llevan días sin actividad (solo informativa en el cliente; sin enlace ni gestión).

### Últimas mediciones (Inicio)

Una visita es el conjunto de mediciones de un vehículo en el mismo día (hora de Montevideo). El bloque lista los 8 vehículos medidos más recientemente (de la sucursal elegida, si hay selector), una fila por vehículo con su número de coche, matrícula y fecha. La fila muestra su peor cambio: la posición, el estado de esa rueda y la diferencia de mm frente a su medición anterior (`idneumatico`), o «Sin medición previa» si ese neumático no tiene una. El peor cambio es el de peor estado; a igual estado, la mayor caída en mm; a igual caída, la primera posición. Si alguna rueda de la visita perdió más de 1 mm frente a su medición anterior, la fila agrega «Desgaste alto»: solo la marca si es la rueda del peor cambio, o «Desgaste alto en <posición> (−X mm)» si es otra; con varias, la de mayor caída y «y N ruedas más». La fila abre el detalle con la rueda del desgaste alto seleccionada (lo que solo este bloque revela; el peor estado ya está en Requieren atención) o, si no hay, con la del peor cambio. Los mm son promedios de la visita, no huellas: el bloque lleva «(informativo)» una sola vez, en el pie. El estado nunca se comunica solo con color: el nombre del estado y la diferencia van escritos. Los datos salen de la función `ultimas_mediciones` (migración `20261110020000_ultimas_mediciones.sql`, security invoker: la RLS decide qué ve cada rol). Si la función falla, solo ese bloque muestra el error.

### Dónde lleva cada click (cliente)

| Pantalla | Elemento | Destino | Menú resaltado |
|---|---|---|---|
| Barra superior (todas menos Vehículos, también Inicio) | Buscador: Enter con una coincidencia, o elegir un resultado | Detalle de vehículo | Vehículos |
| Barra superior (también Inicio) | Buscador con la quema de una cubierta que está en stock (resultado «Quema S-001 · En stock · …») | Stock filtrado por esa quema | Neumáticos (pestaña Stock) |
| Cambio de neumático | «Cubierta del stock» (opción por defecto si hay) o «Lote del stock»; destino «Almacenar» con la sucursal donde queda | Detalle del vehículo (se refresca) | Vehículos |
| Inicio | Clic en la fila o en el nombre del vehículo, en «Requieren atención» | Detalle de vehículo (rueda señalada seleccionada) | Vehículos |
| Inicio | Clic en la fila o en el nombre del vehículo, en «Próximos cambios» | Detalle de vehículo (rueda seleccionada) | Vehículos |
| Inicio | «Ver alertas abiertas (N)» | Alertas, con el filtro «Abiertas» | Alertas |
| Inicio | Clic en la fila o en el nombre del vehículo, en «Últimas mediciones» | Detalle de vehículo, con la rueda del desgaste alto (o, sin él, la del peor cambio) seleccionada | Vehículos |
| Alertas | Clic en la fila o en el nombre del vehículo | Detalle de vehículo (rueda de la alerta seleccionada); «Ver vehículo» también está en el menú «Más» | Vehículos |
| Vehículos | Fila de vehículo | Detalle de vehículo | Vehículos |
| Vehículos | «Agregar vehículo» (solo administrador de empresa) | Diálogo de alta (número, matrícula, **distribución de neumáticos obligatoria**, sucursal; «Otra distribución» pide además el tipo de ruedas); al guardar, la lista se recarga | Vehículos |
| Reportes | «Ver vehículo» (con un vehículo elegido) | Detalle de vehículo | Vehículos |
| Detalle | Miga «Origen › Coche NNN» | Pantalla desde la que se abrió (Inicio, Vehículos, Alertas, Estado de la flota, Reportes…) | La de esa pantalla |
| Detalle | URL `?vehiculo=ID&pos=N` | Enlace directo o recarga; se limpia al salir del detalle | Vehículos |
| Cualquiera | «Atrás» y «adelante» del navegador | Pantalla anterior o siguiente del panel; con una ventana abierta, la cierra sin cambiar de pantalla; en la primera pantalla, sale del panel | La de esa pantalla |
| Detalle | Rueda | Panel de la rueda (cambiar, rotar) | Vehículos |
| Sucursales | Alta, nombre, «Eliminar», selector de sucursal de cada vehículo. «Agregar vehículo» vive ahora en Vehículos | La misma pantalla (aviso y recarga) | Sucursales |

| Pantalla | Para qué sirve | Qué puede hacer el cliente |
|---|---|---|
| Inicio | Ver el estado de la flota, qué requiere atención y cómo cambió el desgaste en las últimas visitas | Buscar un vehículo, abrir uno de las listas, ir a Alertas |
| Vehículos | Encontrar un camión | Buscar por matrícula o número de coche, abrir el detalle |
| Detalle de vehículo | Ver el estado de cada rueda | Elegir una rueda, ver mediciones y gráfico, cambiar neumático, rotar, registrar odómetro |
| Alertas | Lista de problemas activos | Abre con las abiertas. Cuatro columnas: vehículo y posición, problema (chip con su texto y el dato del desgaste), abierta (hace cuánto) y acciones: «Reconocer» (solo en abiertas no silenciadas) y «Más». Los filtros quedan en la dirección y sobreviven a la recarga, igual que en Estado de la flota, Inspecciones y Del mes; la matrícula buscada no se escribe en la dirección. Los chips Todas, Abiertas, Reconocidas y Silenciadas cambian el filtro con un clic. Clic en la fila abre la ficha. El menú «Más» tiene «Silenciar» o «Quitar silencio», «Resolver» y «Ver vehículo»; silenciar y resolver solo los ve la empresa, no el equipo Neumet. El umbral va en cada fila y el cierre automático se explica una vez, bajo la tabla. «Abierta» va en naranja con ●, el estado siempre en texto y símbolo |
| Neumáticos › Stock (administrador de empresa) | Cubiertas disponibles, su condición y dónde están | Buscar por quema, marca o modelo; filtrar por sucursal y condición; «Agregar cubiertas» da de alta un lote de una compra (datos comunes una vez; una fila por cubierta con su quema y DOT; Enter pasa de campo y, en el DOT, a una cubierta nueva); agregar, editar, cambiar sucursal, enviar a recauchutar (por fila, a la vista) y, en el menú «Más» de la fila, editar, cambiar sucursal y eliminar cubiertas que nunca se usaron. «Enviar a recauchutar» también está en la pestaña Recauchutado: se ofrece en los dos lugares a propósito, porque desde la fila de Stock la tarea baja de 4 clics a 2 (sin recorrer el menú ni elegir la cubierta de nuevo). Debajo, los lotes anteriores (solo lectura) |
| Neumáticos › Stock (usuario de sucursal) | No ve el stock | Pantalla vacía: el stock lo gestiona el administrador de empresa. Es la única pestaña que ve: Recauchutado no se le muestra y, si se intenta abrir, vuelve a Stock |
| Reportes | Preguntar sobre la flota y sacar informes | Asistente: una pregunta y Enter, o un reporte listo con 1 clic; informe descargable, CSV por tabla y memoria de la empresa. El administrador de empresa fija el precio de referencia de un neumático nuevo. Debajo, «Exportar datos»: Mediciones (CSV o imprimible) y Costo por km (solo quien ve costos) |
| Sucursales (solo administrador de empresa) | Organizar la flota por sucursal | Crear, renombrar y eliminar sucursales (solo vacías); mover un vehículo a otra sucursal o a «Sin sucursal» (la elección se aplica de inmediato, sin confirmación, y un aviso informa el resultado) |

## 3. Rol administrador (NEUMET)

> **Nomenclatura** ([docs/17](17-plan-roles-admin.md), F10 en curso): este rol es el «Equipo Neumet» (el valor `admin` de la base no cambia) y el cliente con perfil global (sección 2) es el «Administrador de empresa»; el perfil de sucursal es el «Usuario de sucursal». Dentro de una empresa el equipo Neumet solo mira (C2); esta sección describe lo que sigue pudiendo hacer.

Menú lateral: lo del cliente, **Dispositivos** (solo administración) y la sección **Administración**: Estado de la flota · Mediciones · Clientes · Balance · Uso.

```mermaid
flowchart TD
  M[Menú lateral] --> I[Inicio]
  M --> V[Vehículos]
  M --> A[Alertas]
  M --> N[Neumáticos]
  N --> S[Pestaña Stock]
  N -->|solo lectura| RC[Pestaña Recauchutado]
  M --> R[Reportes]
  M --> D[Dispositivos]
  M --> AD{Administración}
  AD --> F[Estado de la flota]
  AD --> ME[Mediciones]
  AD --> C[Clientes]
  AD --> B[Balance]
  B0[Buscador de la barra superior - tecla /] --> VD[Detalle de vehículo]
  I -->|fila de Requieren atención| VD
  I -->|Clientes con más urgencias| FI[Ficha de cliente]
  F -->|Ver vehículo| VD
  A -->|Ver vehículo| VD
  C -->|nombre del cliente| FI
  C -->|Nuevo cliente| CN[Alta de cliente]
  C -->|eliminar| BL[Baja lógica]
  FI -->|Volver a Clientes| C
  FI --> U[Umbrales de desgaste: solo lectura]
  FI --> SE[Sucursales, vehículos y usuarios: solo lectura; asigna dispositivos a sucursal]
  FI --> API[Cuenta de API]
  V -->|detalle| VD
  V -->|Odómetro y ciclo de vida| OD[Ciclo de vida: solo lectura]
  D -->|alta / editar / eliminar| DM[Formulario de dispositivo]
```

| Pantalla | Qué hace el administrador además | Menú resaltado |
|---|---|---|
| Vehículos | Filtro por cliente; ver detalle y ciclo de vida, ambos en solo lectura (sin alta, edición, baja ni acciones sobre neumáticos o costos) | Vehículos |
| Neumáticos › Stock | Filtro por cliente; cubiertas y lotes anteriores en solo lectura (sin alta ni edición) | Neumáticos |
| Neumáticos › Recauchutado | Procesos de recauchutado en solo lectura (sin acciones) | Neumáticos |
| Dispositivos | Alta, edición, eliminación y asignación a cliente | Dispositivos |
| Clientes | Alta (con invitación o contraseña), baja lógica; el nombre abre la ficha | Clientes |
| Ficha de cliente | Umbrales, sucursales y usuarios en solo lectura (crearlos es del administrador de empresa; Neumet solo asigna dispositivos a una sucursal); crear cuentas de API | Clientes |
| Estado de la flota | Resumen por vehículo con prioridades, filtrable por cliente; abre el detalle | Estado de la flota |
| Mediciones | Historial de mediciones por vehículo y dispositivo | Mediciones |
| Balance | Gastos y valor del inventario | Balance |
| Uso | Consumo mensual por cliente (llamadas API, vehículos, dispositivos, usuarios); solo meses cerrados, meses UTC | Uso |

Inicio para el administrador añade el bloque «Clientes con más urgencias» (solo los que tienen neumáticos o alertas críticas); cada fila abre la ficha del cliente.

## 4. Tabla de destinos del menú

| Ítem | Vista (`data-view`) | Vista que cuelga de él |
|---|---|---|
| Inicio | `inicio` | |
| Vehículos | `vehiculos` | `vehiculo-detalle` (con «Agregar vehículo» para el administrador de empresa) |
| Alertas | `alertas` | |
| Neumáticos | `stock` | `recauchutado` (segunda pestaña) |
| Reportes | `reportes` | Modal «Memoria del asistente» (`modal-memoria`) |
| Sucursales (Empresa, administrador de empresa) | `sucursales` | |
| Dispositivos (admin) | `dispositivos` | |
| Estado de la flota (admin) | `flota` | |
| Mediciones (admin) | `mediciones` | |
| Clientes (admin) | `clientes` | `ficha` |
| Balance (admin) | `balance` | |
| Uso (admin) | `uso` | |
| Mediciones a revisar (desde el aviso «Revisar» de Inicio; no está en el menú) | `calidad` | Modal «Corregir medición» (`modal-corregir`) |

Corregir una medición (vista `calidad`, perfil global): en Inicio, «Revisar»; en la lista, **Corregir** de la medición; se editan las tres huellas (Interno, Centro, Externo, en mm), se elige el motivo y se pulsa **Guardar corrección**. La base la deja válida con su fecha de corrección y la registra en la auditoría; el equipo Neumet no ve el botón (solo mira). Si las huellas no cambian, no se llama a la base.

Las RPC de sucursales (`sucursal_crear`, `sucursal_renombrar`, `sucursal_eliminar`) aceptan solo al administrador de empresa, sobre su propio cliente; desde la migración C2 el equipo Neumet recibe «permiso denegado» (`42501`), igual que el usuario de sucursal, otro cliente, el rol `api`, una sesión sin perfil y `anon`. La ficha de cliente es de solo lectura: las sucursales se administran en Empresa > Sucursales.

La prueba `tests/smoke/inicio.flow.js` recorre todos los ítems visibles de cada rol y comprueba que cargan sin errores de consola ni recursos sin cargar, que solo un ítem queda resaltado y que cada vista tiene título. Las pruebas `salud.flow.js`, `flota.flow.js` y `vehiculo.flow.js` comprueban la ficha, los enlaces al detalle y el botón «Volver».

## 5. De dónde sale cada dato (para entender qué rompe qué)

- Inicio, Estado de la flota y Alertas usan las vistas `v_estado_neumaticos`, `v_alertas` y `v_resumen_flota_cliente`.
- Inicio añade `v_salud_dispositivos`, la cuenta de vehículos activos y la función `ultimas_mediciones`.
- Dispositivos (solo administración) usa `v_salud_dispositivos`.
- El buscador usa su propio catálogo: tabla `vehiculos` (`id`, `nombre`, `patente`, `numero`, `activo`, `cliente_id`, `sucursal_id`), paginada. No depende de `v_estado_neumaticos`.
- Vehículos escribe con `vehiculo_crear` (diálogo «Agregar vehículo», solo administrador de empresa).
- Detalle de vehículo usa `v_estado_neumaticos`, `v_ultima_medicion`, `mediciones` y `eventos_neumatico`.
- Sucursales usa las tablas `sucursales` y `vehiculos` (lectura, filtradas por cliente) y escribe solo con `sucursal_crear`, `sucursal_renombrar`, `sucursal_eliminar` y `vehiculo_mover_sucursal`. Mover un vehículo solo cambia `vehiculos.sucursal_id`: mediciones, neumáticos y eventos siguen asociados al vehículo y el movimiento queda en `audit_log` (acción `MOVER_SUCURSAL`).
- Todas las escrituras del cliente pasan por operaciones acotadas (`neumatico_cambiar`, `neumatico_rotar`, `vehiculo_registrar_odometro` y las de sucursales); el cliente no escribe tablas directamente.

## 6. Reglas de navegación

1. Todo vehículo que aparece en una pantalla enlaza a su detalle.
2. El detalle muestra miga dinámica al origen («Origen › Coche NNN»); la miga regresa a esa pantalla en un clic. La posición elegida se refleja en la URL (`?vehiculo=ID&pos=N`) y se restaura al iniciar la app o recargar el detalle; si el vehículo no existe o no es visible, la app cae a Inicio. El query se limpia al salir del detalle o al navegar a otra vista.
   Cada pantalla es una entrada del historial del navegador (`domain/historial.js`, `core/nav.js`): «atrás» y «adelante» las recorren y la recarga deja en la misma pantalla (vehículo y rueda, o ficha de cliente, incluidos). Elegir una rueda no agrega una entrada. Las redirecciones y la eliminación de un vehículo reemplazan la entrada actual. Con una ventana abierta, «atrás» equivale a Esc. Al cerrar sesión no se restauran pantallas anteriores.
3. Una vista que cuelga de otra (detalle, ficha) resalta el ítem de su padre y muestra «Padre › Actual» en la barra superior.
4. El rojo se reserva a neumáticos en desgaste límite y siempre acompaña a un texto.
5. Un elemento de administración nunca se muestra al cliente (`data-admin-only`; la base lo impide igual por RLS). Las vistas de administración se registran con `soloAdmin` y el router las rechaza aunque se fuerce el cambio de vista.
