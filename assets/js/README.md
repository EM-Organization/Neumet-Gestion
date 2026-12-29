# Panel (adminpanel) · módulos ES

Módulos ES nativos, sin bundler ni framework. `adminpanel/index.html` carga, en este orden:

1. `supabase-js` (UMD, con SRI) -> `window.supabase`
2. `assets/config.js` (script clásico) -> `window.NEUMET_CONFIG = {SUPABASE_URL, SUPABASE_KEY}`
3. `assets/js/main.js` (`<script type="module">`)

La CSP exige `script-src 'self' https://cdn.jsdelivr.net`: los módulos son del mismo origen y **no hay scripts inline**.
`landing.js` es un script clásico independiente (landing), no forma parte de esto.

## Estructura

```
main.js                 entrada: initActions/initAuth/initNav, init() de cada vista, checkAuth()
core/
  config.js             lee window.NEUMET_CONFIG (SUPABASE_URL, SUPABASE_KEY)
  supabase.js           cliente `db`
  html.js               esc, html``, SafeHtml, raw, joinHtml, setHtml, safeCls  (ÚNICO sumidero de innerHTML)
  ui.js                 showToast, setStatus (aviso de conexión: oculto salvo problema real), confirmDialog, relDate, userError, avatarFor
  conexion.js           eventos online/offline + acción «Reintentar» del aviso de conexión
  actions.js            ACTIONS + registerActions + listener delegado (data-action / data-change / data-backdrop-close)
  auth.js               checkAuth (el HTML arranca en «Cargando»; login, panel o «Sin acceso» se muestran solo al resolver la sesión), login/logout, rol de la sesión (currentRol: admin | cliente | sin_acceso; pantalla «Sin acceso»), modo cliente (currentClienteId, isClienteMode), hooks onLogin/onLogout
  nav.js                registerView(nombre, etiqueta, load, {menu, sinMigas}), switchView, setTitulo (migas), onEntrarVista(fn) (gancho al cambiar de vista), historial del navegador (iniciarHistorial, actualizarPantalla, opción `pantalla` de registerView para vistas con un elemento: estado, restaurar, query), sidebar móvil
  islas.js              registrarIsla(nombre, etiqueta): monta una pantalla Svelte de /panel/islas.js con el `ctx` versionado (API_ISLAS) y la desmonta al salir de la vista (docs/19 §5.2)
  buscador.js           buscador de vehículos por matrícula o número (barra superior, Inicio; atajo «/»)
  filas.js              datos(partes) (varios datos en un renglón) y abrirConLaFila(contenedor, fila, boton): toda la fila hace lo que su botón principal
  menu-mas.js           menuMas({etiqueta, items}) + initMenuMas(): menú «Más» de acciones secundarias de una fila (aria-expanded, Esc devuelve el foco, cierra al elegir o al hacer clic fuera)
  brand.js              BRAND (paleta para SVG generados por JS)
  svg.js                svgEl(tag, attrs)
domain/
  historial.js          PURO: cuándo una pantalla agrega o reemplaza una entrada del historial y qué hace «atrás» (cerrar ventana, saltar repetidas, mostrar)
  desgaste.js           PURO (sin DOM ni supabase): WEAR, wearStatus, avgMm, wearRate, daysUntil, analyzeTire, ...
  estado-desgaste.js    PURO: `wearStatus` por valor mostrado (bueno/poco/mayor/limite/sinDatos), rangos, conteo de chips, eje y bandas del gráfico (docs/21)
                        y ÚNICA fuente de los nombres de estado del panel (`ESTADOS`, `BANDERA`, `textoEstadoBase`, `BUENO_O_POCO`; docs/14 §3). Los módulos los importan y no repiten los nombres con mayúscula inicial ni en mayúsculas (la prosa en minúscula no se verifica)
                        (`tests/unit/nombres-estado-fuente.test.mjs`); excepción declarada: `vehiculo-diagrama.js` (`NIVEL_INFO`), que no puede importarla por ciclo (estado-desgaste -> desgaste-flota -> vehiculo-diagrama) y está cubierto por `renombres-estados.test.mjs`. El HTML estático de `adminpanel/index.html` lleva los literales, cubiertos por test
  panel-rueda.js        PURO: aviso del panel de una rueda (por prioridad), km previos y acciones secundarias de la cabecera del detalle, que la vista dibuja como botones a la vista (tests/unit/panel-rueda.test.mjs)
  tokens-detalle.js     PURO: medidas de la spec (docs/22) para el diagrama, la bandera y el gráfico del detalle; TODO-BREAKPOINTS
  grafico-desgaste.js   PURO: serie, eje X y `datosGrafico` (puntos, bandas, línea) del detalle de vehículo
  flota.js              PURO: agrupar/ordenar vehículos por severidad, KPIs, filtros de alertas
  inicio.js             PURO: estadoInicio, proporciones, requierenAtencion, proximosCambios, resumen de dispositivos
  rol.js                PURO: decidirRol (admin solo con perfil admin; sin perfil reconocido o rol api: sin acceso); esAdminEmpresa() (regla única del
                        cliente sin sucursal), esUsuarioSucursal(), rotuloRol() («Equipo Neumet», «Administrador de empresa», «Usuario de sucursal»)
  rol-eje.js            PURO: ROLES_EJE (dirección, tracción, eje loco, auxilio) y rolEjePosicion(distribucion, posicion): rol de cada posición según el eje (CA-31)
  empresa.js            PURO: pantalla Empresa (F10): interpreta las respuestas 200/4xx/502 de quitar y reponer acceso, orden y acciones de la lista, argumentos de alerta_configurar
  neumaticos.js         PURO: pestañas visibles de «Neumáticos» por rol y navegación por teclado
  salud.js              PURO: estados de dispositivos (los usa la vista Dispositivos)
  rendimiento-cubierta.js PURO: columna Rendimiento de Stock (km y CPK por cubierta) y CSV de cubiertas con km y CPK por vida (T3, P1-10)
  camion.js             disposición de ruedas por tipo de vehículo (datos)
  asistente.js          PURO: asistente de reportes (docs/24): periodos cerrados, reportes listos, historial que se envía, mensajes de error, forma de la respuesta, líneas de progreso, textos de fuente y de memoria
  asistente-grafico.js  PURO: geometría de los gráficos del asistente (barras, líneas, dispersión)
views/
  inicio.js  clientes.js  vehiculos.js  dispositivos.js (estado + actividad, solo administración)  balance.js (+ balance-chart.js)
  mediciones.js (+ mediciones-camion.js, mediciones-dispositivo.js, mediciones-state.js, report.js)
  stock.js  reportes.js (+ asistente-reportes.js: el campo de preguntas, los reportes listos y la conversación de la misma vista; `reportes.js` lo inicia en `init()`, lo refresca en `load()` y le avisa el cambio de cliente. asistente-bloques.js: plantillas de los bloques de un informe, gráficos SVG incluidos; asistente-informe.js: el informe como archivo HTML o impresión; asistente-memoria.js: modal «Memoria del asistente»; precio-referencia.js: precio de un neumático nuevo, solo perfil global)  neumaticos.js (pestañas Stock | Recauchutado del ítem «Neumáticos»; cada pestaña sigue siendo la vista `stock` / `recauchutado`)
  flota.js (flota con prioridades)  alertas.js (centro de alertas)
  cambio-neumatico.js  montar-neumatico.js (mm-iniciales.js: profundidad inicial que ambos completan con la última de esa marca y modelo)
  trabajos.js (trabajos de la semana, inspecciones y coches inspeccionados del mes; textos en domain/trabajos.js)
  empresa-usuarios.js  empresa-umbrales.js (menú Empresa, solo `esAdminEmpresa()`; se registran con `soloEmpresa: true`)
  uso.js (Uso mensual por cliente, solo administración: registra la isla Svelte `uso`; sin vista vieja, con la bandera apagada muestra un aviso estático)
```

