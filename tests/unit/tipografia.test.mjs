// La regla tipográfica de docs/14 (sección 6): una familia (IBM Plex Sans), tres tamaños (20, 16 y 13 px) y dos grosores
// (400 y 700) en el panel, sus gráficos y sus informes. La landing pública (index.html de la raíz) comparte familia y grosores,
// con dos tamaños más para titulares.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = fileURLToPath(new URL('../../', import.meta.url));
const leer = r => readFileSync(join(RAIZ, r), 'utf8');
const listar = dir => readdirSync(join(RAIZ, dir)).flatMap(n => {
  const r = join(dir, n);
  if (['node_modules', 'dist'].includes(n)) return [];
  return statSync(join(RAIZ, r)).isDirectory() ? listar(r) : [r];
});
const ARCHIVOS = ['adminpanel/index.html', ...listar('assets/css'), ...listar('assets/js'), ...listar('src')]
  .map(r => relative(RAIZ, join(RAIZ, r)))
  // landing.js dibuja el captcha de la landing pública.
  .filter(r => /\.(css|js|svelte|html)$/.test(r) && !r.endsWith('.test.js') && r !== 'assets/js/landing.js');

const TAMANOS = new Set(['var(--t-titulo)', 'var(--t-texto)', 'var(--t-nota)', '20px', '16px', '13px', '20', '16', '13', 'inherit']);
const GROSORES = new Set(['400', '700', 'inherit']);

// Cada declaración de tamaño, grosor o familia, en CSS, estilos en línea, atributos SVG (objeto o marcado) y .style.
function declaraciones(texto) {
  const salida = [];
  const recoger = (propiedad, re) => {
    for (const m of texto.matchAll(re)) salida.push({ propiedad, valor: m[1].trim(), linea: texto.slice(0, m.index).split('\n').length });
  };
  recoger('tamaño', /(?<![\w-])font-size\s*:\s*([^;}"'`\n]+)/g);
  recoger('tamaño', /(?<![\w-])font-size=["']([^"']*)["']/g);
  recoger('tamaño', /['"]font-size['"]\s*[:,]\s*([^,}\n)]+)/g);
  recoger('tamaño', /\.style\.fontSize\s*=\s*([^;\n]+)/g);
  recoger('grosor', /(?<![\w-])font-weight\s*:\s*(\$\{[^}]*\}|[^;}"'`\n]+)/g);
  recoger('grosor', /(?<![\w-])font-weight=["']([^"']*)["']/g);
  recoger('grosor', /['"]font-weight['"]\s*[:,]\s*([^,}\n)]+)/g);
  recoger('grosor', /\.style\.fontWeight\s*=\s*([^;\n]+)/g);
  recoger('familia', /(?<![\w-])font-family\s*:\s*([^;}\n`">]+)/g);
  recoger('familia', /(?<![\w-])font-family="([^"]*)"/g);
  recoger('familia', /['"]font-family['"]\s*[:,]\s*("[^"]*"|[^,}\n)]+)/g);
  recoger('atajo', /(?<![\w-])font\s*:\s+?([^;}"'`\n]*(?:px|var\(|inherit)[^;}"'`\n]*)/g);
  return salida;
}

// Un valor puede venir entre comillas o ser un ternario ('700' : '400'): se revisa cada literal.
const literales = valor => {
  if (valor.startsWith('${') || valor.includes('?')) return [...valor.matchAll(/['"](\d+(?:px)?)['"]/g)].map(m => m[1]);
  return [valor.replace(/^['"]|['"]$/g, '').replace(/\s*!important$/, '')];
};
const familiaValida = v => v === 'var(--font)' || v === 'inherit' || /^["']?'?IBM Plex Sans\b/.test(v);

export function infracciones(texto) {
  return declaraciones(texto).filter(d => {
    if (d.propiedad === 'familia') return !familiaValida(d.valor.replace(/^"|"$/g, ''));
    if (d.propiedad === 'atajo') return !/^(inherit|var\(--t-(titulo|texto|nota)\) var\(--font\))$/.test(d.valor);
    const permitidos = d.propiedad === 'tamaño' ? TAMANOS : GROSORES;
    const vs = literales(d.valor);
    return !vs.length || vs.some(v => !permitidos.has(v));
  });
}

test('el detector reconoce tamaños, grosores y familias fuera de la regla', () => {
  for (const mal of ['a{font-size:14px}', 'a{font-weight:600}', 'a{font-weight: bold}', "a{font-family:'Source Serif 4'}", "a{font-family:'Inter',sans-serif}", 'a{font: 12px monospace}',
    "svg({'font-size':'11'})", '<text font-size="12">', "({'font-weight': x ? '600' : '400'})", 'e.style.fontSize = "11px"', 'a{font-size:.8rem}']) {
    assert.equal(infracciones(mal).length, 1, mal);
  }
  for (const bien of ['a{font-size:var(--t-nota);font-weight:700}', "a{font-family:'IBM Plex Sans',sans-serif}", 'a{font: inherit}', "svg({'font-size':'13'})", "({'font-weight': x?'700':'400'})"]) {
    assert.deepEqual(infracciones(bien), [], bien);
  }
});

test('panel, gráficos e informes usan solo IBM Plex Sans, tres tamaños y dos grosores', () => {
  const mal = ARCHIVOS.flatMap(r => infracciones(leer(r)).map(d => `${r}:${d.linea} ${d.propiedad} «${d.valor}»`));
  assert.deepEqual(mal, []);
});

test('no quedan variables de otras familias en el panel', () => {
  const mal = ARCHIVOS.filter(r => /--font-(mono|display|brand)|JetBrains|Source Serif/.test(leer(r)));
  assert.deepEqual(mal, []);
});

test('las utilidades de las islas respetan la misma escala', () => {
  const mal = ARCHIVOS.filter(r => r.startsWith('src')).flatMap(r =>
    [...leer(r).matchAll(/tw:(?:text-(?:xs|sm|base|lg|\dxl|xl|\[(?!var|length|#|color)[^\]]*\])|text-\[length:(?!var\(--t-(?:titulo|texto|nota)\))[^\]]*\]|font-(?:thin|extralight|light|medium|semibold|extrabold|black|mono|serif))(?![\w-])/g)]
      .map(m => `${r}: ${m[0]}`));
  assert.deepEqual(mal, []);
});

test('la landing usa la misma familia y los mismos grosores que el panel', () => {
  const landing = leer('index.html');
  assert.deepEqual(infracciones(landing).filter(d => d.propiedad !== 'tamaño'), []);
  assert.deepEqual([...landing.matchAll(/fonts\.googleapis\.com\/css2\?[^"'\s]+/g)].map(m => m[0]),
    ['fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@400;700&display=swap']);
});

test('los tres tamaños y la carga de la fuente', () => {
  const tokens = leer('assets/css/tokens.css');
  for (const [nombre, px] of [['titulo', 20], ['texto', 16], ['nota', 13]]) assert.match(tokens, new RegExp(`--t-${nombre}:\\s*${px}px;`));
  const enlaces = ARCHIVOS.flatMap(r => [...leer(r).matchAll(/fonts\.googleapis\.com\/css2\?[^"'\s]+/g)].map(m => m[0]));
  assert.ok(enlaces.length >= 3);
  for (const e of enlaces) assert.equal(e, 'fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@400;700&display=swap');
  // Lo que el navegador dibuja con valores propios (controles, títulos, negritas) queda dentro de la escala.
  assert.match(leer('assets/css/styles.css'), /:where\(button, input, select, textarea, optgroup\) \{ font-family: var\(--font\); font-size: var\(--t-texto\); \}/);
});
