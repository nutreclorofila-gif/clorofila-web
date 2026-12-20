#!/usr/bin/env node
// Fechas escritas a mano que ya pasaron.
//
// Las fechas de data/ofertas.json se dibujan solas y se esconden solas cuando
// vencen. Las que se escriben a mano en el HTML, no: «Hay fechas hasta el
// viernes 18 de diciembre» quedó vencida en /team-building y en la guía de
// empresas, y nadie lo notó hasta la evaluación del 18/12. El 19/12 alguien se
// anotó al curso de febrero, que ya estaba cancelado (análisis de chats, 20/12).
//
// Este chequeo busca frases que miran hacia adelante («hasta el», «arranca el»,
// «hay fechas», «próxima fecha») seguidas de una fecha que ya pasó, fuera de
// los bloques generados (<!--o:...--><!--/o-->, data-set) y de los bloques que
// se esconden solos al vencer (data-vence-iso). Corta el build y dice qué
// archivo y qué línea hay que tocar. No arregla el texto: la frase cambia
// según dónde esté.
'use strict';
const fs = require('fs');
const path = require('path');
const raiz = path.join(__dirname, '..');

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio',
  'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

const hoy = new Date();
const hoyIso = hoy.toISOString().slice(0, 10);

const archivos = [
  ...fs.readdirSync(raiz).filter((f) => f.endsWith('.html') && !f.startsWith('google')),
  ...fs.readdirSync(path.join(raiz, 'articulos')).filter((f) => f.endsWith('.html')).map((f) => 'articulos/' + f),
];

// Reemplaza un tramo por espacios y saltos de línea, para que los números de
// línea del resto del archivo no se corran.
function blanquear(texto, desde, hasta) {
  return texto.slice(0, desde) + texto.slice(desde, hasta).replace(/[^\n]/g, ' ') + texto.slice(hasta);
}

// Blanquea el elemento que abre en «inicio», con su contenido, contando las
// etiquetas del mismo nombre que se abren y se cierran adentro.
function blanquearElemento(texto, inicio, etiqueta) {
  const re = new RegExp('<(/?)' + etiqueta + '\\b[^>]*>', 'gi');
  re.lastIndex = inicio;
  let nivel = 0;
  let m;
  while ((m = re.exec(texto))) {
    nivel += m[1] ? -1 : 1;
    if (nivel === 0) return blanquear(texto, inicio, m.index + m[0].length);
  }
  return texto;
}

function limpiar(html) {
  let t = html.replace(/<!--o:[\s\S]*?<!--\/o-->/g, (s) => s.replace(/[^\n]/g, ' '));
  for (const attr of ['data-vence-iso', 'data-set']) {
    const re = new RegExp('<([a-z][a-z0-9]*)\\b[^>]*\\b' + attr + '=', 'gi');
    let m;
    while ((m = re.exec(t))) {
      t = blanquearElemento(t, m.index, m[1]);
      re.lastIndex = m.index + 1;
    }
  }
  return t;
}

// Sin año escrito, se toma la ocurrencia más cercana a hoy: una fecha que
// quedaría a más de seis meses en el futuro es del año pasado.
function fechaIso(dia, mes, anio) {
  const m = MESES.indexOf(mes.toLowerCase()) + 1;
  let a = anio ? Number(anio) : hoy.getFullYear();
  const iso = (y) => `${y}-${String(m).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;
  if (!anio) {
    const seisMeses = new Date(hoy);
    seisMeses.setMonth(seisMeses.getMonth() + 6);
    if (iso(a) > seisMeses.toISOString().slice(0, 10)) a -= 1;
  }
  return iso(a);
}

const DIAS = '(?:lunes|martes|miércoles|jueves|viernes|sábado|domingo)\\s+';
const FRASE = new RegExp(
  '(hasta el|hay fechas hasta el|arranca el|empieza el|comienza el|empiezan el|arrancan el|pr[oó]xima fecha(?:[^.<]{0,30}?)?(?: es)? el)\\s+(?:' +
  DIAS + ')?(\\d{1,2}) de (' + MESES.join('|') + ')(?: de (\\d{4}))?',
  'gi'
);

const errores = [];
for (const archivo of archivos) {
  const html = fs.readFileSync(path.join(raiz, archivo), 'utf8');
  const texto = limpiar(html);
  let m;
  FRASE.lastIndex = 0;
  while ((m = FRASE.exec(texto))) {
    const iso = fechaIso(m[2], m[3], m[4]);
    if (iso < hoyIso) {
      const linea = texto.slice(0, m.index).split('\n').length;
      errores.push(`  ${archivo}:${linea}  «${m[0]}» (${iso})`);
    }
  }
}

if (errores.length) {
  console.error('✗ Hay fechas escritas a mano que ya pasaron. Sacá la frase o pasala a data/ofertas.json:');
  console.error(errores.join('\n'));
  process.exit(1);
}
console.log('✓ Ninguna fecha escrita a mano quedó vencida.');