Dependencias permitidas: `views/*` -> `core/*` y `domain/*`; `core/*` nunca importa `views/*` (usa los hooks
`registerView`, `onLogin`, `onLogout`, `ACTIONS`); `domain/*` no importa nada del DOM. Entre vistas solo se importa lo
estrictamente compartido (p. ej. `ficha-cliente.js` -> `cargarSeccionalesAdmin()` de `seccionales-admin.js`);
para el resto se usa `ACTIONS.<nombre>` (evita ciclos).

## Contrato de una vista

Cada `views/<vista>.js` exporta:

- `init()`: cablea listeners del DOM propios (búsquedas, filtros, teclas). Se llama una vez desde `main.js`.
- `load()`: carga/refresca datos y renderiza (la usa la navegación y el botón "actualizar").

y, al importarse, **registra** (efectos de módulo, no dentro de `init`):

- sus acciones: `ACTIONS.miAccion = fn` o `registerActions({...})`;
- su entrada de navegación: `registerView('mivista', 'Etiqueta', load)`;
- opcional: `{ soloAdmin: true }` (solo el equipo Neumet; hoy ficha de cliente, Balance, Clientes y Dispositivos) o `{ soloEmpresa: true }` (solo el administrador de empresa; el router redirige a Inicio al resto);
- opcional: `onLogin(({cliente,user})=>...)` / `onLogout(()=>...)`.

El estado de la vista es privado del módulo (`let items=[]`). Si varias partes de una vista lo comparten, usar un objeto
exportado (ver `views/mediciones-state.js`).

## Añadir una vista nueva

1. HTML: en `adminpanel/index.html` añadir `<div class="view" id="view-mivista">…</div>` y un
   `<div class="nav-item" data-view="mivista">…</div>` en el sidebar. Botones con `data-action="nombre"`
   (+ `data-args='[1,2]'`), selects/inputs con `data-change="nombre"`, fondo de modal con `data-backdrop-close="cerrar"`.
   **Nunca** `onclick=` ni `<script>` inline.
