// Historial del navegador: cada pantalla del panel es una entrada, para que «atrás» y «adelante» recorran el panel.
// Lógica pura; core/nav.js la conecta con history y popstate. `n` es la posición de la entrada dentro del panel.
const MARCA = 'neumet';

export const esEntradaDe = (e, usuario) => !!e && e.app === MARCA && e.usuario === usuario;

export const nuevaEntrada = (usuario, vista, estado, n) => ({ app: MARCA, usuario, vista, estado: estado || null, n });

// Dos entradas son la misma pantalla si coinciden la vista y lo que muestra (el id); la rueda elegida no cuenta.
export const mismaPantalla = (a, b) => a.vista === b.vista && (a.estado?.id ?? null) === (b.estado?.id ?? null);

// Qué hacer al ir a una pantalla: «nueva» agrega una entrada; si es la misma o es una redirección, se reemplaza.
export function registrar(actual, usuario, vista, estado, { reemplazar = false, n = 0 } = {}) {
  if (!actual) return { modo: 'reemplazar', entrada: nuevaEntrada(usuario, vista, estado, n) };
  const destino = nuevaEntrada(usuario, vista, estado, actual.n);
  if (reemplazar || mismaPantalla(actual, destino)) return { modo: 'reemplazar', entrada: destino };
  return { modo: 'nueva', entrada: { ...destino, n: actual.n + 1 } };
}

// Qué hacer al llegar a `destino` con «atrás» o «adelante», estando en `actual`.
//   nada     ya es la entrada en pantalla (vuelta de un «deshacer»)
//   modal    hay una ventana abierta: se cierra y se deshace el movimiento (`delta`)
//   saltar   la entrada repite la pantalla actual: se sigue de largo para no dejar una pulsación sin efecto
//   mostrar  se muestra la pantalla de `destino`
export function alMoverse(actual, destino, hayModal) {
  if (destino.n === actual.n) return { accion: 'nada' };
  if (hayModal) return { accion: 'modal', delta: actual.n - destino.n };
  if (mismaPantalla(actual, destino)) return { accion: 'saltar', delta: destino.n < actual.n ? -1 : 1 };
  return { accion: 'mostrar' };
}
