// Geometría de los gráficos del asistente (docs/24 §5). Funciones PURAS: reciben un bloque «grafico» ya validado y
// devuelven posiciones; el dibujo está en views/asistente-bloques.js. Sirven igual en pantalla, en el archivo HTML y al imprimir.

export const ANCHO = 720;
// Orden fijo de colores, validado para daltonismo en todos los pares; cada serie suma además su propia forma.
export const COLORES = ['#257de0', '#f47230', '#00b894', '#9c2f7a'];
export const FORMAS = ['circulo', 'cuadrado', 'triangulo', 'rombo'];

const redondo = v => Math.round(v * 100) / 100;

// Escala con marcas «redondas» (1, 2 o 5 por una potencia de diez) que contiene el rango pedido.
export function marcas(minimo, maximo, cantidad = 4) {
  let min = minimo, max = maximo;
  if (min === max) { max = min === 0 ? 1 : min + Math.abs(min) * 0.5; min = min > 0 ? 0 : min - Math.abs(min) * 0.5; }
  const bruto = (max - min) / cantidad;
  const potencia = 10 ** Math.floor(Math.log10(bruto));
  const paso = potencia * ([1, 2, 5, 10].find(m => m * potencia >= bruto) ?? 10);
  const desde = Math.floor(min / paso);
  const hasta = Math.ceil(max / paso);
  return Array.from({ length: hasta - desde + 1 }, (_, i) => Number(((desde + i) * paso).toPrecision(12)));
}

const presentes = valores => valores.filter(v => v !== null);

const lineal = (dominio, desde, hasta) => v =>
  redondo(desde + ((v - dominio[0]) / (dominio[1] - dominio[0])) * (hasta - desde));

// Barra horizontal desde la línea base `x0` hasta `x1`, con la punta redondeada.
export function trazoBarra(x0, x1, y, alto) {
  const ancho = Math.abs(x1 - x0);
  const r = Math.min(4, ancho, alto / 2);
  const s = x1 >= x0 ? 1 : -1;
  return `M${x0} ${y}H${redondo(x1 - s * r)}Q${x1} ${y} ${x1} ${redondo(y + r)}V${redondo(y + alto - r)}` +
    `Q${x1} ${y + alto} ${redondo(x1 - s * r)} ${y + alto}H${x0}Z`;
}

// Barras horizontales: las etiquetas largas (marcas, vehículos) se leen sin girar el texto.
export function disposicionBarras(b) {
  const GRUESO = 12, SEPARACION = 2, MARGEN = 5, ETIQUETA = 200, VALOR = 80;
  const todos = b.series.flatMap(s => presentes(s.valores));
  const eje = marcas(Math.min(0, ...todos), Math.max(0, ...todos));
  const x = lineal([eje[0], eje[eje.length - 1]], ETIQUETA + (eje[0] < 0 ? VALOR : 0), ANCHO - VALOR);
  const alto = b.series.length * (GRUESO + SEPARACION) + MARGEN * 2;
  const filas = b.etiquetas.map((etiqueta, i) => ({
    etiqueta,
    y: i * alto,
    centro: i * alto + alto / 2,
    barras: b.series.map((s, serie) => {
      const valor = s.valores[i];
      return valor === null ? null : { serie, valor, x0: x(0), x1: x(valor), y: i * alto + MARGEN + serie * (GRUESO + SEPARACION) };
    }).filter(Boolean),
  }));
  return {
    alto: b.etiquetas.length * alto, altoFila: alto, grueso: GRUESO, margenEtiqueta: ETIQUETA, base: x(0), filas,
    // Un número en cada barra solo cuando se pueden leer; el resto está en «Ver datos».
    rotular: b.etiquetas.length * b.series.length <= 24,
  };
}

// Marco común de líneas y dispersión: un solo eje vertical.
const MARCO = { alto: 280, izquierda: 64, derecha: 28, arriba: 10, abajo: 46 };

function ejeVertical(b) {
  const todos = b.series.flatMap(s => presentes(s.valores));
  const eje = marcas(Math.min(...todos), Math.max(...todos));
  const y = lineal([eje[0], eje[eje.length - 1]], MARCO.alto - MARCO.abajo, MARCO.arriba);
  return { y, marcasY: eje.map(v => ({ valor: v, y: y(v) })) };
}

export function disposicionLineas(b) {
  const { y, marcasY } = ejeVertical(b);
  const n = b.etiquetas.length;
  const ancho = ANCHO - MARCO.izquierda - MARCO.derecha;
  const paso = ancho / n;
  const x = i => redondo(MARCO.izquierda + paso * (i + 0.5));
  const cada = Math.ceil(n / 6);
  return {
    ...MARCO, marcasY, paso: redondo(paso),
    columnas: b.etiquetas.map((etiqueta, i) => ({ etiqueta, x: x(i), rotulo: i % cada === 0 })),
    series: b.series.map((s, serie) => {
      const puntos = s.valores.map((valor, i) => (valor === null ? null : { x: x(i), y: y(valor), valor, indice: i }));
      // La línea se corta donde falta el dato: unir los extremos inventaría un valor.
      let abierto = false;
      const trazo = puntos.map(p => {
        if (!p) { abierto = false; return ''; }
        const orden = abierto ? 'L' : 'M';
        abierto = true;
        return `${orden}${p.x} ${p.y}`;
      }).join('');
      return { serie, trazo, puntos: n <= 60 ? puntos.filter(Boolean) : puntos.filter(p => p && !puntos[p.indice - 1] && !puntos[p.indice + 1]) };
    }),
  };
}

export function disposicionDispersion(b) {
  const { y, marcasY } = ejeVertical(b);
  const xs = presentes(b.x);
  const eje = marcas(Math.min(...xs), Math.max(...xs), 6);
  const x = lineal([eje[0], eje[eje.length - 1]], MARCO.izquierda, ANCHO - MARCO.derecha);
  return {
    ...MARCO, marcasY,
    marcasX: eje.map(v => ({ valor: v, x: x(v) })),
    series: b.series.map((s, serie) => ({
      serie,
      puntos: s.valores.map((valor, i) => (valor === null || b.x[i] === null ? null
        : { x: x(b.x[i]), y: y(valor), valor, valorX: b.x[i], indice: i })).filter(Boolean),
    })),
  };
}
