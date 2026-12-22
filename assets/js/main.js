// Punto de entrada del panel (<script type="module">). Cada vista registra sus acciones y su carga al importarse;
// aquí solo se inicializa el cableado de DOM de cada una y se arranca la sesión.
import { initActions } from './core/actions.js';
import { initNav } from './core/nav.js';
import { initConexion } from './core/conexion.js';
import { initAuth, checkAuth, onLogin } from './core/auth.js';
import { switchView, iniciarHistorial, vistaDeUrl } from './core/nav.js';
import { leerUrl, abrirDetalle } from './views/vehiculo-detalle.js';
import './core/seccional.js'; // sus hooks de login deben registrarse antes que los de las vistas
import { initModales } from './core/modal-a11y.js';
import { initBuscador } from './core/buscador.js';
import { initMenuMas } from './core/menu-mas.js';
import * as inicio from './views/inicio.js';
import * as clientes from './views/clientes.js';
import * as balance from './views/balance.js';
import * as vehiculos from './views/vehiculos.js';
import * as vehiculoDetalle from './views/vehiculo-detalle.js';
import * as dispositivos from './views/dispositivos.js';
import * as mediciones from './views/mediciones.js';
import * as stock from './views/stock.js';
import * as reportes from './views/reportes.js';
import * as ficha from './views/ficha-cliente.js';
import * as seccionalesAdmin from './views/seccionales-admin.js';
import * as sucursalesView from './views/sucursales.js';
import * as odometros from './views/odometros.js';
import * as flota from './views/flota.js';
import * as alertas from './views/alertas.js';
import * as trabajos from './views/trabajos.js';
import * as cicloVida from './views/ciclo-vida.js';
import * as cambioNeumatico from './views/cambio-neumatico.js';
import * as montarNeumatico from './views/montar-neumatico.js';
import * as eliminarVehiculo from './views/eliminar-vehiculo.js';
import * as cambiarDistribucion from './views/cambiar-distribucion.js';
import * as costos from './views/costos.js';
import * as recauchutado from './views/recauchutado.js';
import * as neumaticos from './views/neumaticos.js';
import * as calidad from './views/calidad.js';
import * as empresaUsuarios from './views/empresa-usuarios.js';
import * as empresaUmbrales from './views/empresa-umbrales.js';
import * as islaHumo from './views/isla-humo.js';
import * as uso from './views/uso.js';

initActions();
initAuth();
initNav();
initModales();
initConexion();
initBuscador();
initMenuMas();
[inicio,clientes,balance,vehiculos,vehiculoDetalle,dispositivos,mediciones,stock,reportes,cicloVida,cambioNeumatico,montarNeumatico,eliminarVehiculo,cambiarDistribucion,calidad,costos,recauchutado,neumaticos,flota,alertas,trabajos,ficha,seccionalesAdmin,sucursalesView,empresaUsuarios,empresaUmbrales,islaHumo,uso,odometros].forEach(v=>v.init());
onLogin(({ user }) => {
  if (iniciarHistorial(user.id)) return; // recarga: sigue en la pantalla en la que estaba
  const { vehiculo, pos } = leerUrl();
  if (vehiculo) abrirDetalle(Number(vehiculo), pos, 'inicio', true);
  else switchView(vistaDeUrl() || 'inicio');
});
checkAuth();