2. Crear `views/mivista.js` (plantilla):

   ```js
   import { db } from '../core/supabase.js';
   import { html, setHtml, joinHtml } from '../core/html.js';
   import { showToast, userError } from '../core/ui.js';
   import { isClienteMode, currentClienteId } from '../core/auth.js';
   import { registerView } from '../core/nav.js';
   import { ACTIONS } from '../core/actions.js';

   let items = [];

   export async function load() {
     let q = db.from('mi_tabla').select('*');
     if (isClienteMode()) q = q.eq('cliente_id', currentClienteId);
     const { data, error } = await q;
     if (error) { showToast(userError(error), true); return; }
     items = data || [];
     render();
   }

   function render() {
     setHtml(document.getElementById('tbody-mivista'),
       joinHtml(items.map(i => html`<tr><td>${i.nombre}</td></tr>`)));   // html`` escapa cada ${}
   }

   ACTIONS.miAccion = function (id) { /* ... */ };
   registerView('mivista', 'Mi vista', load);

   export function init() { /* listeners propios */ }
   ```
3. En `main.js`: `import * as mivista from './views/mivista.js';` y añadirla al array de `init()`.
4. Reglas de cálculo (umbrales, promedios, predicciones) van en `domain/` con tests en `tests/unit/`, no en la vista.
5. Verificar: `npm run lint && npm run check && npm test` y `tests/smoke/run.sh admin|cliente` (añadir la vista a la lista
   `views` del arnés si es navegable).

## Reglas

- HTML solo con `html\`…\`` + `setHtml()`; `no-unsanitized` está en `error`. No `innerHTML`/`insertAdjacentHTML` directos.
- Nada nuevo en `window` (la configuración es la única excepción: `window.NEUMET_CONFIG`).
- Módulos de ~600 líneas como máximo; si crece, dividir como `mediciones-*.js`.
- Cambio de proyecto Supabase: editar `assets/config.js` (y `connect-src` de la CSP en `vercel.json`).

## Comprobaciones

```
npm run lint     # ESLint (sourceType module en assets/js; no-unsanitized en error)
npm run check    # sintaxis de todos los módulos
npm test         # node:test de domain/ (tests/unit)
tests/smoke/run.sh admin    # arnés headless con supabase simulado (admin y cliente)
```

## Reglas de UX del panel (cliente = gestor de flota)
- **Aviso de conexión**: no se muestra nada mientras todo funciona. Solo aparece «Sin conexión» + «Reintentar» ante un error
  de carga o al perder la red (`setStatus(false)` / evento `offline`). Nunca «Conectando…».
- **Copy**: si un texto no ayuda a decidir o actuar, se elimina. Títulos cortos, sin subtítulos de relleno; los vacíos dicen
  qué pasa y, si existe, ofrecen la acción concreta.
- **Menú del cliente**: Inicio, Trabajos (pestañas Esta semana, Inspecciones y Del mes), Vehículos, Neumáticos (pestañas Stock y Recauchutado; el usuario de sucursal solo ve Stock), Alertas, Reportes. Dispositivos es solo de administración (sin ítem para el cliente y rechazada por el router). Se quitan «Mi panel» (duplicaba Inicio),
  «Mi resumen» (la ficha es de administración), «Mediciones» (el detalle por vehículo y el export viven en Vehículos y Reportes)
  y «Estado de la flota» (Inicio y Vehículos cubren la prioridad). El administrador conserva Estado de la flota, Mediciones,
  Clientes (la ficha se abre desde la lista) y Balance bajo «Administración». Mapa completo: `docs/12-mapa-navegacion.md`.
- **Solo lectura para el cliente**: Stock sin alta/edición/baja (UI oculta + guardas en las acciones; la RLS lo impide igual).

## Front nuevo (`src/`, ola 0 de F11)
- `src/compartido/`: sistema de diseño base en Svelte 5 (`Boton`, `Tabla`, `Modal`, `Avisos`, `EstadoVacio`, `Insignia`) y capa de datos `datos.js` sobre `ctx.db` (`userError`, 42501 como «Sin permiso», sin `console.error`). Las pruebas Vitest viven junto a cada componente (`npm run test:front`).
- `src/componentes/Uso.svelte` y `src/uso/uso.js` (lógica pura, meses UTC): primera isla real (ola 1), bandera `uso` solo para el rol `admin` en `src/registro.js` (no forzable). `SelectorRango` en `src/compartido/` (dos selects nativos Desde/Hasta).
- `core/islas.js` oculta la vista vieja de una pantalla migrada con `data-isla-oculto` (regla acotada en `assets/css/styles.css`); con las banderas apagadas el atributo no existe y el panel viejo no cambia.
