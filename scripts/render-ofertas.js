#!/usr/bin/env node
/**
 * Inyecta en el HTML los datos de data/ofertas.json (fechas, precios, cupos, estado).
 *
 * En el HTML se marca así:
 *   <!--o:tapeo.fecha_texto-->lo que sea<!--/o-->        reemplaza el texto
 *   <!--o:html:tapeo.menu_html-->...<!--/o-->            reemplaza con HTML generado
 *   <div data-estado-de="tapeo">                          le pone data-estado="abierto|ultimos|agotado|sin-fecha"
 *   <span data-set="data-inicio-iso=curso.inicio_iso">     le escribe ese atributo con el valor del JSON
 *
 * Es idempotente: se puede correr mil veces sobre el mismo archivo.
 * Corre en el build de Netlify, así que editar el JSON alcanza para actualizar la web.
 *
 * Uso:  node scripts/render-ofertas.js          (escribe)
 *       node scripts/render-ofertas.js --check  (falla si algo quedaría desactualizado)
 *       OFERTAS_HOY=2026-10-24 node scripts/render-ofertas.js   (arma el sitio como si fuera ese día)
 *       node scripts/render-ofertas.js --valores (no escribe: imprime lo que pondría, en JSON)
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const raiz = path.join(__dirname, '..');
const CHECK = process.argv.includes('--check');
// Modo que usa el propio build para saber cómo se verá el sitio otro día. Ver
// «Lo que cambia solo», más abajo.
const VALORES = process.argv.includes('--valores');
let datos;
try {
  datos = JSON.parse(fs.readFileSync(path.join(raiz, 'data', 'ofertas.json'), 'utf8'));
} catch (e) {
  // Este archivo lo edita quien publica las fechas, no quien programa. Sin este
  // mensaje, un error de tipeo corta el deploy de Netlify con un stack trace.
  console.error('✗ No se pudo leer data/ofertas.json: ' + e.message);
  console.error('  Suele ser una coma de más, una coma que falta o unas comillas sin cerrar.');
  console.error('  Paso a paso: docs/editar-ofertas.md');
  process.exit(1);
}

/* Netlify construye en UTC y no fija TZ, así que entre las 21:00 y las 24:00 de
   Montevideo el proceso ya está en el día siguiente: una publicación en esa
   franja apagaba una fecha que todavía corría. Todo se compara en -03:00, que
   es la hora del estudio. */
const hoy = (function () {
  /* Con OFERTAS_HOY=AAAA-MM-DD el sitio se arma como si fuera ese día. Lo usa
     el build para calcular cómo tiene que verse la web en las fechas que
     vienen, y sirve para probar a mano qué muestra el sitio cuando vence algo. */
  const fijo = process.env.OFERTAS_HOY;
  if (fijo) {
    const p = fijo.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!p) {
      console.error('✗ OFERTAS_HOY tiene que ser AAAA-MM-DD, por ejemplo 2026-10-24. Vino: "' + fijo + '"');
      process.exit(1);
    }
    return new Date(Number(p[1]), Number(p[2]) - 1, Number(p[3]));
  }
  const ahora = new Date();
  const mvd = new Date(ahora.getTime() - 3 * 3600 * 1000);
  return new Date(mvd.getUTCFullYear(), mvd.getUTCMonth(), mvd.getUTCDate());
})();

function aniosDesde(anio) { return hoy.getFullYear() - Number(anio); }

function esPasado(iso) {
  if (!iso) return false;
  const d = new Date(iso + 'T00:00:00-03:00');
  const dLocal = new Date(d.getTime() - 3 * 3600 * 1000);
  const soloDia = new Date(dLocal.getUTCFullYear(), dLocal.getUTCMonth(), dLocal.getUTCDate());
  return !isNaN(d) && soloDia < hoy;
}
/* El día de la semana y la fecha viven dos veces: una como ISO (que es lo
   que lee Google) y otra escrita a mano ("jueves 3 de septiembre"). Si se
   cambia una y no la otra, la página anuncia un día y el schema otro, y no
   se nota hasta que alguien llega el día equivocado. Acá se comparan. */
const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio',
  'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/* «El miércoles 3» o «los miércoles 10, 17 y 24»: el curso de quesos son tres
   clases y con «el» fijo la frase quedaba mal (26/12). */
function variosDias(texto) { return /\d(,| y)\s*\d/.test(String(texto || '')); }
function elDia(texto) { return (variosDias(texto) ? 'los ' : 'el ') + texto; }
function delDia(texto) { return (variosDias(texto) ? 'de los ' : 'del ') + texto; }

/* Una opción de varias clases («miércoles 10, 17 y 24 de febrero») lista sus
   días en clases_iso: cada uno tiene que caer en ese día y estar en el texto. */
function revisarClases(donde, clases, iso, texto) {
  if (!clases) return;
  const esperado = clases.map(function (c) { return new Date(c + 'T00:00:00'); });
  // Las clases pueden pasar de mes: «miércoles 17 y 24 de febrero y 3 de marzo».
  const porMes = [];
  esperado.forEach(function (d) {
    const m = MESES[d.getMonth()], u = porMes[porMes.length - 1];
    if (u && u.mes === m) u.dias.push(d.getDate()); else porMes.push({ mes: m, dias: [d.getDate()] });
  });
  const lista = function (a) { return a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' y ' + a[a.length - 1]; };
  const frase = DIAS[esperado[0].getDay()] + ' ' + lista(porMes.map(function (g) { return lista(g.dias) + ' de ' + g.mes; }));
  const mismoDia = esperado.every(function (d) { return d.getDay() === esperado[0].getDay(); });
  if (clases[0] !== iso || !mismoDia || frase !== texto) {
    console.error('✗ Las clases no coinciden con el texto en data/ofertas.json (' + donde + ')');
    console.error('  El texto dice «' + texto + '» y los días cargados dan «' + frase + '».');
    process.exit(1);
  }
}

function revisarFecha(donde, iso, texto) {
  if (!iso || !texto) return;
  // "setiembre" y "septiembre" conviven en Uruguay: las dos valen.
  const t = String(texto).toLowerCase().replace('setiembre', 'septiembre');
  const m = t.match(/(domingo|lunes|martes|miércoles|jueves|viernes|sábado)\s+(\d{1,2})\s+de\s+([a-zé]+)/);
  if (!m) return; // Textos sin fecha escrita ("Sin fecha confirmada") no se controlan.

  const d = new Date(iso + 'T00:00:00');
  if (isNaN(d)) {
    console.error('✗ Fecha inválida en data/ofertas.json (' + donde + '): "' + iso + '"');
    console.error('  Tiene que ser AAAA-MM-DD, por ejemplo 2026-10-07.');
    process.exit(1);
  }
  const esperado = DIAS[d.getDay()] + ' ' + d.getDate() + ' de ' + MESES[d.getMonth()];
  const escrito = m[1] + ' ' + Number(m[2]) + ' de ' + m[3];
  if (esperado !== escrito) {
    console.error('✗ La fecha escrita no coincide con la fecha real en data/ofertas.json (' + donde + ')');
    console.error('  El texto dice: "' + escrito + '"');
    console.error('  Pero ' + iso + ' cae ' + esperado + '.');
    console.error('  Corregí el texto, o el ISO si el que está mal es él.');
    process.exit(1);
  }
}

function escapar(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/* Los links también salen del JSON, y hasta ahora entraban crudos al href.
   Una comilla de más (pasa al copiar un link con parámetros) rompía el
   atributo y desarmaba el HTML de la página; un esquema como javascript:
   convertiría el botón de compra en código ejecutable. Ante un link que no
   se entiende se corta el build: mejor no publicar que publicar roto. */
function enlace(u) {
  const url = String(u == null ? '' : u).trim();
  if (!url) return '';
  const valido = /^(https?:\/\/|mailto:|tel:|\/|#)/.test(url) || /^[a-zA-Z0-9._-]+\.html(#.*)?$/.test(url);
  if (!valido) {
    console.error('✗ Link inválido en data/ofertas.json: "' + url + '"');
    console.error('  Tiene que empezar con https://, mailto:, tel:, / o # , o ser una página del sitio (curso.html).');
    process.exit(1);
  }
  return escapar(url);
}

/* ---- Reglas derivadas: nadie tiene que acordarse de bajar una fecha vencida ---- */

// Si la primera fecha ya pasó y la segunda sigue en pie, la segunda pasa a
// ser la fecha de la propuesta. Sin esto, al día siguiente de la primera
// fecha la página decía «Sin fecha confirmada» y escondía la segunda, que
// seguía abierta.
/* Desde noviembre hay propuestas con más de dos fechas (el tapeo tiene
   cuatro): las que siguen a la segunda van en mas_fechas, en orden, y se
   corren en fila a medida que pasan. */
function correrSegunda(o, campoHora) {
  // Una fecha sin texto no se puede mostrar: quedaba «undefined» en la agenda.
  const cola = [].concat(o.segunda_fecha || [], o.mas_fechas || [])
    .filter(function (f) { return f && f.iso && f.texto; });
  // Cada fecha guarda su horario antes de correr la fila. Si no trae uno
  // propio, vale el de la primera fecha cargada, no el de la que quede
  // primera ese día.
  cola.forEach(function (f) {
    if (!f.hora_inicio && o[campoHora]) f.hora_inicio = o[campoHora];
    if (!f.hora_fin && o.hora_fin) f.hora_fin = o.hora_fin;
  });
  // La primera también se corre si se llenó y después hay otra con lugar: el
  // 22/10 se llenaron el 23 y el 30, y con la primera agotada la web apagaba
  // la venta del 13, el 20 y el 27.
  const hayConLugar = function () { return cola.some(function (f) { return !esPasado(f.iso) && f.estado !== 'agotado'; }); };
  while ((esPasado(o.fecha_iso) || (o.estado === 'agotado' && hayConLugar())) && cola.length) {
    const s = cola.shift();
    if (esPasado(s.iso)) continue;
    // Una fecha llena no pasa a ser la primera si después hay otra con lugar:
    // si pasara, su «agotado» apagaría la venta de todas las que siguen.
    if (s.estado === 'agotado' && hayConLugar()) continue;
    o.fecha_iso = s.iso;
    o.fecha_texto = s.texto;
    if (s.hora_inicio) o[campoHora] = s.hora_inicio;
    if (s.hora_fin) o.hora_fin = s.hora_fin;
    if (campoHora === 'hora_inicio' && s.hora_inicio && s.hora_fin) o.hora = s.hora_inicio + ' a ' + s.hora_fin + ' h';
    // Sin link propio la fecha se reserva por WhatsApp. Heredar el de la
    // anterior vendía la entrada de una noche que ya pasó.
    o.link_compra = s.link || null;
    if (s.venta_desde) o.venta_desde = s.venta_desde;
    if (s.clases_iso) o.clases_iso = s.clases_iso;
    // Que se haya llenado una noche no llena la siguiente.
    o.estado = s.estado || (o.estado === 'agotado' || o.estado === 'ultimos' ? 'abierto' : o.estado);
  }
  const quedan = cola.filter(function (f) { return !esPasado(f.iso); });
  // Si la primera tiene pocos lugares pero después hay otra con lugar, el
  // cartel general sigue diciendo «Inscripciones abiertas»: los pocos lugares
  // son de esa noche, no de todas. La marca queda solo en esa fecha.
  o.primera_ultimos = false;
  if (o.estado === 'ultimos' && quedan.some(function (f) { return f.estado !== 'agotado' && f.estado !== 'ultimos'; })) {
    o.estado = 'abierto';
    o.primera_ultimos = true;
  }
  if (quedan.length) o.segunda_fecha = quedan[0]; else delete o.segunda_fecha;
  if (quedan.length > 1) o.mas_fechas = quedan.slice(1); else delete o.mas_fechas;
}
correrSegunda(datos.tapeo, 'hora');
for (const t of Object.values(datos.talleres)) correrSegunda(t, 'hora_inicio');

// Una fecha que ya pasó deja de venderse sola.
if (esPasado(datos.tapeo.fecha_iso)) {
  datos.tapeo.estado = 'sin-fecha';
  datos.tapeo.fecha_texto = 'Sin fecha confirmada';
  datos.tapeo.fecha_iso = '';
  delete datos.tapeo.segunda_fecha;
  delete datos.tapeo.mas_fechas;
}
for (const [id, t] of Object.entries(datos.talleres)) {
  if (esPasado(t.fecha_iso)) {
    t.estado = 'sin-fecha';
    t.fecha_texto = 'Sin fecha confirmada';
    t.fecha_iso = '';
    delete t.segunda_fecha;
    delete t.mas_fechas;
  }
  t.id = id;
}

/* Sin fecha abierta pero con el mes ya decidido, se dice el mes (Leo, 12/12: «en
   febrero volvemos con todos los talleres»). Pasado hasta_iso, o con el mes
   vacío, todo vuelve solo a «se abre según la demanda». */
const PROX = datos.proximas_fechas || {};
const MES_PROX = (PROX.mes && PROX.hasta_iso && !esPasado(PROX.hasta_iso)) ? PROX.mes : '';
const FRASE_PROX = 'Las próximas fechas son en ' + MES_PROX + '.';
const DIA_PROX = MES_PROX ? MES_PROX.charAt(0).toUpperCase() + MES_PROX.slice(1) + ', día a confirmar' : '';
if (MES_PROX) {
  [datos.tapeo].concat(Object.values(datos.talleres)).forEach(function (x) {
    if (x && x.estado === 'sin-fecha') x.fecha_texto = DIA_PROX;
  });
}
for (const g of datos.curso.grupos) {
  if (esPasado(g.inicio_iso) && g.estado !== 'cerrado') g.estado = 'cerrado';
}

/* ---- Campos calculados ---- */

const t = datos.tapeo;
const total = Number(t.cupos_total);

// No se publica cuantos lugares quedan: es un dato que depende de que
// alguien lo actualice a mano. Se muestra el cupo total, que es fijo.
t.cupos_texto = t.estado === 'agotado' ? 'Sin lugares disponibles' : 'Cupo de ' + total + ' personas';

t.estado_texto =
  t.estado === 'agotado' ? 'Agotado' :
  t.estado === 'ultimos' ? 'Últimos lugares' :
  t.estado === 'abierto' ? 'Inscripciones abiertas' :
  (MES_PROX ? 'Próximas fechas en ' + MES_PROX : 'Próxima fecha a confirmar');

t.precio_texto = t.precio || '';
// Sin fecha confirmada no se muestra precio: no está garantizado para la
// próxima edición aunque haya quedado cargado el de la anterior.
t.tiene_precio = (t.estado !== 'sin-fecha' && t.precio) ? 'si' : 'no';
// Sin link de compra no se puede prometer una compra: la nota «Comprás la
// entrada y ya está» se muestra solo cuando el botón compra de verdad.
t.tiene_compra = (!ventaMuda(t.estado) && t.link_compra) ? 'si' : 'no';
// Hay fecha publicada o no: lo usa /talleres para marcar en el índice
// cuáles se pueden comprar hoy.
t.tiene_fecha = (t.estado !== 'sin-fecha' && t.fecha_texto) ? 'si' : 'no';
t.horario_texto = t.hora && t.hora_fin ? t.hora + ' a ' + t.hora_fin + ' h' : (t.hora || '');

// Con dos fechas abiertas, la línea las nombra a las dos: si solo dice la primera,
// quien no puede ese día se va sin saber que hay otra. Solo se juntan si la segunda
// tiene el mismo horario, porque la línea dice un único horario.
// Desde el 14/10 son todas las fechas abiertas, no solo dos.
/* Cada fecha que sigue a la primera puede llenarse sola: «estado»: "agotado"
   en esa fecha de ofertas.json. Lleno el 30/10 (22/10), la web lo seguía
   ofreciendo como abierto porque solo miraba el estado de la primera. */
function fechaLlena(f) { return !!f && f.estado === 'agotado'; }
// La siguiente fecha con lugar después de la primera, para «También hay fecha el…».
function otraConLugar(o) {
  return [].concat(o.segunda_fecha || [], o.mas_fechas || []).filter(function (f) {
    return f && f.texto && !fechaLlena(f);
  })[0] || null;
}
function fechasTapeo(t) {
  const siguen = [].concat(t.segunda_fecha || [], t.mas_fechas || []).filter(function (s) {
    return s && s.texto && !fechaLlena(s) && (!s.hora_inicio || s.hora_inicio === t.hora) && (!s.hora_fin || s.hora_fin === t.hora_fin);
  });
  // «jueves 4 y viernes 19 de febrero»: el mes se dice una vez si es el mismo.
  const fechas = [t.fecha_texto].concat(siguen.map(function (s) { return s.texto; }));
  const mes = (fechas[fechas.length - 1].match(/ de [a-zé]+$/) || [''])[0];
  const unMes = mes && fechas.every(function (f) { return f.endsWith(mes); });
  return unirCon(fechas.map(function (f, i) { return unMes && i < fechas.length - 1 ? f.slice(0, -mes.length) : f; }), 'y');
}

// Una sola línea con lo que decide la reserva, igual que los talleres. En
// /experiencias esta línea se armaba a mano concatenando fecha, hora y precio,
// así que sin fecha publicaba "Sin fecha confirmada · 19:00 a 22:30 h · $2.600
// por persona": justo el precio que la regla de arriba dice no publicar.
t.linea = t.estado === 'sin-fecha'
  ? (MES_PROX ? FRASE_PROX + ' Escribinos y te avisamos apenas salgan.' : 'Las fechas se publican según la demanda. Escribinos y te avisamos.')
  : [fechasTapeo(t), t.horario_texto, t.precio_texto].filter(Boolean).join(' · ');

/* Los avisos de «no hay fecha» y «se llenó» iban fijos en el HTML y se ocultaban con CSS
   cuando había fecha. La persona no los veía, pero Google, ChatGPT y cualquier
   lector del HTML leían a la vez «viernes 23 de octubre» y «Todavía no hay
   fecha abierta» (una revisión externa del 9/10 lo tomó al pie de la letra).
   Ahora el texto solo existe cuando no hay fecha. */
t.aviso_sin_fecha = t.estado === 'sin-fecha'
  ? (MES_PROX ? FRASE_PROX + ' Escribinos y te avisamos apenas salgan.' : 'Todavía no hay fecha abierta. Escribinos y te avisamos cuando abramos la próxima.') : '';
t.contacto_sin_fecha = t.estado === 'sin-fecha'
  ? (MES_PROX ? FRASE_PROX + ' Dejanos tu mensaje y te avisamos apenas salgan.' : 'Todavía no hay fecha abierta. Dejanos tu mensaje y te avisamos cuando abramos la próxima.') : '';
// «Reservá tu lugar» arriba de «sin fecha» ofrecía algo que no se podía hacer (22/12).
t.comanda_titulo = (t.estado === 'sin-fecha' || t.estado === 'agotado') ? 'Datos de la noche' : 'Reservá tu lugar';
t.aviso_agotado = t.estado === 'agotado'
  ? 'Esta fecha se llenó. Escribinos y te anotamos para la próxima.' : '';
// La versión corta, la de la ficha del tapeo en /experiencias.
t.aviso_agotado_corto = t.estado === 'agotado'
  ? 'Esta fecha ya se llenó. Escribinos y te avisamos apenas haya otra.' : '';

// El WhatsApp cambia según haya fecha o no: nunca pide reservar algo que no existe.
/* Se controla todo lo que tenga fecha antes de dibujar nada. */
revisarFecha('tapeo', datos.tapeo.fecha_iso, datos.tapeo.fecha_texto);
if (datos.tapeo.segunda_fecha) revisarFecha('tapeo.segunda_fecha', datos.tapeo.segunda_fecha.iso, datos.tapeo.segunda_fecha.texto);
(datos.tapeo.mas_fechas || []).forEach(function (f, i) { revisarFecha('tapeo.mas_fechas.' + i, f.iso, f.texto); });
Object.keys(datos.talleres).forEach(function (k) {
  const t = datos.talleres[k];
  if (!t || typeof t !== 'object') return;
  revisarFecha('talleres.' + k, t.fecha_iso, t.fecha_texto);
  if (t.fecha_iso) revisarClases('talleres.' + k, t.clases_iso, t.fecha_iso, t.fecha_texto);
  if (t.segunda_fecha) revisarClases('talleres.' + k + '.segunda_fecha', t.segunda_fecha.clases_iso, t.segunda_fecha.iso, t.segunda_fecha.texto);
  if (t.segunda_fecha) revisarFecha('talleres.' + k + '.segunda_fecha', t.segunda_fecha.iso, t.segunda_fecha.texto);
  (t.mas_fechas || []).forEach(function (f, i) { revisarFecha('talleres.' + k + '.mas_fechas.' + i, f.iso, f.texto); });
});
datos.curso.grupos.forEach(function (g) {
  revisarFecha('curso.grupos.' + g.id, g.inicio_iso, g.inicio_texto);
  // El nombre del grupo es el día en que se cursa: tiene que ser ese día.
  // En plural también vale («Sábados», para el grupo quincenal). Si el grupo
  // cursa varios días («Lunes, jueves y viernes», el intensivo), el primero de
  // la lista tiene que ser el día en que arranca.
  const d = new Date(g.inicio_iso + 'T00:00:00');
  const primerDia = String(g.nombre).toLowerCase().split(/[\s,]+/)[0].replace(/(ado|ingo)s$/, '$1');
  if (!isNaN(d) && g.nombre && DIAS[d.getDay()] !== primerDia) {
    console.error('✗ El grupo "' + g.nombre + '" arranca un ' + DIAS[d.getDay()] + ' (' + g.inicio_iso + ')');
    console.error('  El nombre del grupo tiene que ser el día en que se cursa.');
    process.exit(1);
  }
});

// Con la fecha agotada o sin fecha abierta, el link de venta queda mudo:
// no se manda a nadie a comprar una entrada que ya no existe.
function ventaMuda(estado) { return estado === 'sin-fecha' || estado === 'agotado'; }

const waBase = 'https://wa.me/59894064148?text=';
t.wa_link = waBase + encodeURIComponent(
  t.estado === 'sin-fecha' || t.estado === 'agotado'
    ? 'Hola Leonardo, me interesa la Cena y Taller de Tapeo. Avisame cuando abran la próxima fecha.'
    : 'Hola Leonardo, quiero reservar para la Cena y Taller de Tapeo del ' + t.fecha_texto + '.'
);
/* Con dos fechas abiertas, cada botón de fecha pide su noche. Antes el de la
   segunda caía en el mensaje de la primera: quien tocaba «viernes 16» mandaba
   «quiero reservar para el viernes 2». Y los botones generales, que no eligen
   fecha, nombran las dos en vez de empujar a la primera. */
if (!ventaMuda(t.estado) && t.segunda_fecha && t.segunda_fecha.texto) {
  t.wa_link_1 = t.wa_link;
  t.wa_link_2 = waBase + encodeURIComponent(
    'Hola Leonardo, quiero reservar para la Cena y Taller de Tapeo del ' + t.segunda_fecha.texto + '.'
  );
  t.wa_link = waBase + encodeURIComponent(
    'Hola Leonardo, quiero reservar para la Cena y Taller de Tapeo. ¿Hay lugar ' +
    unirCon(textosDeFechas(t).map(function (x) { return 'el ' + x; }), 'o') + '?'
  );
  // Las fechas de más, igual: cada botón pide su noche.
  (t.mas_fechas || []).forEach(function (f) {
    f.wa_link = waBase + encodeURIComponent(
      'Hola Leonardo, quiero reservar para la Cena y Taller de Tapeo del ' + f.texto + '.'
    );
  });
}
// Todas las fechas abiertas, en orden: «el 23 de octubre, el 30 de octubre y el 13 de noviembre».
function textosDeFechas(o) {
  return [o.fecha_texto].concat(o.segunda_fecha && o.segunda_fecha.texto && !fechaLlena(o.segunda_fecha) ? [o.segunda_fecha.texto] : [],
    (o.mas_fechas || []).filter(function (f) { return !fechaLlena(f); }).map(function (f) { return f.texto; }).filter(Boolean));
}
function unirCon(lista, conj) {
  return lista.length < 2 ? (lista[0] || '') : lista.slice(0, -1).join(', ') + ' ' + conj + ' ' + lista[lista.length - 1];
}
function unirConY(lista) { return unirCon(lista, 'y'); }
/* Con la fecha llena, el botón decía "avisame si se libera un lugar" mientras
   el mensaje que se manda pide la próxima fecha: dos promesas distintas en el
   mismo clic. Y esperar una cancelación es lo más chico que se puede ofrecer
   justo donde hay más intención: alguien que quiso entrar y no pudo. El tapeo
   de setiembre se llenó en tres días y quedaron veinte personas afuera. */
t.pregunta_link = waBase + encodeURIComponent(
  'Hola Leonardo, tengo una pregunta sobre la Cena y Taller de Tapeo.'
);
t.wa_texto =
  t.estado === 'sin-fecha' ? 'Avisame la próxima fecha' :
  t.estado === 'agotado'   ? 'Avisame la próxima fecha' :
  'Reservar mi lugar';

/* Cómo termina el párrafo del tapeo en la portada. Es la última frase de un
   texto que describe la noche, así que tiene que sonar a cierre y no a
   etiqueta de stock. */
t.cupos_frase =
  t.estado === 'agotado'   ? 'Esta fecha ya se llenó.' :
  t.estado === 'ultimos'   ? 'Quedan pocos lugares.' :
  t.estado === 'sin-fecha' ? 'Si te interesa, escribinos y te avisamos cuando haya fecha.' :
  'Cada noche tiene ' + t.cupos_total + ' lugares.';

t.resumen_texto =
  t.estado === 'sin-fecha' ? (MES_PROX ? 'próximas fechas en ' + MES_PROX + ', con el día a confirmar' : 'sin fecha abierta por ahora; las fechas se publican según la demanda') :
  t.estado === 'agotado'   ? 'fecha ' + t.fecha_texto + ', sin lugares disponibles' :
  (t.segunda_fecha && t.segunda_fecha.texto
    ? 'próximas fechas ' + unirConY(textosDeFechas(t)) + ', ' + t.horario_texto +
      (t.precio ? ', ' + t.precio : '') + ', ' + t.cupos_texto.toLowerCase() + ' por noche'
    : 'próxima fecha ' + t.fecha_texto + ', ' + t.horario_texto + (t.precio ? ', ' + t.precio : '') + ', ' + t.cupos_texto.toLowerCase());

// Si hay link de venta online, ese es el botón principal: se paga solo,
// sin esperar respuesta por WhatsApp. El WhatsApp queda como segunda opción.
// Sin fecha, el link de venta de la edición anterior queda mudo: se ignora
// aunque siga en el JSON, para no vender una entrada que ya no existe.
// "jueves 3 de septiembre" -> "jueves 3", para que entre en un botón.
/* validFrom de una oferta: el día que se abrió la venta (venta_desde en el
   JSON). Search Console lo marcaba como faltante en los tres eventos
   (10/10/2026). Sin dato, no se inventa: la oferta sale sin validFrom. */
function desde(iso) {
  return /^\d{4}-\d{2}-\d{2}$/.test(iso || '') ? iso + 'T00:00:00-03:00' : '';
}

// «miércoles 3 o jueves 4 de febrero»: las dos opciones en un renglón.
function cuandoCorto(w) {
  if (!w.opciones_html) return w.fecha_texto;
  // El mes del primer día: un curso puede terminar en el siguiente.
  const mesDe = function (x) { return (String(x).match(/ de [a-zé]+/) || [''])[0]; };
  const m1 = mesDe(w.fecha_texto), m2 = mesDe(w.segunda_fecha.texto);
  const curso = w.tipo === 'curso';
  return (curso ? 'desde el ' : '') + fechaCorta(w.fecha_texto) + (m1 === m2 ? '' : m1) + ' o ' + (curso ? 'el ' : '') + fechaCorta(w.segunda_fecha.texto) + m2;
}

function fechaCorta(texto) {
  if (!texto) return '';
  const partes = String(texto).trim().split(/\s+/);
  return partes.slice(0, 2).join(' ').replace(/,$/, '');
}

t.cta_link = (!ventaMuda(t.estado) && t.link_compra) ? t.link_compra : t.wa_link;
// El segundo botón del hero de la home. Antes decía "Ver próximas fechas" y
// saltaba a la agenda, que después de reordenar la home quedó a seis pantallas:
// el botón principal salteaba el curso, el tapeo y todo el método.
// La gift card existe y el sitio no la nombraba en ninguna parte. No se
// prometen condiciones (validez, canje) porque nadie las declaró: la
// conversación arranca por WhatsApp, que es donde se cierra.
// Después de reservar, el momento de más confianza de todo el recorrido: es
// cuando alguien suma a un acompañante. Los lugares son 12 y la gente viene
// en pareja o con amigas, así que la pregunta es real, no un empujón.
t.sumar_link = waBase + encodeURIComponent(
  'Hola Leonardo, ya reservé para la Cena y Taller de Tapeo. Quiero sumar a alguien más.'
);
/* El segundo botón del inicio llevaba siempre al tapeo. Con la fecha llena
   eso es mandar a la puerta cerrada al que recién llega, y ya está medido lo
   que pasa: el anuncio del tapeo del 18 se dejó corriendo tres días después
   de llenarse, costó $614 y trajo 20 personas que escribieron para algo sin
   lugares. Nadie se anotó para la próxima. Con la cena cerrada, el segundo
   botón lleva a lo que sí se puede empezar hoy. */
/* El botón que lleva a la página de la cena, donde ya se está hablando de
   ella: en la portada y en la agenda. Con la fecha llena no puede seguir
   invitando a comprarla; dice lo que hace, que es mostrarla. */
t.ver_boton = ventaMuda(t.estado) ? 'Ver cómo es la noche' : 'Ver la cena de tapeo';
/* El botón de la barra de arriba decía "Reservar" en /tapeo, /pastas y
   /experiencias con la fecha llena o sin abrir: lleva al bloque de reserva,
   donde lo único que hay es el "avisame". Es el mismo botón que ve alguien
   que entra por primera vez. */
t.nav_cta = ventaMuda(t.estado) ? 'Avisame' : 'Reservar';
t.hero_boton      = ventaMuda(t.estado) ? 'Ver los talleres' : 'Ver la cena de tapeo';
t.hero_boton_link = ventaMuda(t.estado) ? '/talleres'        : '/tapeo';
t.tiene_segunda = t.segunda_fecha && t.segunda_fecha.texto ? 'si' : 'no';
// Con una sola fecha, "Elegí tu fecha" pide algo que no se puede hacer.
t.fechas_titulo = t.tiene_segunda === 'si' ? 'Elegí tu fecha' : 'La próxima fecha';
// Con dos fechas a la venta, el botón tiene que decir cuál está comprando:
// el link va siempre a la primera, y sin la aclaración se compra la otra sin querer.
t.cta_texto =
  (ventaMuda(t.estado) || !t.link_compra) ? t.wa_texto :
  t.tiene_segunda === 'si' ? 'Comprar · ' + fechaCorta(t.fecha_texto) + '' :
  'Comprar mi entrada';
t.segunda_texto = otraConLugar(t)
  ? '¿No podés ese día? También hay fecha el ' + otraConLugar(t).texto + '.'
  : '';
t.segunda_link = (otraConLugar(t) && otraConLugar(t).link) || '';

// El mismo taller a veces va de mañana y a veces de noche: la segunda fecha
// puede traer su propio horario. Si no lo trae, hereda el de la primera.
function horarioDe(f, porDefecto) {
  if (!f) return porDefecto;
  const ini = f.hora || f.hora_inicio;
  if (ini && f.hora_fin) return ini + ' a ' + f.hora_fin + ' h';
  return ini || porDefecto;
}

// Cuando hay dos fechas, se muestran como opciones para elegir, no como
// una nota al pie: son dos productos a la venta, no un detalle.
// La aclaración de fechas va pegada a los días que aclara, antes del formato.
function detalleConFechas(g) {
  if (!g.nota_fechas) return g.detalle;
  return g.formato && g.detalle.endsWith(g.formato)
    ? g.detalle.slice(0, -g.formato.length) + g.nota_fechas + ' ' + g.formato
    : g.detalle + ' ' + g.nota_fechas;
}
// Con varias fechas cada una es su botón: dice «Comprar» si lleva a la entrada.
function conComprar(html) {
  return html.replace(/(<li><a href="https:\/\/www\.tikzet\.com[\s\S]*?)<\/a><\/li>/g, '$1<b>Comprar</b></a></li>');
}
function listaFechas(o, sufijo) {
  if (o.estado === 'sin-fecha' || !o.fecha_texto) return '';
  // Agotada, la fecha se sigue mostrando (es informacion util: dice cuando es
  // y que no hay lugar) pero el enlace lleva a preguntar, no a comprar.
  var destino = ventaMuda(o.estado) ? o.wa_link : (o.link_compra || o.wa_link_1 || o.wa_link);
  // Con dos fechas el cupo iba solo en la primera, como si la otra no tuviera.
  // Es el mismo para todas y ya figura arriba, en «Lugares».
  var hayOtra = !!(o.segunda_fecha && o.segunda_fecha.texto);
  var items = [
    '<li><a href="' + enlace(destino) + '" target="_blank" rel="noopener noreferrer" data-producto="' + sufijo + '">' +
      '<strong>' + escapar(o.fecha_texto) + '</strong>' +
      '<span>' + escapar([o.horario_texto, (o.estado === 'ultimos' || o.primera_ultimos) ? 'Últimos lugares' : (hayOtra && o.estado !== 'agotado' ? '' : o.cupos_texto)].filter(Boolean).join(' · ')) + '</span></a></li>'
  ];
  // Cómo se marca una fecha que no es la primera: llena o con pocos lugares.
  // Nunca se publica cuántos quedan.
  var marca = function (f) { return fechaLlena(f) ? 'Sin lugares disponibles' : (f.estado === 'ultimos' ? 'Últimos lugares' : ''); };
  // Una fecha llena se sigue mostrando, con el aviso, pero no lleva a comprar.
  if (o.segunda_fecha && o.segunda_fecha.texto) {
    var llenaSeg = fechaLlena(o.segunda_fecha);
    items.push('<li><a href="' + enlace((ventaMuda(o.estado) || llenaSeg) ? o.wa_link : (o.segunda_fecha.link || o.wa_link_2 || o.wa_link)) + '" target="_blank" rel="noopener noreferrer" data-producto="' + sufijo + '">' +
      '<strong>' + escapar(o.segunda_fecha.texto) + '</strong>' +
      '<span>' + escapar([horarioDe(o.segunda_fecha, o.horario_texto), marca(o.segunda_fecha)].filter(Boolean).join(' · ')) + '</span></a></li>');
  }
  (o.mas_fechas || []).forEach(function (f) {
    if (!f || !f.texto) return;
    var llena = fechaLlena(f);
    items.push('<li><a href="' + enlace((ventaMuda(o.estado) || llena) ? o.wa_link : (f.link || f.wa_link || o.wa_link)) + '" target="_blank" rel="noopener noreferrer" data-producto="' + sufijo + '">' +
      '<strong>' + escapar(f.texto) + '</strong>' +
      '<span>' + escapar([horarioDe(f, o.horario_texto), marca(f)].filter(Boolean).join(' · ')) + '</span></a></li>');
  });
  return items.join('');
}
t.fechas_html = listaFechas(t, 'tapeo');
if (t.tiene_segunda === 'si' && !ventaMuda(t.estado)) t.fechas_html = conComprar(t.fechas_html);

t.menu_html = t.menu.map(function (x) { return '<li>' + escapar(x) + '</li>'; }).join('');
t.recorrido_html = t.recorrido.map(function (p, i) {
  return '<li class="paso"><span class="paso-num">' + (i + 1) + '</span>' +
         '<span class="paso-que">' + escapar(p.que) + '</span>' +
         '<span class="paso-detalle">' + escapar(p.detalle) + '</span></li>';
}).join('');

// Link para agregar la fecha al calendario, con los datos reales.
function linkCalendario(titulo, iso, horaIni, horaFin, detalle) {
  if (!iso) return '';
  const stamp = function (h) { return iso.replace(/-/g, '') + 'T' + h.replace(':', '') + '00'; };
  const q = new URLSearchParams({
    action: 'TEMPLATE',
    text: titulo,
    dates: stamp(horaIni) + '/' + stamp(horaFin),
    details: detalle,
    location: 'Clorofila, Maldonado 1976 esq. Blanes, Parque Rodó, Montevideo',
    ctz: 'America/Montevideo'
  });
  return 'https://calendar.google.com/calendar/render?' + q.toString();
}

t.calendario = linkCalendario('Cena y Taller de Tapeo — Clorofila', t.fecha_iso, t.hora, t.hora_fin,
  'Cocinamos juntos y después cenamos todo lo que preparamos. Clorofila, Parque Rodó.');

/* En /gracias, un botón de calendario por fecha. Con uno solo, quien compró la
   segunda noche agendaba la primera. */
function botonCalendario(link, texto) {
  return '<a href="' + escapar(link) + '" data-calendario class="btn btn-primario" target="_blank" rel="noopener noreferrer">' + escapar(texto) + '</a>';
}
t.fechas_texto = fechasTapeo(t);
// La tarjeta de la portada decía solo la primera fecha («Una noche, el viernes
// 23 de octubre») con las dos noches abiertas (14/10).
t.dato_portada = (function () {
  const s = t.segunda_fecha;
  // Sin fecha decía «Una noche, el Sin fecha confirmada» (pasaba desde el 31/10).
  if (t.estado === 'sin-fecha' || /^sin fecha/i.test(t.fecha_texto)) return MES_PROX ? 'Una noche, con próximas fechas en ' + MES_PROX : 'Una noche, con fecha a confirmar';
  const todas = textosDeFechas(t);
  // Con tres o más, nombrarlas todas no entra en la tarjeta.
  if (todas.length > 2) {
    const cuantas = ['', '', 'Dos', 'Tres', 'Cuatro', 'Cinco', 'Seis'][todas.length] || String(todas.length);
    return cuantas + ' noches a elegir, del ' + todas[0] + ' al ' + todas[todas.length - 1];
  }
  // La otra fecha sale de las que tienen lugar: con el 20/11 agotado la
  // tarjeta seguía diciendo «el viernes 13 o el viernes 20» (9/11).
  if (todas.length < 2) return 'Una noche, el ' + t.fecha_texto;
  const otra = todas[1];
  const mes = function (x) { const m = x.match(/ de ([a-zé]+)$/); return m ? m[1] : ''; };
  const primera = mes(t.fecha_texto) && mes(t.fecha_texto) === mes(otra)
    ? t.fecha_texto.replace(/ de [a-zé]+$/, '') : t.fecha_texto;
  return 'Una noche, el ' + primera + ' o el ' + otra;
})();
t.calendario_html = [
  t.fecha_iso ? botonCalendario(t.calendario, 'Agendar el ' + t.fecha_texto) : '',
  (t.segunda_fecha && t.segunda_fecha.iso && !fechaLlena(t.segunda_fecha) && t.estado !== 'sin-fecha' && t.estado !== 'agotado')
    ? botonCalendario(linkCalendario('Cena y Taller de Tapeo — Clorofila', t.segunda_fecha.iso,
        t.segunda_fecha.hora_inicio || t.hora, t.segunda_fecha.hora_fin || t.hora_fin,
        'Cocinamos juntos y después cenamos todo lo que preparamos. Clorofila, Parque Rodó.'),
        'Agendar el ' + t.segunda_fecha.texto)
    : ''
].concat((t.estado !== 'sin-fecha' && t.estado !== 'agotado' ? (t.mas_fechas || []) : []).filter(function (f) { return !fechaLlena(f); }).map(function (f) {
  return botonCalendario(linkCalendario('Cena y Taller de Tapeo — Clorofila', f.iso,
    f.hora_inicio || t.hora, f.hora_fin || t.hora_fin,
    'Cocinamos juntos y después cenamos todo lo que preparamos. Clorofila, Parque Rodó.'),
    'Agendar el ' + f.texto);
})).filter(Boolean).join('\n      ');

/* Cada taller usa exactamente las mismas reglas que el tapeo. */
for (const [id, w] of Object.entries(datos.talleres)) {
  if (id.startsWith('_')) { delete datos.talleres[id]; continue; }
  // Quesos vegetales son tres clases: «el curso de», no «el taller de».
  w.tipo_texto = w.tipo === 'curso' ? 'curso' : 'taller';
  // Un taller puede tener el mes decidido y el día no, aunque los demás ya
  // tengan fecha (26/12, quesos en carnaval). Vence solo, como el general.
  const suMes = w.mes_a_confirmar || {};
  const MES_T = (suMes.mes && suMes.hasta_iso && !esPasado(suMes.hasta_iso)) ? suMes.mes : MES_PROX;
  w.mes_sin_dia = w.estado === 'sin-fecha' ? MES_T : '';
  const FRASE_T = 'Las próximas fechas son en ' + MES_T + '.';
  if (w.estado === 'sin-fecha' && MES_T) w.fecha_texto = MES_T.charAt(0).toUpperCase() + MES_T.slice(1) + ', día a confirmar';

  w.estado_texto =
    w.estado === 'agotado' ? 'Agotado' :
    w.estado === 'ultimos' ? 'Últimos lugares' :
    w.estado === 'abierto' ? 'Fecha abierta' :
    // "Sin fecha por ahora" arrancaba por la negación, y entre la etiqueta, la
    // línea de abajo y el aviso de la intro, /talleres decía trece veces que no
    // hay nada. Esto dice lo mismo contando cómo funciona, que es lo que la
    // persona necesita para saber qué hacer.
    (MES_T ? 'Próximas fechas en ' + MES_T : 'Se abre por demanda');

  // Una sola línea con lo que decide la compra: cuándo y cuánto.
  // Sin fecha, la línea repetía en cada tarjeta lo que ya dice el botón de
  // abajo («Avisame cuando haya fecha»). Queda vacía y /talleres la oculta.
  w.linea = w.estado === 'sin-fecha'
    ? (w.linea_sin_fecha || '')
    : [w.fecha_texto, w.hora, w.precio].filter(Boolean).join(' · ');

  // Lo que lee llms.txt. Decía solo «Fecha abierta», sin día ni precio, y es
  // justo lo que preguntan a ChatGPT. Mismo criterio que tapeo.resumen_texto.
  w.resumen_texto =
    w.estado === 'sin-fecha' ? (MES_T ? 'próximas fechas en ' + MES_T + ', con el día a confirmar' : 'sin fecha abierta por ahora; se abre según la demanda') :
    w.estado === 'agotado'   ? 'fecha ' + w.fecha_texto + ', sin lugares disponibles' :
    'próxima fecha ' + [w.fecha_texto, w.hora, w.precio].filter(Boolean).join(', ') +
      (w.segunda_fecha && w.segunda_fecha.texto && !fechaLlena(w.segunda_fecha)
        ? '; también ' + elDia(w.segunda_fecha.texto) + ', ' + horarioDe(w.segunda_fecha, w.hora) : '') +
      (w.cupos_total ? '; cupo de ' + w.cupos_total + ' personas' : '');

  // Igual que en el tapeo: el aviso de «sin fecha» solo existe cuando no hay fecha.
  w.aviso_sin_fecha = w.estado === 'sin-fecha'
    ? (MES_T ? FRASE_T + ' Escribinos y te avisamos apenas salgan.' : 'Este taller se abre por demanda, cuando se junta un grupo. Escribinos y te avisamos apenas haya fecha.') : '';
  w.comanda_titulo = (w.estado === 'sin-fecha' || w.estado === 'agotado') ? 'Datos del taller' : 'Reservá tu lugar';
  w.contacto_sin_fecha = w.estado === 'sin-fecha'
    ? (MES_T ? FRASE_T + ' Dejanos tu mensaje y te avisamos apenas salgan.' : 'Todavía no hay fecha abierta. Dejanos tu mensaje y te avisamos cuando abramos la próxima.') : '';
  w.aviso_agotado = w.estado === 'agotado'
    ? 'Esta fecha se llenó. Escribinos y te anotamos para la próxima.' : '';

  w.wa_link = waBase + encodeURIComponent(
    w.estado === 'sin-fecha' || w.estado === 'agotado'
      ? 'Hola Leonardo, me interesa el ' + w.tipo_texto + ' de ' + w.nombre + '. Avisame cuando abran fecha.'
      : 'Hola Leonardo, quiero reservar un lugar en el ' + w.tipo_texto + ' de ' + w.nombre + ' ' + delDia(w.fecha_texto) + '.'
  );
  if (!ventaMuda(w.estado) && w.segunda_fecha && w.segunda_fecha.texto) {
    w.wa_link_2 = waBase + encodeURIComponent(
      'Hola Leonardo, quiero reservar un lugar en el ' + w.tipo_texto + ' de ' + w.nombre + ' ' + delDia(w.segunda_fecha.texto) + '.'
    );
    (w.mas_fechas || []).forEach(function (f) {
      f.wa_link = waBase + encodeURIComponent(
        'Hola Leonardo, quiero reservar un lugar en el ' + w.tipo_texto + ' de ' + w.nombre + ' ' + delDia(f.texto) + '.'
      );
    });
  }
  // El botón de al lado dice "preguntar": tiene que preguntar.
  w.pregunta_link = waBase + encodeURIComponent(
    'Hola Leonardo, tengo una pregunta sobre el ' + w.tipo_texto + ' de ' + w.nombre + '.'
  );
  w.nav_cta = ventaMuda(w.estado) ? 'Avisame' : 'Reservar';
  w.wa_texto =
    w.estado === 'sin-fecha' ? 'Avisame cuando haya fecha' :
    w.estado === 'agotado'   ? 'Avisame cuando haya fecha' :
    'Reservar mi lugar';

  w.cupos_texto = w.estado === 'agotado' ? 'Sin lugares disponibles'
                : (w.cupos_total ? 'Cupo de ' + w.cupos_total + ' personas' : 'Cupos limitados');
  w.horario_texto = w.hora || '';
  w.precio_texto = w.precio || '';
  w.tiene_precio = (w.estado !== 'sin-fecha' && w.precio) ? 'si' : 'no';
  w.tiene_fecha = (w.estado !== 'sin-fecha' && w.fecha_texto) ? 'si' : 'no';
  w.tiene_segunda = (w.segunda_fecha && w.segunda_fecha.texto) ? 'si' : 'no';
  w.fechas_titulo = w.tiene_segunda === 'si' ? 'Elegí tu fecha' : 'La próxima fecha';
  w.segunda_texto = otraConLugar(w)
    ? '¿No podés ese día? También hay fecha ' + elDia(otraConLugar(w).texto) + '.' : '';
  w.segunda_link = (otraConLugar(w) && otraConLugar(w).link) || '';

  w.fechas_html = listaFechas(w, 'taller-' + id);
  w.cta_link = (!ventaMuda(w.estado) && w.link_compra) ? w.link_compra : w.wa_link;
  w.cta_texto = (!ventaMuda(w.estado) && w.link_compra)
    ? (w.tiene_segunda === 'si' ? 'Comprar · ' + fechaCorta(w.fecha_texto) + '' : 'Comprar mi entrada')
    : w.wa_texto;
  /* Lo que lee un lector de pantalla en el botón. Iba fijo en el HTML
     («Avisame cuando haya fecha del taller de…») y siguió diciendo eso cuando
     el botón pasó a «Reservar mi lugar» (14/10). Va el nombre corto: un botón
     no lleva «veganos». */
  w.cta_aria = w.cta_texto + ': ' + w.tipo_texto + ' de ' + (w.nombre_enlace || w.nombre_corto || w.nombre);
  // «Comprás la entrada y ya está» iba fijo en /pastas y seguía ahí con el
  // botón yendo a WhatsApp (14/10).
  w.tiene_compra = (!ventaMuda(w.estado) && w.link_compra) ? 'si' : 'no';
  w.nota_compra = w.tiene_compra === 'si'
    ? 'Con la compra de la entrada ya tenés tu lugar. Con tarjeta podés pagar en hasta 12 cuotas. Si preferís, coordinamos por WhatsApp.'
    : 'Escribinos por WhatsApp: te confirmamos el lugar y coordinamos el pago.';
  if (w.segunda_fecha && w.segunda_fecha.texto && !fechaLlena(w.segunda_fecha) && w.estado !== 'sin-fecha') {
    // Con otro horario se dice cuál: «también el jueves 4» se leía a la misma hora.
    const otroHorario = horarioDe(w.segunda_fecha, w.hora);
    w.linea += ' · también ' + elDia(w.segunda_fecha.texto) + (otroHorario !== w.hora ? ', ' + otroHorario : '');
  }
  /* En /talleres cada fecha tiene su botón de compra: el de noche y el de la
     mañana siguiente son dos entradas distintas (26/12). Con una sola fecha
     alcanza la línea de siempre con su botón. */
  const variasFechas = w.tiene_segunda === 'si' && !ventaMuda(w.estado);
  // Cada renglón termina en «Comprar» cuando lleva a la entrada; sin link de venta o llena, no lo promete.
  w.opciones_html = variasFechas ? conComprar(w.fechas_html) : '';
  // /pastas usa la misma lista: ahí también cada fecha se compra por separado.
  if (variasFechas) w.fechas_html = w.opciones_html;
  w.linea_ficha = variasFechas ? [w.precio_texto, w.cupos_texto].filter(Boolean).join(' · ') : w.linea;
}

// llms.txt nombraba los talleres como «se abren según la demanda» aunque
// tuvieran fecha (14/10). Acá van los que tienen fecha; pastas tiene bloque propio.
datos.talleres_sin_fecha_llms = MES_PROX ? 'Los que no tienen fecha vuelven en ' + MES_PROX + '.'
  : 'Los que no tienen fecha se abren según la demanda.';
datos.talleres_estado_llms = Object.keys(datos.talleres).filter(function (id) {
  const w = datos.talleres[id];
  return id !== 'pastas-sin-gluten' && w.publicar !== false && ((w.estado !== 'sin-fecha' && w.fecha_iso) || (w.mes_sin_dia && !MES_PROX));
}).map(function (id) {
  return '\n  ' + datos.talleres[id].nombre + ': ' + datos.talleres[id].resumen_texto + '.';
}).join('');

const abiertos = datos.curso.grupos.filter(function (g) { return g.estado === 'abierto'; });
// El grupo quincenal lo dice: «Sábados 15:00–18:30» se leía como semanal (14/10).
const rotuloGrupo = function (g) {
  return g.nombre + ' ' + g.horario.replace(' a ', '–').replace(' h', '') +
    (g.frecuencia === 'quincenal' ? ', ' + (g.ritmo_corto || g.ritmo || 'cada quince días') : '');
};
/* Con grupos que arrancan en meses distintos (febrero y marzo 2027) la lista
   se corta por mes: los seis seguidos eran una sola «oración» de 43 palabras. */
const mesDeInicio = function (g) {
  const m = String(g.inicio_texto).match(/ de ([a-zé]+)(?: de \d{4})?$/);
  return m ? m[1] : '';
};
const mesesAbiertos = abiertos.map(mesDeInicio).filter(function (m, i, a) { return m && a.indexOf(m) === i; });
datos.curso.grupos_abiertos_texto = !abiertos.length ? 'Próxima edición a confirmar'
  : abiertos.length > 3 && mesesAbiertos.length > 1
  ? mesesAbiertos.map(function (m) {
      return 'En ' + m + ': ' + abiertos.filter(function (g) { return mesDeInicio(g) === m; }).map(rotuloGrupo).join(' · ') + '.';
    }).join(' ')
  : abiertos.map(rotuloGrupo).join(' · ');
datos.curso.inicio_texto = abiertos.length ? abiertos[0].inicio_texto : 'Próxima edición a confirmar';
// La etiqueta de esa fila estaba escrita a mano como "Grupo abierto": con dos
// grupos quedaba en singular, y sin ninguno anunciaba un grupo abierto que no
// existe ("Grupo abierto: Próxima edición a confirmar").
datos.curso.grupos_label = abiertos.length === 0 ? 'Grupos'
  : abiertos.length === 1 ? 'Grupo abierto' : 'Grupos abiertos';
// La tabla de horarios de /contacto se generaba a mano y quedó publicando los
// días de una edición ya terminada. Ahora sale de los grupos abiertos.
// "3 cuotas de $4.800" -> "3 de $4.800": la etiqueta de la comanda dice "Mes a mes".
// Ojo con la historia de esta clave: se calculaba en cada build y no la usaba
// ninguna página. La comanda mostraba la cuota de tarjeta bajo la etiqueta
// "En cuotas", así que la opción de pagar en tres meses no figuraba en el sitio.
datos.curso.cuotas_corto = String(datos.curso.precio_cuotas || '').replace(' cuotas ', ' ');
// La cuota con tarjeta es la más chica, pero no reemplaza a la otra: van las dos.
// "hasta 12 cuotas de $1.016" -> "12 de $1.016".
/* Sin cuotas con tarjeta confirmadas (20/10), los textos que las nombraban
   muestran el pago mes a mes. */
const pt = String(datos.curso.precio_tarjeta || '').trim();
// Las tres formas de pago juntas arriba (23/11): el mes a mes aparecía recién
// en la boleta, al final de la página.
datos.curso.precio_hero_frase = pt
  ? '. Con tarjeta son ' + pt + '. Mes a mes son ' + datos.curso.precio_cuotas
  : '. Si pagás mes a mes, son ' + datos.curso.precio_cuotas;
datos.curso.tarjeta_li_html = pt ? '<li>Con tarjeta son ' + escapar(pt) + '.</li>' : '';
datos.curso.tarjeta_fila_html = pt ? '<li><strong>Con tarjeta</strong><span>' + escapar(pt) + '</span></li>' : '';
datos.curso.precio_destacado = datos.curso.precio_total;
datos.curso.precio_destacado_nota = pt
  ? 'Con tarjeta son ' + pt + '. Mes a mes son ' + datos.curso.precio_cuotas + '.'
  : 'El curso completo, o ' + datos.curso.precio_cuotas;
// llms.txt nombraba solo el contado y las 3 cuotas: faltaba la tarjeta, que la
// página del curso muestra (23/11). El destacado es el total, como en /curso (24/12).
datos.curso.precio_llms = datos.curso.precio_total + ' al contado' +
  (pt ? ', ' + pt + ' con tarjeta' : '') + ' o ' + datos.curso.precio_cuotas;
datos.curso.cuotas_tarjeta_corto = String(datos.curso.precio_tarjeta || '')
  .replace(/^hasta\s+/, '').replace(' cuotas ', ' ');
datos.curso.horarios_html = abiertos.length
  ? abiertos.map(function (g) {
      return '<tr><th scope="row">' + escapar(g.nombre) + '</th><td>' +
        escapar(g.horario.replace(' a ', ' – ')) + (g.frecuencia === 'quincenal' ? ', ' + (g.ritmo_corto || g.ritmo || 'cada quince días') : '') + '</td></tr>';
    }).join('')
  // Sin grupos abiertos la tabla queda vacía y /contacto la oculta: la línea
  // de abajo ya dice que la próxima edición no tiene fecha.
  : '';
datos.curso.inicio_iso = abiertos.length ? abiertos[0].inicio_iso : '';
// Hasta cuándo se puede anotar: arranca de a un grupo, así que el curso deja de
// estar abierto recién cuando empieza el último. Lo usa data-vence-iso.
datos.curso.vence_iso = abiertos.length
  ? abiertos.map(function (g) { return g.inicio_iso; }).sort().pop()
  : '';
datos.curso.calendario = abiertos.length
  ? linkCalendario('Primera clase — Curso de Clorofila', abiertos[0].inicio_iso,
      abiertos[0].horario.split(' a ')[0], abiertos[0].horario.split(' a ')[1].replace(' h', ''),
      'Primera clase del curso de tres meses de Clorofila, en Parque Rodó.')
  : '';
// Un botón por grupo: con uno solo, quien se anotó al grupo del jueves agendaba el miércoles.
datos.curso.calendario_html = abiertos.map(function (g) {
  return botonCalendario(linkCalendario('Primera clase — Curso de Clorofila', g.inicio_iso,
      g.horario.split(' a ')[0], g.horario.split(' a ')[1].replace(' h', ''),
      'Primera clase del curso de tres meses de Clorofila, en Parque Rodó.'),
    'Agendar la primera clase del ' + String(g.inicio_texto).replace(/^arranca el /i, ''));
}).join('\n      ');
datos.curso.estado = abiertos.length ? 'abierto' : 'sin-fecha';

// Cuando no hay edición abierta, la web deja de pedir una inscripción que no
// existe y pasa sola a juntar lista de espera. Nadie tiene que acordarse.
/* Desde el 18/10 el curso se vendía en Tikzet; desde el 9/11 la inscripción
   es el formulario propio de Tally (0V7yvB), el mismo para los tres grupos.
   Si todos los grupos abiertos tienen su link, la inscripción es ahí y no por
   WhatsApp. El nombre vendeTikzet quedó de antes. */
const vendeTikzet = abiertos.length > 0 && abiertos.every(function (g) { return g.link; });
datos.curso.cta_texto = vendeTikzet ? 'Inscribirme'
  : abiertos.length ? 'Reservar mi lugar' : 'Avisarme de la próxima edición';
// El botón de la barra de /curso decía "Reservar" con la inscripción cerrada y
// llevaba a la lista de espera. Mismo criterio que el tapeo y los talleres.
datos.curso.nav_cta = vendeTikzet ? 'Inscribirme' : abiertos.length ? 'Reservar' : 'Avisame';
// Con edición abierta se reserva por WhatsApp, que es como se reserva de verdad.
// Sin edición abierta, el formulario pasa a ser la lista de espera.
datos.curso.cta_link = vendeTikzet ? '#inscribirme' : abiertos.length
  ? waBase + encodeURIComponent(abiertos.length === 1
      ? 'Hola Leonardo, quiero reservar mi lugar en el curso, en el grupo de los ' +
        String(abiertos[0].nombre).toLowerCase() + ' de ' + abiertos[0].horario.replace(' h', '') + '.'
      : 'Hola Leonardo, quiero reservar mi lugar en el curso. Me interesa el grupo de los ' +
        conO(abiertos.map(function (g, i) {
          return (i ? 'el de los ' : '') + String(g.nombre).toLowerCase() + ' de ' + g.horario.replace(' h', '');
        })) + '.')
  : enlace(datos.curso.espera_link);
// El botón redondo de al lado es para preguntar, no para reservar: siempre va a
// WhatsApp, también cuando no hay edición abierta y el botón grande lleva al
// formulario. Sin esto mandaba un chat en blanco y Leo no sabía de qué venía.
datos.curso.wa_link = waBase + encodeURIComponent(
  'Hola Leonardo, tengo una pregunta sobre el curso de cocina.'
);
datos.curso.cta_nota = vendeTikzet
  ? 'Elegís tu grupo y la forma de pago en el formulario de inscripción. Después te llega un mail con la confirmación.'
  : abiertos.length
  ? 'Te escribimos por WhatsApp en menos de 24 h para confirmar tu lugar.'
  // Sin edición abierta, la bajada y la línea de grupos ya lo dicen: una
  // tercera vez debajo del botón sobraba. Queda vacía y la página la oculta.
  : '';
// La barra fija y los botones que llevan a #inscribirme no abren otra pestaña.
datos.curso.cta_target = vendeTikzet ? '_self' : '_blank';
/* Donde la página no muestra los grupos, van los tres links con su día y su
   hora. Sin venta en Tikzet queda el botón de siempre. */
/* Con los grupos de febrero y de marzo son seis (17/11): seis botones que
   llevan al mismo formulario, dos de ellos «Miércoles» con distinto horario.
   Si todos van al mismo link, va uno solo y el grupo se elige en el formulario. */
const unSoloLink = abiertos.length > 3 && abiertos.every(function (g) { return g.link === abiertos[0].link; });
function botonesDeCompra(clase) {
  if (vendeTikzet && unSoloLink) {
    return '<a href="' + enlace(abiertos[0].link) + '" target="_blank" rel="noopener noreferrer" class="' + clase +
      '" data-producto="curso">' + escapar(datos.curso.cta_texto) + '</a>';
  }
  if (!vendeTikzet) {
    return '<a href="' + enlace(datos.curso.cta_link) + '" target="_blank" rel="noopener noreferrer" class="' + clase +
      '" data-producto="curso">' + escapar(datos.curso.cta_texto) + '</a>';
  }
  return abiertos.map(function (g) {
    const cuando = String(g.nombre) + ' de ' + g.horario.replace(' h', '');
    return '<a href="' + enlace(g.link) + '" target="_blank" rel="noopener noreferrer" class="' + clase +
      '" data-producto="curso" aria-label="' + escapar('Inscribirme en el grupo de los ' + cuando.toLowerCase()) + '">' +
      escapar(cuando) + '</a>';
  }).join('');
}
datos.curso.compra_html = botonesDeCompra('btn btn-primario');
datos.curso.compra_linea_html = botonesDeCompra('btn btn-linea');
datos.curso.pago_frase = vendeTikzet
  ? 'Te inscribís en el formulario y elegís cómo pagar: el curso completo, por mes o en cuotas con tarjeta.'
  : 'Se paga por transferencia, Abitab, RedPagos o Mercado Pago.';
/* Un grupo que ya empezó no «arranca»: la tarjeta decía «Grupo cerrado ·
   Arranca el miércoles 7 de octubre» durante toda la edición. */
function inicioDeGrupo(g) {
  return esPasado(g.inicio_iso) ? String(g.inicio_texto).replace(/^arranca el /i, 'Empezó el ') : g.inicio_texto;
}
for (const g of datos.curso.grupos) {
  datos.curso['grupo_' + g.id + '_estado_texto'] = g.estado === 'abierto' ? 'Abierto' : 'Grupo cerrado';
  datos.curso['grupo_' + g.id + '_inicio'] = inicioDeGrupo(g);
}

// Los bloques de grupo se dibujan solos. Antes estaban escritos a mano, uno por
// día, así que cambiar de edición obligaba a editar curso.html y a acordarse de
// los placeholders de cada id: si un grupo desaparecía del JSON, el build se
// caía por un `curso.grupo_martes_inicio` que ya no existía.
/* Un grupo que ya empezó no se muestra (13/10): con la edición de octubre en
   marcha, /curso seguía mostrando «Grupo cerrado — Empezó el miércoles 7»,
   una fecha pasada en la página que vende la próxima. */
/* Leo, 17/11: «si ponés febrero y marzo separado, así no queda todo junto».
   Con grupos que arrancan en meses distintos, cada mes lleva su título y sus
   tarjetas debajo. Con un solo mes no se agrega nada. */
const visibles = datos.curso.grupos.filter(function (g) { return g.estado !== 'cerrado'; });
const mesLargo = function (g) { const m = String(g.inicio_texto).match(/ de ([a-zé]+ de \d{4})$/); return m ? m[1] : ''; };
const separarPorMes = visibles.map(mesLargo).filter(function (m, i, a) { return m && a.indexOf(m) === i; }).length > 1;
datos.curso.grupos_html = visibles.map(function (g, i) {
  const mes = mesLargo(g);
  const titulo = separarPorMes && mes && (i === 0 || mesLargo(visibles[i - 1]) !== mes)
    ? '<h3 class="grupos-mes">Grupos que empiezan en ' + escapar(mes) + '</h3>' : '';
  return titulo + '<article class="grupo" data-estado="' + escapar(g.estado) + '">' +
    '<p class="grupo-estado">' + escapar(g.estado === 'abierto' ? 'Abierto' : 'Grupo cerrado') + '</p>' +
    '<p class="grupo-dia">' + escapar(g.nombre) + '</p>' +
    '<p class="grupo-hora">' + escapar(g.horario) + '</p>' +
    '<p class="grupo-inicio">' + escapar(inicioDeGrupo(g)) + '</p>' +
    (g.detalle ? '<p class="grupo-detalle">' + escapar(detalleConFechas(g)) + '</p>' : '') +
    /* Cada grupo abierto reserva por su cuenta. Con un botón único para los
       dos, el mensaje llegaba diciendo "me interesa el grupo de Miércoles ·
       Jueves" y había que preguntar cuál era antes de poder confirmar nada. */
    (g.estado === 'abierto' && g.link
      ? '<a class="grupo-cta" href="' + enlace(g.link) + '" target="_blank" rel="noopener noreferrer" data-producto="curso">' +
        'Inscribirme en este grupo</a>'
      : g.estado === 'abierto'
      ? '<a class="grupo-cta" href="' + enlace(waBase + encodeURIComponent(
          'Hola Leonardo, quiero reservar mi lugar en el curso, en el grupo de los ' +
          String(g.nombre).toLowerCase() + ' de ' + g.horario.replace(' h', '') + '.')) +
        '" target="_blank" rel="noopener noreferrer" data-producto="curso">' +
        'Reservar este grupo</a>'
      : '') +
    '</article>';
}).join('');

// Textos que nombraban los días a mano ("martes y miércoles o sábados").
function enumerar(lista) {
  if (lista.length <= 1) return lista.join('');
  return lista.slice(0, -1).join(', ') + ' y ' + lista[lista.length - 1];
}
const nombres = datos.curso.grupos.map(function (g) { return g.nombre; });
datos.curso.horarios_texto = nombres.join(' · ');
datos.curso.dias_texto = enumerar(nombres.map(function (n) { return n.toLowerCase(); }));
datos.curso.edicion_titulo = 'Edición ' + String(datos.curso.edicion).toLowerCase();
// La tarjeta del precio vende la próxima edición cuando la actual ya empezó:
// encabezarla con «Edición octubre» contradecía el botón de abajo.
datos.curso.boleta_titulo = abiertos.length ? datos.curso.edicion_titulo : 'Precio y formas de pago';
// La etiqueta «Edición octubre 2026» del programa quedaba al lado de «Próxima
// edición a confirmar». Sin edición abierta queda vacía y la página la oculta.
datos.curso.edicion_chip = abiertos.length ? datos.curso.edicion_titulo : '';
// El recuadro de precio del programa: «Inscribite al curso · Octubre 2026»
// encima de un botón que anota para la próxima edición.
datos.curso.precio_titulo = abiertos.length ? 'Inscribite al curso' : 'Precio y formas de pago';
datos.curso.inscripcion_titulo = 'Inscripción · ' + datos.curso.edicion;
// Decía "3 meses · miércoles y jueves · 12 encuentros": el "y" hacía parecer
// que se cursa los dos días, o sea el doble de carga de la real. Son dos
// grupos y se elige uno. Los días ya están en la línea de abajo, así que acá
// va la carga horaria y nada más: 12 clases de 2 h son 24 h, que es lo que
// declara courseWorkload en el schema.
datos.curso.porclase_texto = '3 meses · 12 clases de 2 horas, una por semana';

/* Un grupo puede ser quincenal (la edición de marzo 2027 suma el segundo y el
   cuarto sábado de cada mes, con encuentros más largos). Todo lo que decía
   «una por semana» para el curso entero se arma acá, para que no quede
   diciendo semanal de un grupo que no lo es.
   Cuenta todos los grupos de la edición, también los que ya empezaron: el
   curso sigue teniendo esos grupos. Contaba solo los abiertos, y el 12/3/2027,
   con miércoles y jueves ya empezados, la boleta iba a decir «Son tres meses.
   , 12 clases» y el programa «Los grupos de  tienen una clase por semana». */
const enJuego = datos.curso.grupos;
const quincenal = enJuego.filter(function (g) { return g.frecuencia === 'quincenal'; })[0];
/* El intensivo (febrero 2027) da las mismas 12 clases en cuatro semanas, tres
   por semana. No es semanal ni quincenal: tiene sus propias frases. */
const intensivo = enJuego.filter(function (g) { return g.frecuencia === 'intensivo'; })[0];
const semanales = enJuego.filter(function (g) { return g.frecuencia !== 'quincenal' && g.frecuencia !== 'intensivo'; });
const NUM = { 1: 'un', 2: 'dos', 3: 'tres', 4: 'cuatro', 5: 'cinco', 6: 'seis', 7: 'siete', 8: 'ocho' };
const semanasIntensivo = intensivo && intensivo.fin_iso
  ? Math.round((new Date(intensivo.fin_iso + 'T00:00:00') - new Date(intensivo.inicio_iso + 'T00:00:00')) / (7 * 864e5))
  : 4;
const frasesIntensivo = intensivo
  ? 'El intensivo tiene las mismas ' + (intensivo.clases || 12) + ' clases en ' + (NUM[semanasIntensivo] || semanasIntensivo) +
    ' semanas, tres por semana.'
  : '';
function duracion(g) {
  const h = String(g.horario).replace(' h', '').split(' a ').map(function (x) {
    const p = x.trim().split(':'); return Number(p[0]) * 60 + Number(p[1] || 0);
  });
  const min = h[1] - h[0];
  const horas = Math.floor(min / 60);
  return horas + (min % 60 === 30 ? ' horas y media' : horas === 1 ? ' hora' : ' horas');
}
function conO(lista) {
  if (lista.length <= 1) return lista.join('');
  return lista.slice(0, -1).join(', ') + ' o ' + lista[lista.length - 1];
}
// Dos grupos el mismo día (miércoles de mañana y de noche) se nombran una vez.
const losDias = function (gs) {
  const vistos = [];
  gs.forEach(function (g) { const n = 'los ' + g.nombre.toLowerCase(); if (vistos.indexOf(n) === -1) vistos.push(n); });
  return enumerar(vistos);
};
datos.curso.horarios_chip_calc = intensivo ? '3 meses, o ' + (NUM[semanasIntensivo] || semanasIntensivo) + ' semanas en el intensivo'
  : quincenal ? '3 meses · semanal o quincenal' : '3 meses · una clase por semana';
// La frase de la boleta de /curso, sin la parte de lo incluido.
// Leo lo dice así en el texto del curso 2027: «segundo y cuarto sábado de cada mes».
const ritmoQuincenal = quincenal ? (quincenal.ritmo || 'cada quince días') : '';
// El mes en que las fechas se corren (marzo de 2027, por Semana de Turismo).
// Se retira sola cuando el grupo ya empezó.
const notaQuincenal = quincenal && quincenal.nota_fechas && quincenal.estado === 'abierto' ? ' ' + quincenal.nota_fechas : '';
datos.curso.cursada_boleta = intensivo
  // «El curso dura tres meses» no vale para el intensivo: los tres meses van con cada grupo.
  ? [
      semanales.length ? (semanales.length > 1 ? 'Los grupos de ' : 'El grupo de ') + losDias(semanales) +
        (semanales.length > 1 ? ' tienen' : ' tiene') + ' 12 clases de 2 horas, una por semana, durante tres meses.' : '',
      quincenal ? 'El de ' + losDias([quincenal]) + ' tiene ' + quincenal.clases + ' encuentros de ' + duracion(quincenal) + ', ' + ritmoQuincenal + '.' + notaQuincenal + (quincenal.formato ? ' ' + quincenal.formato : '') : '',
      frasesIntensivo
    ].filter(Boolean).join(' ')
  : quincenal && semanales.length
  ? 'El curso dura tres meses. ' + (semanales.length > 1 ? 'Los grupos de ' : 'El grupo de ') + losDias(semanales) +
    (semanales.length > 1 ? ' tienen' : ' tiene') + ' 12 clases de 2 horas, una por semana. ' +
    'El de ' + losDias([quincenal]) + ' tiene ' + quincenal.clases + ' encuentros de ' + duracion(quincenal) + ', ' + ritmoQuincenal + '.' + notaQuincenal + (quincenal.formato ? ' ' + quincenal.formato : '')
  : quincenal
  ? 'Son tres meses: ' + quincenal.clases + ' encuentros de ' + duracion(quincenal) + ', ' + ritmoQuincenal + ', ' +
    losDias([quincenal]) + '.'
  : 'Son 12 clases de 2 horas, una por semana, durante tres meses.';
// La bajada de /programa. Con un solo grupo semanal va en singular.
datos.curso.cursada_programa = intensivo
  ? [
      semanales.length ? (semanales.length > 1 ? 'Los grupos de ' : 'El grupo de ') + losDias(semanales) +
        (semanales.length > 1 ? ' tienen' : ' tiene') + ' una clase por semana, 12 en total.' : '',
      quincenal ? 'El de ' + losDias([quincenal]) + ' tiene ' + quincenal.clases + ' encuentros más largos, ' + ritmoQuincenal + '.' + notaQuincenal : '',
      frasesIntensivo,
      'Cada clase se apoya en la anterior.'
    ].filter(Boolean).join(' ')
  : quincenal
  ? (semanales.length > 1
      // Dos grupos el mismo día (miércoles de febrero y de marzo) se nombran una vez.
      ? 'Los grupos de ' + losDias(semanales) + ' tienen una clase por semana, 12 en total. '
      : semanales.length
      ? 'El grupo de los ' + semanales[0].nombre.toLowerCase() + ' tiene una clase por semana, 12 en total. '
      : '') +
    (semanales.length ? 'El de los ' : 'El grupo de los ') + quincenal.nombre.toLowerCase() + ' tiene ' +
    quincenal.clases + ' encuentros más largos, ' + ritmoQuincenal + '.' + notaQuincenal + ' Cada mes se apoya en el anterior.'
  : 'Los grupos —' + datos.curso.grupos.map(function (g) { return g.nombre.toLowerCase(); }).join(' y ') +
    '— cursan cada uno 12 clases, una por semana, y cada mes se apoya en el anterior.';

/* El hero y la boleta de /curso hablan en oraciones y no en rótulos: Leo
   pidió el 30/9 que el ticket se lea como texto y no como planilla. Estas dos
   frases dicen cuándo arranca y qué grupos hay, con los grupos abiertos. */
const sinArranca = function (g) { return g.inicio_texto.replace(/^arranca el /i, ''); };
const mesDe = function (g) { const m = sinArranca(g).match(/ de ([a-zé]+(?: de \d{4})?)$/); return m ? m[1] : ''; };
const porMes = [];
abiertos.forEach(function (g) {
  const m = mesDe(g);
  let e = porMes.filter(function (x) { return x.mes === m; })[0];
  if (!e) { e = { mes: m, grupos: [] }; porMes.push(e); }
  e.grupos.push(g);
});
const mismoMes = abiertos.length > 1 && mesDe(abiertos[0]) &&
  abiertos.every(function (g) { return mesDe(g) === mesDe(abiertos[0]); }) ? mesDe(abiertos[0]) : '';
datos.curso.inicio_frase = abiertos.length === 0 ? 'La próxima edición todavía no tiene fecha.'
  : abiertos.length === 1 ? abiertos[0].inicio_texto + '.'
  /* Lo que ordena la lista va primero. Decía «Arranca el miércoles 10, el
     jueves 11 o el sábado 13 de marzo, según el grupo.»: no decía qué
     arrancaba, y que eran opciones se sabía recién en la última palabra
     (Leo, 10/11: «queda raro»). Si todos arrancan el mismo mes, el mes se
     dice una sola vez, al final de la fecha. */
  : mismoMes
  ? 'Los ' + ({ 2: 'dos', 3: 'tres', 4: 'cuatro' }[abiertos.length] || abiertos.length) + ' grupos empiezan en ' + mismoMes + ': el ' +
    enumerar(abiertos.map(function (g, i) {
      return (i ? 'el ' : '') + sinArranca(g).replace(/ de [a-zé]+( de \d{4})?$/, '');
    })) + '.'
  /* Grupos de febrero y de marzo (17/11): una oración por mes. En una sola,
     con las seis fechas, pasaba de 40 palabras. */
  : porMes.length > 1 && porMes.every(function (m) { return m.mes; })
  ? porMes.map(function (m, i) {
      const n = m.grupos.length;
      const cuenta = i === 0
        ? (n === 1 ? 'Un grupo empieza' : NUM[n].charAt(0).toUpperCase() + NUM[n].slice(1) + ' grupos empiezan')
        : (n === 1 ? 'Otro empieza' : 'Otros ' + NUM[n] + ' empiezan');
      return cuenta + ' en ' + m.mes + ': el ' + enumerar(m.grupos.map(function (g, j) {
        return (j ? 'el ' : '') + sinArranca(g).replace(/ de [a-zé]+( de \d{4})?$/, '');
      })) + '.';
    }).join(' ')
  : 'Cada grupo empieza en una fecha distinta: el ' + conO(abiertos.map(function (g, i) {
      return (i ? 'el ' : '') + sinArranca(g);
    })) + '.';
datos.curso.cuando = abiertos.length === 0 ? 'Próxima edición a confirmar'
  : mismoMes ? 'Empieza en ' + mismoMes : 'Inscripciones abiertas';
// Versión corta para los rótulos. Con varios grupos decía «Arranca el 10, el 11 o
// el 13»: sin sujeto, la forma que Leo marcó el 10/11 (regla 17 de la guía).
datos.curso.inicio_corto = porMes.length > 1 && porMes.every(function (m) { return m.mes; })
  ? 'Arranca en ' + conO(porMes.map(function (m, i) {
      return (i ? 'en ' : '') + (i < porMes.length - 1 ? m.mes.replace(/ de \d{4}$/, '') : m.mes);
    }))
  : abiertos.length > 1
  ? 'Los grupos empiezan el ' + enumerar(abiertos.map(function (g, i) {
      const t = sinArranca(g).replace(/^\S+\s+/, '');
      return (i ? 'el ' : '') + (mismoMes ? t.replace(/ de [a-zé]+( de \d{4})?$/, '') : t);
    })) + (mismoMes ? ' de ' + mismoMes : '')
  : datos.curso.inicio_texto;
const unGrupo = function (g) {
  return 'los ' + g.nombre.toLowerCase() + ' de ' + g.horario.replace(' h', '') +
    ', desde el ' + sinArranca(g).replace(/^\S+\s+/, '');
};
datos.curso.grupos_frase = abiertos.length === 0 ? 'La próxima edición todavía no tiene fecha.'
  : abiertos.length === 1 ? 'El grupo abierto es el de ' + unGrupo(abiertos[0]) + '.'
  : abiertos.length > 3 && porMes.length > 1
  ? 'Hay ' + (NUM[abiertos.length] || abiertos.length) + ' grupos: ' + enumerar(porMes.map(function (m, i) {
      return (NUM[m.grupos.length] || m.grupos.length) + (i ? ' en ' : (m.grupos.length === 1 ? ' empieza en ' : ' empiezan en ')) +
        m.mes.replace(/ de \d{4}$/, '');
    })) + '. Elegís uno en el formulario.'
  : 'Hay ' + ({ 2: 'dos', 3: 'tres' }[abiertos.length] || abiertos.length) + ' grupos: ' +
    (abiertos.length > 2
      // Con tres, la oración con las fechas pasaba de 40 palabras. Las fechas
      // ya están en inicio_frase: acá van los días y los horarios.
      ? enumerar(abiertos.map(function (g) { return g.nombre.toLowerCase() + ' de ' + g.horario.replace(' h', ''); }))
      : abiertos.map(unGrupo).join(', o ')) + '.';

// La cantidad de horarios se dice en palabras, y cambia si son dos o tres.
const cuantos = nombres.length === 1 ? 'un horario' : (NUM[nombres.length] || nombres.length) + ' horarios';
datos.curso.intro_grupos = abiertos.length
  ? 'Es el mismo programa en ' + cuantos + '. Los grupos son chicos a propósito, para que puedas cocinar, preguntar y que Leonardo te corrija a vos.'
  : 'La próxima edición todavía no tiene fecha. Cuando abra, te avisamos los días y los horarios. Los grupos son chicos a propósito, para que puedas cocinar, preguntar y que Leonardo te corrija a vos.';
datos.curso.grupos_titulo = abiertos.length ? 'Grupos y horarios.' : 'Próxima edición.';
// /gracias?p=espera: quien se anota en la lista de espera con una edición ya
// abierta pide la siguiente. La fila decía «Arranca el miércoles 10…», como si
// se hubiera anotado en esa.
datos.curso.espera_frase = abiertos.length
  ? 'La edición de ' + String(datos.curso.edicion).toLowerCase().replace(/ (\d{4})$/, ' de $1') +
    ' ya está abierta. Te avisamos cuando abra la siguiente.'
  : 'La próxima edición todavía no tiene fecha. Te avisamos cuando abra.';
// El recuadro del final de los doce artículos decía «te avisamos cuando abra
// la próxima edición» con la de marzo de 2027 ya abierta (14/10).
datos.curso.aviso_articulos_html = (abiertos.length
  ? 'La edición de ' + String(datos.curso.edicion).toLowerCase().replace(/ (\d{4})$/, ' de $1') +
    ' ya tiene inscripciones abiertas. Si no podés en esa, dejanos tu mail y te avisamos cuando abra la siguiente'
  : 'Dejanos tu mail y te avisamos cuando abra la próxima edición') +
  ' y cuando haya fecha de <a href="/talleres" class="enlace-vivo">los talleres</a>.';

// El cierre cambia entero según haya edición abierta o no.
// El espacio antes del <br> es a propósito: sin él, el texto que lee Google
// dice "Empezá enoctubre". No cambia cómo se ve.
datos.curso.cierre_titulo_html = abiertos.length
  ? 'Preguntanos <br>lo que quieras.'
  : 'La próxima edición <br>todavía no tiene fecha.';
datos.curso.cierre_bajada = abiertos.length
  ? 'Contanos qué estás buscando y te decimos si este curso te sirve. Te contesta Leonardo.'
  // El título ya dice que la edición arrancó: la bajada no lo repite.
  : 'Dejanos tus datos y te avisamos cuando abra. Te contesta Leonardo.';

// El resumen que leen los modelos de lenguaje en llms.txt. Antes decía a mano
// "los grupos de martes y miércoles ya empezaron", que quedó falso apenas
// cambió la edición.
// Cada grupo con la fecha de su primera clase, sin «arranca»: así la línea sigue
// siendo cierta después de que empieza, hasta el próximo build.
datos.curso.resumen_grupos = abiertos.length
  ? (abiertos.length === 1 ? 'Grupo: ' : 'Grupos: ') +
    abiertos.map(function (g) {
      return g.nombre + ' ' + g.horario.replace(' a ', '–').replace(' h', '') +
        ', con primera clase el ' + String(g.inicio_texto).replace(/^arranca el /i, '');
    }).join('; ') + '.'
  : 'La próxima edición todavía no tiene fecha. Podés dejar tu mail y te avisamos cuando abra.';
// «Edición octubre 2026.» en llms.txt solo mientras esa edición se puede comprar.
datos.curso.edicion_llms = abiertos.length ? 'Edición ' + String(datos.curso.edicion).toLowerCase() + '. ' : '';

// La FAQ de la cursada se arma con los grupos reales, para que no quede
// prometiendo horarios de una edición que ya pasó.
/* Decía "12 clases semanales por grupo", que se lee como doce clases por
   semana: el mismo malentendido de carga horaria que Leo marcó en la chip del
   hero. Son 12 clases en total, una por semana, de dos horas. */
// Con todos los grupos empezados no ofrece elegir uno: la FAQ decía «Elegís
// el grupo de miércoles o jueves» y recién después «esta edición empezó» (9/10).
const todosEmpezados = datos.curso.grupos.length &&
  datos.curso.grupos.every(function (g) { return esPasado(g.inicio_iso); });
datos.curso.faq_cursada = todosEmpezados || !abiertos.length
  // Sin las fechas de la edición en marcha (13/10): era una fecha pasada en
  // la respuesta que lee quien llega por Google.
  ? 'Son 3 meses: 12 clases de 2 horas, una por semana. La próxima edición todavía no tiene fecha: cuando abra, te avisamos los días y los horarios.'
  : (quincenal || intensivo ? datos.curso.cursada_boleta : 'Son 3 meses: 12 clases de 2 horas, una por semana.') + ' ' + (function () {
    /* Seguía diciendo «Arrancan el miércoles 7 y el jueves 8» con la edición
       ya en marcha: es la respuesta que lee quien llega por Google.
       Se elige solo entre los grupos abiertos: con el de los miércoles ya
       empezado, ofrecía elegirlo igual (14/10). */
    const dia = function (g) { return g.inicio_texto.toLowerCase().replace(/^arranca el /, ''); };
    const horario = function (g) { return g.horario.replace(' h', ''); };
    const eleccion = abiertos.length > 1
      ? 'Los horarios son ' + enumerar(abiertos.map(function (g) {
          return g.nombre.toLowerCase() + ' de ' + horario(g);
        })) + '. '
      : 'Queda abierto el grupo de los ' + abiertos[0].nombre.toLowerCase() + ', de ' + horario(abiertos[0]) + '. ';
    if (abiertos.length === 1) return eleccion + 'Empieza el ' + dia(abiertos[0]) + '.';
    // Con grupos en dos meses, la lista de horarios y la de fechas juntas pasaban de 60 palabras.
    if (abiertos.length > 3 && porMes.length > 1) return datos.curso.inicio_frase;
    return eleccion + (mismoMes ? 'Los grupos empiezan en ' + mismoMes + ': el ' : 'Los grupos empiezan el ') +
      enumerar(abiertos.map(function (g, i) {
        return (i ? 'el ' : '') + (mismoMes ? dia(g).replace(/ de [a-zé]+( de \d{4})?$/, '') : dia(g));
      })) + '.';
  })();

/* El chip decía "3 modalidades" a mano: quedó de la edición de agosto, que
   tenía tres grupos. Pero además la palabra estaba mal: lo que hay son
   horarios del mismo curso -miércoles a la mañana y jueves a la noche, los dos
   semanales de 12 encuentros- y "modalidades" hacía esperar programas
   distintos. La intensiva de 6 clases existe, pero es otra edición y ya
   empezó; la de los sábados es del año que viene. Ninguna de las dos se vende
   hoy, así que la página no las nombra. */
/* Decía "3 meses · 2 horarios" y Leo lo marcó: parece más carga horaria de la
   real, como si fueran dos clases por semana. Son dos horarios entre los que se
   elige uno. La chip pasa a decir la frecuencia, que es lo que tranquiliza a
   quien calcula si le da el tiempo; cuántos grupos hay se dice en la ficha de
   reserva, que es donde se elige. */
datos.curso.horarios_chip = datos.curso.horarios_chip_calc;

/* "Grupos reducidos" no dice nada: cada quien imagina un número distinto y
   quien duda si va a poder preguntar en clase se queda con la duda. El cupo
   está en ofertas.json desde que Leo lo confirmó; acá se arma la frase. Si los
   dos grupos tienen distinto tamaño se dice el mayor, que es el peor caso. */
(function () {
  const cupos = datos.curso.grupos.map(function (g) { return g.cupos_total; }).filter(Boolean);
  // El grupo se abre con cupos_min y estira hasta cupos_total (Leo, 12/9: «de 12 a 15
  // personas por grupo»). Decir solo el piso hacía creer que el techo era 12.
  const minimos = datos.curso.grupos.map(function (g) { return g.cupos_min; }).filter(Boolean);
  const max = cupos.length ? Math.max.apply(null, cupos) : 0;
  const min = minimos.length ? Math.min.apply(null, minimos) : 0;
  datos.curso.cupo_texto = !max ? 'Grupos reducidos'
    : (min && min < max ? 'De ' + min + ' a ' + max + ' por grupo' : 'Hasta ' + max + ' por grupo');
}());

// El FAQ prometía "tenés tres horarios y te movés entre ellos". Con una sola
// modalidad no hay a dónde moverse, así que la respuesta cambia entera.
/* Con un grupo quincenal la respuesta no puede ser «te movés entre ellos»:
   el sábado va cada quince días y con encuentros más largos, así que entrar
   o salir de ese grupo se coordina. Entre los semanales sí se cambia. */
// La nota de abajo de los grupos en /curso, con el mismo criterio.
/* Con el intensivo y grupos que empiezan en meses distintos (17/11), pasar
   de un grupo a otro solo es directo entre los semanales que empezaron el
   mismo mes: van por la misma clase. El resto se coordina. */
const variosMeses = porMes.length > 1;
datos.curso.grupos_nota = intensivo || variosMeses
  ? 'Si te cambia el trabajo o surge un viaje, podés pasar a otro grupo semanal que haya empezado el mismo mes, mientras haya lugar. ' +
    'Cualquier otro cambio lo coordinamos con vos. La clase que faltes la recuperás.'
  : quincenal && semanales.length > 1
  ? 'Si te cambia el trabajo o surge un viaje, ' + (semanales.length === 2
      ? 'podés pasar del grupo de los ' + semanales[0].nombre.toLowerCase() + ' al de los ' + semanales[1].nombre.toLowerCase() + ', o al revés'
      : 'podés pasar de un grupo a otro entre ' + losDias(semanales)) +
    ', mientras haya lugar. El pase al grupo de los ' + quincenal.nombre.toLowerCase() + ' lo coordinamos con vos. La clase que faltes la recuperás.'
  : quincenal && semanales.length
  ? 'Si te cambia el trabajo o surge un viaje, el cambio entre los ' + semanales[0].nombre.toLowerCase() + ' y los ' +
    quincenal.nombre.toLowerCase() + ' lo coordinamos con vos. La clase que faltes la recuperás.'
  : 'Si te cambia el trabajo o surge un viaje, te movés de día mientras haya lugar, y la clase que faltes la recuperás.';
const otroRitmo = quincenal
  ? 'El de los ' + quincenal.nombre.toLowerCase() + ' tiene otro ritmo: va ' + ritmoQuincenal + ', con encuentros de ' +
    duracion(quincenal) + '. Si querés pasarte a ese grupo o salir de él, coordinamos el cambio con vos según el lugar que haya. ' +
    'Si te cambia el trabajo o te surge un viaje, avisanos: nadie pierde el curso por un cambio de agenda.'
  : '';
datos.curso.faq_cambio_grupo = intensivo || variosMeses
  ? 'Sí. Entre los grupos semanales que empiezan el mismo mes te movés mientras haya lugar, porque van por la misma clase. ' +
    'Cualquier otro cambio' + (quincenal || intensivo ? ', como pasar ' + [
      quincenal ? 'al grupo de los ' + quincenal.nombre.toLowerCase() : '', intensivo ? 'al intensivo' : ''
    ].filter(Boolean).join(' o ') + ',' : '') + ' lo coordinamos con vos según el lugar que haya. ' +
    'Si te cambia el trabajo o te surge un viaje, avisanos: nadie pierde el curso por un cambio de agenda.'
  : quincenal && semanales.length > 1
  ? 'Sí. Entre los grupos de ' + semanales.map(function (g) { return g.nombre.toLowerCase(); }).join(' y ') +
    ' te movés mientras haya lugar. ' + otroRitmo
  : quincenal && semanales.length
  ? 'Sí, con aviso. ' + otroRitmo
  : nombres.length > 1
  ? 'Sí, y pasa seguido. Tenés ' + cuantos + ' y te movés entre ellos mientras haya lugar. ' +
    'Si te cambia el trabajo o te surge un viaje, avisanos y te reubicamos: nadie pierde el ' +
    'curso por un cambio de agenda.'
  : 'Esta edición tiene un solo horario, así que no hay otro grupo al que pasarte. Si se te ' +
    'complica una clase puntual avisanos y la recuperás: nadie pierde contenido por un cambio de agenda.';

/* ---- Agenda: lo que se puede comprar hoy, ordenado por fecha ---- */
const agenda = [];
if (t.estado !== 'sin-fecha' && t.fecha_iso) {
  agenda.push({
    iso: t.fecha_iso, nombre: 'Cena y Taller de Tapeo', fecha: t.fecha_texto,
    hora: t.horario_texto, precio: t.precio, estado: t.primera_ultimos ? 'ultimos' : t.estado,
    etiqueta: t.primera_ultimos ? 'Últimos lugares' : t.estado_texto, link: '/tapeo',
    cta: t.ver_boton
  });
  // La agenda es lo que se puede comprar hoy: una fecha llena que no es la
  // primera no entra (ver la memoria «no empujar lo agotado»).
  if (t.segunda_fecha && t.segunda_fecha.texto && !fechaLlena(t.segunda_fecha)) {
    agenda.push({
      iso: (t.segunda_fecha.iso || t.fecha_iso) + '-b', nombre: 'Cena y Taller de Tapeo',
      fecha: t.segunda_fecha.texto, hora: horarioDe(t.segunda_fecha, t.horario_texto), precio: t.precio,
      estado: 'abierto', etiqueta: 'Segunda fecha', link: '/tapeo', cta: 'Ver la cena de tapeo'
    });
  }
  (t.mas_fechas || []).filter(function (f) { return !fechaLlena(f); }).forEach(function (f) {
    agenda.push({
      iso: f.iso + '-b', nombre: 'Cena y Taller de Tapeo',
      fecha: f.texto, hora: horarioDe(f, t.horario_texto), precio: t.precio,
      estado: 'abierto', etiqueta: 'Otra fecha', link: '/tapeo', cta: 'Ver la cena de tapeo'
    });
  });
}
for (const [id, w] of Object.entries(datos.talleres)) {
  // "publicar": false lo deja fuera del sitio aunque tenga fecha cargada. El
  // Domingo de Buncheo se coordina por Instagram y WhatsApp y no tiene bloque
  // propio en /talleres: sin esto, cargarle una fecha lo haría aparecer en la
  // agenda con un link a un ancla que no existe.
  if (w.publicar === false) continue;
  if (w.estado === 'sin-fecha' || !w.fecha_iso) continue;
  /* El mismo taller de noche y a la mañana siguiente va en una sola tarjeta:
     con los cinco talleres de febrero por duplicado, la agenda de la portada
     llegaba a quince tarjetas (26/12). */
  const seJuntan = !ventaMuda(w.estado) && !!w.segunda_fecha && !!w.segunda_fecha.texto && !fechaLlena(w.segunda_fecha) &&
    (new Date(w.segunda_fecha.iso) - new Date(w.fecha_iso)) <= 864e5;
  agenda.push({
    iso: w.fecha_iso, nombre: w.tipo === 'curso' ? 'Curso de ' + w.nombre.charAt(0).toLowerCase() + w.nombre.slice(1) : w.nombre,
    fecha: w.fecha_texto,
    hora: w.hora + (seJuntan ? ', o ' + w.segunda_fecha.texto + ' · ' + horarioDe(w.segunda_fecha, w.hora) : ''),
    precio: w.precio, estado: w.estado, etiqueta: seJuntan ? 'Dos horarios a elegir' : w.estado_texto,
    link: (id === 'pastas-sin-gluten') ? '/pastas' : '/talleres#' + id, cta: 'Ver el taller'
  });
  if (!seJuntan && w.segunda_fecha && w.segunda_fecha.texto && !fechaLlena(w.segunda_fecha)) {
    agenda.push({
      iso: (w.segunda_fecha.iso || w.fecha_iso) + '-b', nombre: w.nombre, fecha: w.segunda_fecha.texto,
      hora: horarioDe(w.segunda_fecha, w.hora), precio: w.precio, estado: 'abierto', etiqueta: 'Segunda fecha',
      link: (id === 'pastas-sin-gluten') ? '/pastas' : '/talleres#' + id, cta: 'Ver el taller'
    });
  }
  (w.mas_fechas || []).filter(function (f) { return !fechaLlena(f); }).forEach(function (f) {
    agenda.push({
      iso: f.iso + '-b', nombre: w.nombre, fecha: f.texto,
      hora: horarioDe(f, w.hora), precio: w.precio, estado: 'abierto', etiqueta: 'Otra fecha',
      link: (id === 'pastas-sin-gluten') ? '/pastas' : '/talleres#' + id, cta: 'Ver el taller'
    });
  });
}
// El curso es lo primero que se vende y no estaba en la agenda: la home
// mostraba "lo que se puede reservar hoy" sin el producto principal, que tiene
// la edición de octubre abierta.
// Una entrada por grupo abierto: cada grupo arranca un día distinto y la
// agenda tiene que mostrar las dos fechas, no solo la primera.
abiertos.forEach(function (g) {
  agenda.push({
    iso: g.inicio_iso, nombre: 'Curso de cocina saludable',
    cuenta: g.inicio_iso,
    fecha: g.inicio_texto,
    hora: g.horario,
    precio: datos.curso.precio_total, estado: 'abierto',
    etiqueta: datos.curso.grupos_label, link: '/curso', cta: 'Ver el curso'
  });
});

// El tapeo aparece aunque no tenga fecha, para que la experiencia exista en la
// home todo el año. Sin fecha va al final y dice que no la tiene: la agenda no
// promete un día que no está.
if (t.estado === 'sin-fecha' || !t.fecha_iso) {
  agenda.push({
    // Con el mes anunciado va en su lugar del calendario: febrero, antes que marzo (22/12).
    iso: MES_PROX ? PROX.hasta_iso.slice(0, 8) + '01' : '9999-12-31', nombre: 'Cena y Taller de Tapeo',
    fecha: DIA_PROX || 'Se abre según la demanda', hora: '', precio: '',
    estado: 'sin-fecha', etiqueta: t.estado_texto,
    link: '/tapeo', cta: t.ver_boton
  });
}

// Lo agotado va despues de lo que se puede comprar, aunque su fecha sea antes.
/* La frase con que cada página recomienda a la otra. Antes afirmaba a mano
   que la otra propuesta estaba abierta y quedaba mintiendo apenas una de
   las dos se llenaba o perdía la fecha, que es lo que estaba pasando. */
function lineaCruce(estado, articulo, nombre, ruta) {
  var enlace = '<a href="' + ruta + '" class="enlace-vivo">' + nombre + '</a>';
  if (estado === 'agotado') return 'Se agotó ' + articulo + ' ' + enlace + ', pero podés anotarte para la próxima';
  if (estado === 'sin-fecha') return 'También hacemos ' + articulo + ' ' + enlace;
  if (estado === 'ultimos') return 'Quedan pocos lugares para ' + articulo + ' ' + enlace;
  return 'También está abiert' + (articulo === 'la' ? 'a' : 'o') + ' ' + articulo + ' ' + enlace;
}
datos.tapeo.cruce_html = lineaCruce(
  (datos.talleres['pastas-sin-gluten'] || {}).estado, 'el',
  'Taller de Pastas sin gluten', '/pastas');
datos.talleres['pastas-sin-gluten'].cruce_html = lineaCruce(
  datos.tapeo.estado, 'la', 'Cena y Taller de Tapeo', '/tapeo');

agenda.sort(function (a, b) {
  var ka = a.estado === 'agotado' ? 1 : 0;
  var kb = b.estado === 'agotado' ? 1 : 0;
  if (ka !== kb) return ka - kb;
  return a.iso < b.iso ? -1 : 1;
});

datos.agenda_html = agenda.map(function (e) {
  /* Si el ítem tiene fecha de inicio, la etiqueta pasa a ser la cuenta
     regresiva cuando corre el JS ("Empieza en 6 semanas"). El renglón de abajo
     sigue diciendo el día exacto, así que no se pierde información. */
  /* El día va grande, como en una entrada. Es solo dibujo: el renglón de
     abajo ya dice la fecha completa, así que el lector de pantalla lo saltea. */
  var dia = e.estado === 'sin-fecha' ? (MES_PROX ? MES_PROX.charAt(0).toUpperCase() + MES_PROX.slice(1, 3) : '') : /^\d{4}-\d{2}-\d{2}/.test(e.iso) && e.iso.indexOf('9999') !== 0 ? parseInt(e.iso.slice(8, 10), 10) : 0;
  var tipo = e.link === '/tapeo' ? 'tapeo' : (e.link === '/curso' ? 'curso' : 'taller');
  return '<li class="agenda-item" data-estado="' + e.estado + '" data-tipo="' + tipo + '"' +
    (e.cuenta ? ' data-inicio-iso="' + escapar(e.cuenta) + '"' : '') + '>' +
    '<span class="agenda-etiqueta"' + (e.cuenta ? ' data-cuenta' : '') + '>' +
      escapar(e.etiqueta) + '</span>' +
    '<span class="agenda-dia" aria-hidden="true">' + (dia || '') + (/^\d{4}-\d{2}-\d{2}/.test(e.iso) && e.iso.indexOf('9999') !== 0 && e.estado !== 'sin-fecha' ? '<small>' + MESES[parseInt(e.iso.slice(5, 7), 10) - 1] + '</small>' : '') + '</span>' +
    '<p class="agenda-nombre">' + escapar(e.nombre) + '</p>' +
    // Dos horarios, un renglón para cada uno: juntos eran una frase de corrido.
    '<p class="agenda-cuando">' + escapar(e.fecha) + (e.hora ? ', ' + escapar(e.hora).replace(', o ', '<br>o ').replace(/ · /g, ', ').replace(/\d\d:\d\d a \d\d:\d\d h/g, '<span class="hora">$&</span>') : '') + '</p>' +
    /* El precio ya se juntaba acá arriba y no se imprimía: la agenda decía qué
       y cuándo, pero no cuánto, y ese es de los tres el que más se busca. Ya
       está publicado en cada página; acá solo se muestra un clic antes. Lo que
       no tiene fecha tampoco tiene precio, y ahí no se escribe nada. */
    '<a href="' + enlace(e.link) + '" class="agenda-link" data-producto="agenda">' + escapar(e.cta) + '</a>' +
    '</li>';
}).join('');
datos.tiene_agenda = agenda.length ? 'si' : 'no';
/* La próxima fecha que se puede comprar, debajo de los botones de la
   portada. La agenda está a varias pantallas y la portada no mostraba ni una
   fecha ni un precio arriba. Si no queda nada a la venta, no se escribe. */
{
  const prox = agenda.filter(function (e) { return e.estado !== 'agotado' && e.estado !== 'sin-fecha'; })[0];
  // Es un enlace: si el nombre del taller lleva «veganos», va nombre_enlace.
  const taller = prox && Object.values(datos.talleres).filter(function (w) { return w && w.nombre === prox.nombre; })[0];
  const nombre = prox ? ((taller && taller.nombre_enlace) || prox.nombre) : '';
  // El curso trae la fecha como frase («Arranca el miércoles 10…»).
  const fecha = prox ? prox.fecha.replace(/^Arranca el /i, '') : '';
  datos.portada_proximo_html = prox
    ? 'La próxima fecha abierta es ' + (/^cena/i.test(nombre) ? 'la ' : taller && !/^(taller|domingo|curso)/i.test(nombre) ? 'el taller de ' : 'el ') +
      '<a href="' + enlace(prox.link) + '" class="enlace-vivo" data-producto="agenda">' + escapar(nombre) + '</a> ' +
      escapar(delDia(fecha)) + '.' + (prox.precio ? ' Cuesta ' + escapar(prox.precio) + '.' : '') + ' <a href="#agenda" class="enlace-vivo">Ver todas las fechas</a>.'
    : '';
}
/* La portada pedía "Reservar" y "Ver próximas fechas" aunque en la agenda ya
   no quedara nada a la venta (el tapeo sin fecha figura igual, para que exista
   todo el año). Sin nada para comprar, los dos botones llevan a las propuestas. */
const hayVenta = agenda.some(function (e) { return !ventaMuda(e.estado); });
datos.portada_nav_cta   = hayVenta ? 'Reservar' : 'Ver propuestas';
datos.portada_nav_link  = hayVenta ? '#agenda' : '#propuestas';
datos.portada_fechas_cta = hayVenta ? 'Ver próximas fechas' : 'Ver las propuestas';

/* ---- El menú del tapeo, en versión corta para el inicio ----
   En /tapeo los platos van completos ("Gyozas de hongos y verduras con salsa
   teriyaki"). En el inicio no entra esa lista, pero decir "masas, rellenos,
   salsas y encurtidos" -que es lo que decía- no le abre el apetito a nadie.
   Se recortan por "con" y "sobre", que es donde empieza el acompañamiento, y
   salen del mismo array: si cambia el menú, cambian los dos lados. */
if (Array.isArray(datos.tapeo.menu) && datos.tapeo.menu.length) {
  const cortos = datos.tapeo.menu.map(function (plato, i) {
    const corto = String(plato).split(/ con | sobre /)[0].trim();
    return i === 0 ? corto : corto.charAt(0).toLowerCase() + corto.slice(1);
  });
  datos.tapeo.menu_corto = cortos.length > 1
    ? cortos.slice(0, -1).join(', ') + ' y ' + cortos[cortos.length - 1]
    : cortos[0];
  /* La descripción del Event que lee Google decía el menú de una edición
     vieja —"panes, patés, hummus, encurtidos"— en /tapeo y en /experiencias.
     Estaba escrita a mano dentro del JSON-LD, que es el último lugar donde
     uno se acuerda de mirar. Ahora sale del mismo array que la página. */
  datos.tapeo.descripcion_schema =
    'Una noche de cocina y mesa compartida en Clorofila: se cocina en grupo ('
    + datos.tapeo.menu_corto
    + ') y después se cena todo lo preparado, con las dos copas de vino o kombucha que entran.';
}

/* ---- La tira de talleres del inicio ----
   Estaban escritos a mano: los cinco se veían igual aunque solo uno tuviera
   fecha, y si se abría una nueva el inicio no se enteraba. Ahora salen del
   mismo JSON, con el que se puede comprar primero y con su fecha a la vista.
   Los que no tienen fecha siguen apareciendo, porque la página los ofrece
   igual: lo que cambia es que ya no se confunden con el que sí se vende. */
{
  const conFecha = [];
  const sinFecha = [];
  // Los que tienen fecha, por orden de fecha (26/12).
  const enOrden = Object.entries(datos.talleres).sort(function (a, b) {
    return (a[1].fecha_iso || '9999') < (b[1].fecha_iso || '9999') ? -1 : (a[1].fecha_iso || '9999') > (b[1].fecha_iso || '9999') ? 1 : 0;
  });
  for (const [id, w] of enOrden) {
    if (w.publicar === false || !w.nombre) continue;
    const destino = (id === 'pastas-sin-gluten') ? '/pastas' : '/talleres#' + id;
    const abierto = w.estado !== 'sin-fecha' && w.fecha_iso;
    (abierto ? conFecha : sinFecha).push(
      '<a href="' + enlace(destino) + '"' + (abierto ? ' data-estado="abierto"' : '') + '>' +
      // Cada taller con su nombre completo y la línea que cuenta qué se hace.
      // Es un enlace: si el nombre lleva «veganos», va nombre_enlace.
      '<strong>' + escapar(w.nombre_enlace || w.nombre) + '</strong>' +
      (w.linea_corta ? '<span>' + escapar(w.linea_corta) + '</span>' : '') +
      (abierto ? '<small>' + escapar(cuandoCorto(w)) + '</small>' : '') +
      '</a>'
    );
  }
  /* Las fechas abiertas, arriba de todo en /talleres. En el celular, el precio
     y el botón de compra aparecían recién después de dos pantallas, y la
     página convertía un tercio que /tapeo, que los muestra de entrada. Cada
     fecha va directo a su compra; las agotadas o sin fecha no aparecen. */
  datos.talleres_hero_html = Object.entries(datos.talleres).filter(function (par) {
    const w = par[1];
    return w.publicar !== false && w.nombre && w.fecha_iso && !ventaMuda(w.estado) && w.link_compra;
  }).sort(function (a, b) { return a[1].fecha_iso < b[1].fecha_iso ? -1 : 1; }).map(function (par) {
    const id = par[0], w = par[1];
    const producto = (id === 'pastas-sin-gluten') ? 'pastas' : 'taller-' + id;
    // Con dos fechas se elige más abajo, en su ficha; con una va directo a la compra.
    const dos = w.opciones_html !== '';
    const destino = dos ? (id === 'pastas-sin-gluten' ? '/pastas' : '#' + id) : w.cta_link;
    const cuando = cuandoCorto(w);
    return '<li><a href="' + enlace(destino) + '"' + (dos ? '' : ' target="_blank" rel="noopener noreferrer"') + ' data-producto="' + producto + '">' +
      '<strong>' + escapar(w.nombre_enlace || w.nombre) + '</strong>' +
      '<span>' + escapar(cuando) + (w.precio_texto ? ' · ' + escapar(w.precio_texto) : '') + '</span></a></li>';
  }).join('');
  /* Sin ningún taller con fecha, va el curso si está a la venta. Los anuncios
     de Google por «curso de cocina» y «clases de cocina» caen en /talleres, y
     lo único que se podía comprar estaba al final de la página. Google mide
     ahí la experiencia de la página «por debajo de la media» (22/12). */
  if (!datos.talleres_hero_html) {
    const curso = agenda.filter(function (e) {
      return e.link === '/curso' && e.estado !== 'agotado' && e.estado !== 'sin-fecha';
    })[0];
    if (curso) {
      datos.talleres_hero_html = '<li><a href="/curso" data-producto="curso">' +
        '<strong>Ya podés inscribirte al curso de cocina de tres meses</strong>' +
        '<span>' + escapar(datos.curso.inicio_frase) + (curso.precio ? ' El curso completo cuesta ' + escapar(curso.precio) + '.' : '') + '</span></a></li>';
    }
  }
  datos.talleres_tira_html = conFecha.concat(sinFecha).join('') +
    '<a href="/talleres" class="enlace-vivo">Ver todos los talleres</a>';
  // La bajada de /talleres decía "algunos tienen fecha abierta ahora mismo".
  // Casi siempre hay uno solo con fecha, y a veces ninguno: en ese caso la
  // frase pasaba a ser falsa sola, sin que nadie tocara nada.
  /* La barra fija de /talleres decía "Ver los talleres" y bajaba al índice,
     en la misma página que los lista: sin ninguna fecha abierta, la única
     acción de la página era un scroll a donde ya estabas. Cuando ninguno
     tiene fecha, la barra ofrece lo mismo que ofrece cada tarjeta. */
  datos.talleres_cta = conFecha.length ? 'Ver los que tienen fecha' : 'Avisame cuando haya talleres';
  datos.talleres_cta_link = conFecha.length ? '#abiertos'
    : waBase + encodeURIComponent('Hola Leonardo, me interesan los talleres de Clorofila. Avisame cuando abran fecha.');
  /* Con fecha el botón baja al índice de esta misma página y no puede abrir
     una pestaña; sin fecha va a WhatsApp, que sí. El target sale de acá («_self»: vacío no es válido en HTML). */
  datos.talleres_cta_target = conFecha.length ? '_self' : '_blank';
  datos.talleres_nav = conFecha.length ? 'Ver fechas' : 'Ver talleres';
  /* Lo que vale para los cinco se dice acá una sola vez. Antes iba repetido
     en una etiqueta debajo de cada taller: quince etiquetas que no
     distinguían nada entre uno y otro. */
  /* Sin «el día entero» ni «te llevás a casa»: pastas dura tres horas y media
     y lo que se cocina se comparte al cierre (Tikzet, 3/10). */
  /* Debajo de «Próximas fechas» se empezaba por los que no tienen. Si todos los
     que tienen fecha van de noche y de mañana, se cuenta eso (26/12). */
  const vendidos = Object.values(datos.talleres).filter(function (w) { return w && w.publicar !== false && w.tiene_fecha === 'si'; });
  const deNoche = function (h) { return parseInt(h, 10) >= 18; }, deManana = function (h) { return parseInt(h, 10) < 12; };
  const nocheYManana = vendidos.length > 1 && vendidos.every(function (w) {
    return !ventaMuda(w.estado) && w.segunda_fecha && !fechaLlena(w.segunda_fecha) && deNoche(w.hora_inicio) && deManana(w.segunda_fecha.hora_inicio);
  });
  datos.talleres_aviso = nocheYManana ? 'con fecha se hacen a la noche y también a la mañana. Elegís el horario que te quede mejor.'
    : MES_PROX ? 'tienen sus próximas fechas en ' + MES_PROX + '. Dejanos tu interés y te avisamos apenas salgan.'
    : 'que todavía no tienen fecha se abren por demanda. Dejanos tu interés y te avisamos cuando abramos uno.';
  // Con uno a la espera del día no vale «se abre según la demanda». No se lo
  // nombra: el título de la página ya dice cuáles son (npm run texto lo frena).
  const conMes = MES_PROX ? [] : Object.values(datos.talleres).filter(function (w) { return w && w.publicar !== false && w.mes_sin_dia; });
  const porDemanda = sinFecha.length - conMes.length;
  const restoSinFecha = conMes.length === 1
    ? (porDemanda === 0 ? ' y uno es en ' : ', uno es en ') + conMes[0].mes_sin_dia + ' con el día a confirmar' +
      (porDemanda === 0 ? '.' : porDemanda === 1 ? ' y otro se abre según la demanda.' : ' y los otros se abren según la demanda.')
    : sinFecha.length === 0 ? '.' : sinFecha.length === 1 ? '; el otro se abre según la demanda.' : '; los otros se abren según la demanda.';
  // La carta de la portada: cuándo son los talleres, en pocas palabras (22/12).
  datos.talleres_cuando = conFecha.length ? 'Hay fechas abiertas' : (MES_PROX ? 'Próximas fechas en ' + MES_PROX : 'Se abren según la demanda');
  datos.talleres_bajada = 'Cada taller de cocina trabaja una sola técnica, de la primera mezcla hasta la mesa. '
    + 'Casi todos son de una sola clase. Los ingredientes van incluidos. '
    + (conFecha.length === 0
        ? (MES_PROX ? FRASE_PROX + ' Escribinos y te avisamos apenas salgan.' : 'Ahora mismo ninguno tiene fecha: los abrimos según la demanda y te avisamos.')
        : conFecha.length === 1
          ? 'Un taller tiene fecha abierta; los otros se abren según la demanda.'
          // «Hay 3 con fecha abierta» se leía sin sustantivo (revisión del 20/10).
          : ({ 2: 'Dos', 3: 'Tres', 4: 'Cuatro', 5: 'Cinco', 6: 'Seis' }[conFecha.length] || String(conFecha.length)) +
            ' tienen fecha abierta' + restoSinFecha);
}

/* ---- A dónde lleva "Experiencias" en el menú ----
   Una categoría con un solo ítem no es una categoría: es un escalón de más.
   Se midió: /experiencias tuvo 1 visita de 9 segundos en un mes, mientras 7
   personas entraron al tapeo por links directos. Así que mientras haya una
   sola experiencia publicada Y con lugar, el menú lleva derecho a ella.
   Cuando se llena, el atajo se cae: un ítem del menú que abre en "Agotado"
   cierra la categoría entera, y /experiencias al menos cuenta qué son las
   cenas y ofrece avisar. Con dos o más, vuelve solo a llevar a la lista. */
{
  var experiencias = [];
  if (datos.tapeo && datos.tapeo.publicar !== false && datos.tapeo.estado !== 'agotado') experiencias.push('/tapeo');
  datos.menu_experiencias = experiencias.length === 1 ? experiencias[0] : '/experiencias';
}

/* ---- Reseñas de Google ---- */
// El puntaje y la cantidad estaban escritos a mano en seis lugares de tres
// páginas más la ficha de Google. Al entrar una reseña nueva había que
// acordarse de los seis: ahora salen de acá.
{
  const g = datos.google;
  // Este archivo lo edita quien publica, no quien programa. El error probable
  // acá es escribir el puntaje con coma ("4,9"), porque así se ve en la web:
  // la página quedaría bien pero la ficha de Google publicaría un ratingValue
  // inválido, y nadie se enteraría. Mejor cortar el build que publicar roto.
  if (!g || typeof g !== 'object') {
    console.error('✗ Falta el bloque "google" en data/ofertas.json (puntaje y reseñas).');
    process.exit(1);
  }
  if (typeof g.puntaje !== 'number' || !(g.puntaje >= 0 && g.puntaje <= 5)) {
    console.error('✗ google.puntaje tiene que ser un número entre 0 y 5, con punto: 4.9');
    console.error('  Está escrito así: ' + JSON.stringify(g.puntaje));
    process.exit(1);
  }
  /* Los cupos se validan igual que el puntaje de Google. Sin esto, un
     cupos_total borrado o mal tipeado no corta el build: publica "Solo NaN
     lugares" en /tapeo, /experiencias y la agenda del home, y deja el schema
     del evento con maximumAttendeeCapacity en null. Los talleres ya tenían su
     resguardo ("Cupos limitados"); el tapeo y el curso no. Es el mismo tipo
     de agujero que el que publicaba la palabra "null" donde va el precio. */
  (function () {
    var aRevisar = [];
    // El tapeo si o si: su texto de cupos no tiene alternativa en el código.
    if (datos.tapeo) aRevisar.push(['tapeo.cupos_total', datos.tapeo.cupos_total, true]);
    (datos.curso.grupos || []).forEach(function (gr, i) {
      aRevisar.push(['curso.grupos[' + i + '].cupos_total', gr.cupos_total]);
    });
    aRevisar.forEach(function (par) {
      var ruta = par[0], v = par[1], obligatorio = par[2] === true;
      if (v === undefined || v === null) {
        if (!obligatorio) return;
        console.error('\u2717 falta ' + ruta + ' en ofertas.json, y sin ese número la página publica "Solo NaN lugares".');
        console.error('  Tiene que ser un entero mayor que cero: 12');
        process.exit(1);
      }
      if (!Number.isInteger(v) || v <= 0) {
        console.error('\u2717 ' + ruta + ' tiene que ser un número entero mayor que cero: 12');
        console.error('  Está escrito así: ' + JSON.stringify(v));
        process.exit(1);
      }
    });
  }());

  if (!Number.isInteger(g.resenas) || g.resenas < 0) {
    console.error('✗ google.resenas tiene que ser un número entero: 21');
    console.error('  Está escrito así: ' + JSON.stringify(g.resenas));
    process.exit(1);
  }
  // Siempre un decimal: si se carga 5, se publica "5,0" y no "5".
  const puntaje = g.puntaje.toFixed(1);
  g.puntaje_schema = puntaje;
  // En el sitio el puntaje se escribe con coma, como se lee en español.
  g.puntaje_texto = puntaje.replace('.', ',');
  g.resenas_texto = g.resenas + (Number(g.resenas) === 1 ? ' reseña' : ' reseñas') + ' en Google';
  // La estrella se queda: es la calificación, no un adorno. El punto medio y
  // la flecha eran el modo "fila de metadatos"; esto se dice hablando.
  g.linea_texto = '\u2605 ' + g.puntaje_texto + ' en Google, sobre ' + g.resenas +
    (Number(g.resenas) === 1 ? ' reseña' : ' reseñas');
  g.chip_texto = '\u2605 ' + g.puntaje_texto + ' de ' + g.resenas +
    (Number(g.resenas) === 1 ? ' reseña' : ' reseñas');
  g.chip_corto = '\u2605 ' + g.puntaje_texto + ' en Google';
}

/* ---- Testimonios ---- */
/* Estaban escritos a mano en el HTML de tres páginas y no existían en el schema,
   aunque el spec de junio los daba por hechos. Se generan las dos cosas desde
   acá: es el último dato del sitio que estaba duplicado, y hoy ya aparecieron
   cuatro casos de un dato a mano contradiciendo a su versión estructurada. */
{
  const T = datos.testimonios;
  if (!T || !Array.isArray(T.lista)) {
    console.error('✗ Falta el bloque "testimonios" en data/ofertas.json.');
    process.exit(1);
  }
  const porId = {};
  T.lista.forEach(function (t) { porId[t.id] = t; });

  Object.keys(T.paginas).forEach(function (pagina) {
    const ids = T.paginas[pagina];
    const elegidos = ids.map(function (id) {
      if (!porId[id]) {
        console.error('✗ testimonios.paginas.' + pagina + ' nombra "' + id + '", que no está en la lista.');
        process.exit(1);
      }
      return porId[id];
    });

    // /tapeo maqueta cada testimonio con otra clase y en varias líneas.
    T[pagina + '_html'] = elegidos.map(function (t) {
      /* Sin la fila de estrellas: eran cuatro o cinco iguales por página,
         todas de cinco, encima del texto. El puntaje ya está una vez arriba
         de la grilla y enlaza al perfil de Google, que es donde se verifica.
         Las estrellas de Google en el buscador salen del JSON-LD, no de acá. */
      const cuerpo = '<blockquote>«' + escapar(t.cita) + '»</blockquote>' +
        '<cite>' + escapar(t.nombre) + ', ' + escapar(t.contexto) + '</cite>';
      return '<div class="voz">' + cuerpo + '</div>';
    }).join('');

    /* Solo se publican como reseña propia las de quienes pasaron por Clorofila.
       Las que dicen "reseña en Google" ya las cuenta Google en el puntaje del
       perfil: republicarlas como nuestras va contra sus reglas. */
    T[pagina + '_reviews'] = elegidos.filter(function (t) { return t.propio; })
      .map(function (t) {
        return {
          '@type': 'Review',
          author: { '@type': 'Person', name: t.nombre },
          reviewRating: { '@type': 'Rating', ratingValue: '5', bestRating: '5' },
          reviewBody: t.cita
        };
      });
  });
}

/* ---- Los años de Leonardo ----
   «25 años cocinando, 13 enseñando» estaba escrito a mano en ocho archivos y
   cada 1 de enero quedaba viejo. Ahora sale del año de inicio (29/12). */
datos.estudio.cocina_anios = aniosDesde(datos.estudio.cocina_desde);
datos.estudio.ensena_anios = aniosDesde(datos.estudio.ensena_desde);

/* ---- Gift card (/gift-card) ----
   Los valores son los mismos precios de cada propuesta: no se cargan aparte,
   así una suba en el tapeo no deja la gift card con el precio viejo. Si una
   propuesta queda sin precio publicado, su renglón no aparece. Desde el 12/10
   la gift card tiene su propia página y su formulario: los «¿Es para
   regalar?» de /curso y /tapeo, que abrían un WhatsApp, llevan ahí. */
datos.regalo = Object.assign({ tarjeta_link: '' }, datos.regalo);
(function () {
  const r = datos.regalo;
  const pastas = datos.talleres['pastas-sin-gluten'] || {};
  const paraDos = Number(r.tapeo_para_dos_num) || 0;
  const opciones = [
    // «Para dos» va primero (Leo, 29/12): es la gift card que más se vende.
    ['Cena y Taller de Tapeo para dos', '/tapeo', paraDos ? '$' + String(paraDos).replace(/\B(?=(\d{3})+(?!\d))/g, '.') : ''],
    ['Cena y Taller de Tapeo', '/tapeo', String(datos.tapeo.precio || '').replace(/\s*por persona$/i, '')],
    ['Taller de Pastas sin gluten', '/pastas', pastas.precio || ''],
    ['Curso de cocina, pago total', '/curso', datos.curso.precio_total || '']
  ].filter(function (o) { return o[2]; });
  r.opciones_html = opciones.map(function (o) {
    // Sin link: el nombre llevaba a reservar la actividad, no a regalarla (4/12).
    return '<li><span>' + escapar(o[0]) + '</span><span class="valor">' + escapar(o[2]) + '</span></li>';
  }).join('');
  // La misma lista en una línea, para llms.txt.
  r.valores_texto = opciones.map(function (o) { return o[0].replace(', pago total', ' con pago total') + ' (' + o[2] + ')'; }).join(', ') +
    (opciones.length ? ' u otro monto a elección' : 'el monto que elijas');
  const wa = waBase + encodeURIComponent('Hola Leonardo, quiero pagar una gift card con tarjeta.');
  /* El link de Mercado Pago es «sin monto definido»: la persona escribe el
     valor de la gift card que eligió. El primero que se probó (12/10)
     cobraba $2.600 fijos y no servía para el curso ni para las pastas. */
  r.tarjeta_html = r.tarjeta_link
    /* 4/12: primero el formulario y después el pago. Quien elige tarjeta en
       el formulario sale de Tally a Mercado Pago con el valor ya cargado: el
       link suelto ya no se muestra, porque saltearía el formulario. */
    ? (r.cobro_automatico === true
      ? 'Al terminar el formulario, te mostramos cómo pagar con tarjeta, en cuotas sin recargo: hasta 12 con OCA, Amex o Cabal, y hasta 10 con Visa o Mastercard.'
      : 'Elegís tarjeta en el formulario y, al enviarlo, te mostramos el link de Mercado Pago y el valor que tenés que escribir.')
    : '<a href="' + escapar(wa) + '" target="_blank" rel="noopener noreferrer" class="enlace-vivo" data-producto="gift-card">Escribinos</a> y te mandamos el link de Mercado Pago.';
  /* Usar una gift card recibida. Hasta que exista el formulario de canje,
     se hace por WhatsApp con el código. */
  const waCanje = waBase + encodeURIComponent('Hola Leonardo, me regalaron una gift card. Mi código es ');
  r.canje_texto = r.canje_link
    ? 'Completás el formulario con el código de tu gift card y elegís la fecha. Si ninguna fecha te sirve, te avisamos cuando haya nuevas. Mientras tanto, la gift card sigue vigente.'
    : 'Escribinos al 094 064 148 con el código y elegís la fecha.';
  r.canje_boton = r.canje_link ? 'Usar mi gift card' : 'Escribir por WhatsApp';
  r.canje_href = r.canje_link ? enlace(r.canje_link) : waCanje;
  // Con formulario, WhatsApp queda para las dudas; sin él, ya es el botón.
  r.canje_dudas_html = r.canje_link
    ? 'Si tenés dudas, <a href="' + escapar(waCanje) + '" target="_blank" rel="noopener noreferrer" class="enlace-vivo" data-producto="gift-card-canje">escribinos al 094 064 148</a>.'
    : '';
  /* La gift card vale por la actividad, no por el valor: Leo, 12/10, «es que
     no dice el valor, vale por la actividad». Se muestra solo con
     precio_respetado en true. */
  r.validez_nota = r.precio_respetado === true
    ? 'La gift card vale por un año desde la compra. Si elegiste una actividad, vale por esa actividad aunque cambie el precio. Si elegiste otro monto, vale por ese monto.'
    : 'Vale por un año desde la compra.';
})();

/* ---- Reemplazo en los HTML ---- */

function valor(ruta) {
  const v = ruta.split('.').reduce(function (o, k) {
    return (o === undefined || o === null) ? undefined : o[k];
  }, datos);
  // Un null en el JSON es un dato que alguien vació, no un dato que exista:
  // se trata igual que si faltara. Si se devolviera tal cual, escapar() lo
  // convierte en la cadena "null" y el sitio publica esa palabra donde va el
  // precio, sin que el build diga nada.
  return v === null ? undefined : v;
}

// Los artículos entran también: comparten el nav y el pie con el resto del
// sitio, así que un dato que cambia en el menú tiene que cambiar en los 27.
const archivos = fs.readdirSync(raiz).filter(function (f) { return f.endsWith('.html'); })
  .concat(fs.existsSync(path.join(raiz, 'articulos'))
    ? fs.readdirSync(path.join(raiz, 'articulos'))
        .filter(function (f) { return f.endsWith('.html'); })
        .map(function (f) { return path.join('articulos', f); })
    : []);
let cambiados = [];
// Ruta -> contenido final. Se vuelca al disco al final, y solo si el build cerró
// sin errores: ver el comentario junto a la barrera de errores.
const porEscribir = new Map();
let errores = [];

/* ---- Lo que cambia solo ----
   El sitio se arma con la fecha del día en que se publica, y cada publicación
   cuesta créditos de Netlify. Si se publicaba el 9 y nadie volvía a publicar,
   el 24 la portada seguía ofreciendo el tapeo del 23, y entre el 24 y el 30
   /tapeo decía «no hay fecha abierta» con la del 30 a la venta.
   Ahora el build se pregunta a sí mismo cómo tiene que verse la web el día
   siguiente a cada fecha del JSON, que es cuando algo vence. Guarda solo lo que
   cambia en estados.json y le anota a cada página en qué días mirarlo
   (data-cambios en <html>). Al llegar ese día, pagina.js pone esos textos,
   links y estados: son los mismos que pondría un build hecho ese día. */
function isoDe(d) {
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
function valoresDel(dia) {
  const env = Object.assign({}, process.env, { OFERTAS_HOY: dia });
  return JSON.parse(execFileSync(process.execPath, [__filename, '--valores'],
    { env: env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }));
}
const cambios = [];
if (!VALORES) {
  const crudo = JSON.parse(fs.readFileSync(path.join(raiz, 'data', 'ofertas.json'), 'utf8'));
  const dias = new Set();
  (function buscar(o, clave) {
    if (Array.isArray(o)) return o.forEach(function (x) { buscar(x, clave); });
    if (o && typeof o === 'object') return Object.keys(o).forEach(function (k) { buscar(o[k], k); });
    if (typeof o === 'string' && /iso$/i.test(clave || '') && /^\d{4}-\d{2}-\d{2}$/.test(o)) {
      const p = o.split('-').map(Number);
      const siguiente = new Date(p[0], p[1] - 1, p[2] + 1);
      if (siguiente > hoy) dias.add(isoDe(siguiente));
    }
  })(crudo);
  // El 1 de enero suman uno los años de Leonardo.
  dias.add((hoy.getFullYear() + 1) + '-01-01');
  if (dias.size) {
    try {
      const base = valoresDel(isoDe(hoy));
      Array.from(dias).sort().forEach(function (dia) {
        const otro = valoresDel(dia);
        const dif = { desde: dia };
        let hay = false;
        ['o', 'e', 's'].forEach(function (tipo) {
          Object.keys(otro[tipo]).forEach(function (k) {
            if (JSON.stringify(otro[tipo][k]) === JSON.stringify(base[tipo][k])) return;
            (dif[tipo] = dif[tipo] || {})[k] = otro[tipo][k];
            hay = true;
          });
        });
        if (hay) cambios.push(dif);
      });
    } catch (e) {
      errores.push('no se pudo calcular cómo se verá el sitio en las próximas fechas: ' + e.message);
    }
  }
}

// Lo que pone el build, por dato. En modo --valores es la salida; si no, sirve
// para saber qué días le importan a cada página.
const vistos = { o: {}, e: {}, s: {} };

for (const archivo of archivos) {
  const ruta = path.join(raiz, archivo);
  const original = fs.readFileSync(ruta, 'utf8');
  const usadas = new Set();

  let salida = original.replace(
    /<!--o:(html:)?([a-zA-Z0-9_.\-]+)-->[\s\S]*?<!--\/o-->/g,
    function (_m, esHtml, ruta_) {
      const v = valor(ruta_);
      if (v === undefined) {
        errores.push(archivo + ': no existe "' + ruta_ + '" en ofertas.json');
        return _m;
      }
      vistos.o[(esHtml || '') + ruta_] = String(v);
      usadas.add('o ' + (esHtml || '') + ruta_);
      const contenido = esHtml ? String(v) : escapar(v);
      return '<!--o:' + (esHtml || '') + ruta_ + '-->' + contenido + '<!--/o-->';
    }
  );

  // El estado se escribe en el mismo tag, sin importar qué otros atributos haya.
  salida = salida.replace(
    /data-estado-de="([a-zA-Z0-9_.\-]+)"([\s\S]*?)(?=>)/g,
    function (_m, ruta_, resto) {
      const obj = valor(ruta_);
      if (!obj) errores.push(archivo + ': no existe "' + ruta_ + '" en ofertas.json');
      const estado = obj && obj.estado ? obj.estado : 'sin-fecha';
      // La fecha también viaja al navegador. La regla que baja lo vencido corre
      // en el build, y Netlify solo construye cuando alguien pushea: entre dos
      // publicaciones el sitio puede quedar vendiendo una fecha que ya pasó.
      // Con esto el propio navegador la da de baja. Ver pagina.js.
      /* El curso no tiene fecha_iso: sus fechas viven en cada grupo. Sin esto
         nunca recibía esta red, y es el producto más caro del sitio. Se usa la
         del último grupo que arranca, no la del primero: mientras haya un grupo
         por empezar, el curso sigue abierto. */
      /* Con dos fechas vence con la segunda: con la primera, entre el 24 y el
         30 de octubre /tapeo decía «no hay fecha abierta» y escondía la compra
         del 30, que seguía a la venta. */
      // Con más de dos, vence con la última.
      const ultimaMas = obj && obj.mas_fechas && obj.mas_fechas.length ? obj.mas_fechas[obj.mas_fechas.length - 1].iso : '';
      const venceIso = (obj && (ultimaMas || (obj.segunda_fecha && obj.segunda_fecha.iso) || obj.fecha_iso || obj.vence_iso)) || '';
      const vence = venceIso ? ' data-vence-iso="' + escapar(venceIso) + '"' : '';
      vistos.e[ruta_] = [estado, venceIso];
      usadas.add('e ' + ruta_);
      const limpio = resto
        .replace(/\s+data-estado="[^"]*"/g, '')
        .replace(/\s+data-vence-iso="[^"]*"/g, '');
      return 'data-estado-de="' + ruta_ + '" data-estado="' + escapar(estado) + '"' + vence + limpio;
    }
  );

  // data-set="attr=ruta" o varios separados por ";"
  salida = salida.replace(
    /data-set="([^"]+)"([\s\S]*?)(?=>)/g,
    function (_m, pares, resto) {
      let limpio = resto;
      const escritos = [];
      pares.split(';').forEach(function (par) {
        const trozos = par.split('=');
        if (trozos.length !== 2) return;
        const attr = trozos[0].trim();
        const ruta_ = trozos[1].trim();
        const v = valor(ruta_);
        if (v === undefined) {
          errores.push(archivo + ': no existe "' + ruta_ + '" en ofertas.json');
          return;
        }
        limpio = limpio.replace(new RegExp('\\s+' + attr + '="[^"]*"'), '');
        // href y src son links: pasan por la misma validación de esquema que el
        // resto, así el botón de compra no puede terminar siendo javascript:.
        const esLink = attr === 'href' || attr === 'src';
        escritos.push(attr + '="' + (esLink ? enlace(v) : escapar(v)) + '"');
        vistos.s[ruta_] = esLink ? String(v).trim() : String(v);
        usadas.add('s ' + ruta_);
      });
      return 'data-set="' + pares + '" ' + escritos.join(' ') + limpio;
    }
  );

  /* Los años de Leonardo en las descripciones y en los datos para Google: ahí
     no entra una marca, así que se corrigen por la frase. Los lee un robot, y
     se ponen al día con la primera publicación del año. */
  salida = salida.replace(
    /<meta\b[^>]*>|<script type="application\/ld\+json">[\s\S]*?<\/script>/g,
    function (bloque) {
      return bloque
        .replace(/\b\d+(?= años (?:cocinando|de (?:experiencia|oficio|cocina)\b))/g, String(datos.estudio.cocina_anios))
        .replace(/\b\d+(?= (?:años )?enseñando)/g, String(datos.estudio.ensena_anios));
    }
  );

  // Los días en que algo de esta página cambia sin que nadie publique.
  const diasPagina = cambios.filter(function (c) {
    return ['o', 'e', 's'].some(function (tipo) {
      return Object.keys(c[tipo] || {}).some(function (k) { return usadas.has(tipo + ' ' + k); });
    });
  }).map(function (c) { return c.desde; }).join(' ');
  salida = salida.replace(/<html\b([^>]*)>/i, function (_m, attrs) {
    const limpio = attrs.replace(/\s+data-cambios="[^"]*"/g, '');
    return '<html' + limpio + (diasPagina ? ' data-cambios="' + diasPagina + '"' : '') + '>';
  });

  /* --- JSON-LD: la ficha que ve Google sale del mismo JSON que la página --- */
  salida = salida.replace(
    /(<script type="application\/ld\+json">)([\s\S]*?)(<\/script>)/g,
    function (_m, abre, cuerpo, cierra) {
      let ld;
      try { ld = JSON.parse(cuerpo); } catch (e) {
        errores.push(archivo + ': JSON-LD inválido, no se pudo actualizar');
        return _m;
      }
      let tocado = false;
      (function recorrer(nodo) {
        if (Array.isArray(nodo)) return nodo.forEach(recorrer);
        if (!nodo || typeof nodo !== 'object') return;

        /* Las reseñas viajan junto al puntaje: van en el mismo nodo que ya
           lleva aggregateRating (la Organization en el home, el Course en
           /curso), que es lo que Google espera para mostrar las estrellas. */
        if (nodo.aggregateRating && nodo.aggregateRating['@type'] === 'AggregateRating') {
          const pag = archivo === 'index.html' ? 'index'
            : archivo === 'curso.html' ? 'curso' : null;
          const revs = pag && datos.testimonios[pag + '_reviews'];
          if (revs && revs.length) { nodo.review = revs; tocado = true; }
        }

        // El puntaje de Google que se publica en la ficha es el mismo que se
        // muestra en la página: sale de data/ofertas.json, no de acá.
        if (nodo.aggregateRating && nodo.aggregateRating['@type'] === 'AggregateRating') {
          nodo.aggregateRating.ratingValue = datos.google.puntaje_schema;
          nodo.aggregateRating.reviewCount = String(datos.google.resenas);
          tocado = true;
        }

        // Curso: la lista de grupos que ve Google se rehace desde ofertas.json.
        // Antes cada CourseInstance estaba escrito a mano y solo se actualizaba
        // si su startDate coincidía con un grupo: al cambiar de edición, los
        // grupos viejos quedaban publicados con la fecha y el precio de antes.
        /* Solo los grupos que todavía no empezaron (13/10): con la edición en
           marcha, Google seguía leyendo grupos con primera clase el 7 y el 8/10.
           Sin ninguno, el curso queda sin hasCourseInstance, y el molde de
           abajo permite volver a armarlos cuando se cargue la próxima. */
        // Los talleres también son Course y, con dos fechas, traen una lista: esa no es la de los grupos del curso (26/12).
        const esTaller = /\/talleres#|\/pastas/.test(String(nodo.url || '') + String(nodo['@id'] || ''));
        if (!esTaller && nodo['@type'] === 'Course' && (Array.isArray(nodo.hasCourseInstance) ||
            /\/(curso|programa)#course$/.test(nodo['@id'] || ''))) {
          const molde = (nodo.hasCourseInstance || [])[0] || {
            '@type': 'CourseInstance', courseMode: 'Onsite',
            location: { '@type': 'Place', name: 'Clorofila', address: { '@type': 'PostalAddress',
              streetAddress: 'Maldonado 1976 esq. Blanes', addressLocality: 'Montevideo', addressCountry: 'UY' } },
            offers: { '@type': 'Offer', price: '', priceCurrency: 'UYU',
              url: (nodo.offers && nodo.offers.url) || 'https://clorofila.uy/curso', category: 'Paid' },
            courseWorkload: 'PT2H', inLanguage: 'es-UY'
          };
          const vigentes = datos.curso.grupos.filter(function (g) { return g.estado !== 'cerrado'; });
          nodo.hasCourseInstance = vigentes.map(function (g) {
            const inst = JSON.parse(JSON.stringify(molde));
            inst.name = (g.titulo ? g.titulo + ', ' : 'Grupo ') + g.nombre.toLowerCase() + ' ' + g.horario.replace(' a ', '-').replace(' h', '');
            inst.startDate = g.inicio_iso;
            // Cada encuentro dura lo que dice su horario: el de los sábados son 3 h 30.
            // Para Google, courseWorkload es la carga total del grupo y la de un
            // encuentro va en courseSchedule.duration. Acá iba la de un encuentro
            // (PT2H), y el curso decía 2 horas en total (14/10).
            const tramo = String(g.horario).replace(' h', '').split(' a ').map(function (x) {
              const q = x.trim().split(':'); return Number(q[0]) * 60 + Number(q[1] || 0);
            });
            const mins = tramo[1] - tramo[0];
            const duracion = function (m) { return 'PT' + Math.floor(m / 60) + 'H' + (m % 60 ? (m % 60) + 'M' : ''); };
            if (mins > 0) inst.courseWorkload = duracion(mins * (g.clases || 12));
            // El cupo sale de ofertas.json, no escrito a mano acá: si cambia el
            // tamaño de los grupos, cambia en un solo lugar.
            if (g.cupos_total) inst.maximumAttendeeCapacity = g.cupos_total;
            // Google pide endDate o courseSchedule para mostrar un curso en
            // resultados enriquecidos. No ponemos endDate porque nadie declaró
            // la fecha exacta de cierre y no se inventa: el calendario ya está
            // dicho —12 encuentros, uno por semana, tal día y tal hora— y eso
            // es exactamente lo que describe courseSchedule.
            const DIAS_EN = {
              domingo: 'Sunday', lunes: 'Monday', martes: 'Tuesday',
              'miércoles': 'Wednesday', miercoles: 'Wednesday', jueves: 'Thursday',
              viernes: 'Friday', 'sábado': 'Saturday', sabado: 'Saturday',
              'sábados': 'Saturday', sabados: 'Saturday', domingos: 'Sunday'
            };
            const dia = DIAS_EN[String(g.nombre).toLowerCase().trim()];
            // El intensivo cursa varios días por semana: «Lunes, jueves y viernes».
            const variosDias = String(g.nombre).toLowerCase().split(/\s*,\s*|\s+y\s+/)
              .map(function (x) { return DIAS_EN[x.trim()]; }).filter(Boolean);
            const horas = String(g.horario).replace(' h', '').split(' a ');
            inst.courseSchedule = {
              '@type': 'Schedule',
              // El segundo y el cuarto sábado caen siempre a 14 días entre sí
              // en la edición de marzo 2027, salvo el 27/3 (sin_clase_iso), que pasa al 20.
              repeatFrequency: g.frecuencia === 'quincenal' ? 'P2W' : 'P1W',
              repeatCount: g.clases || 12,
              startDate: g.inicio_iso,
              scheduleTimezone: 'America/Montevideo'
            };
            if (dia) inst.courseSchedule.byDay = 'https://schema.org/' + dia;
            if (g.sin_clase_iso) inst.courseSchedule.exceptDate = g.sin_clase_iso;
            /* El intensivo: tres días por semana, con fecha de cierre declarada
               (fin_iso). Ahí sí va endDate y no repeatCount, que contaría semanas. */
            if (!dia && variosDias.length > 1) {
              inst.courseSchedule.byDay = variosDias.map(function (x) { return 'https://schema.org/' + x; });
            }
            if (g.fin_iso) {
              inst.endDate = g.fin_iso;
              inst.courseSchedule.endDate = g.fin_iso;
              delete inst.courseSchedule.repeatCount;
            } else {
              // El molde es la primera instancia ya publicada: si era el
              // intensivo, traía su endDate a todos los grupos.
              delete inst.endDate;
            }
            if (horas[0]) inst.courseSchedule.startTime = horas[0].trim();
            if (horas[1]) inst.courseSchedule.endTime = horas[1].trim();
            if (mins > 0) inst.courseSchedule.duration = duracion(mins);
            if (inst.offers) {
              /* «cerrado» es un grupo que ya empezó, no uno lleno. Antes salía
                 como SoldOut y Google y ChatGPT leían «curso agotado» cuando
                 había lugar (9/10). Un grupo empezado no declara
                 disponibilidad; SoldOut queda solo para uno lleno. */
              if (g.estado === 'abierto') inst.offers.availability = 'https://schema.org/InStock';
              else if (g.estado === 'agotado') inst.offers.availability = 'https://schema.org/SoldOut';
              else delete inst.offers.availability;
              inst.offers.price = String(datos.curso.precio_total).replace(/[^\d]/g, '');
            }
            return inst;
          });
          if (!nodo.hasCourseInstance.length) {
            delete nodo.hasCourseInstance;
            if (nodo.offers) delete nodo.offers.availability;
          }
          tocado = true;
        }

        // Google no resuelve @id a otra página: el provider del curso va completo,
        // igual que el organizer de los eventos. Y la categoría de la oferta
        // solo puede ser Free, Partially Free, Subscription o Paid: con otra
        // cosa Google descarta el curso entero.
        if (nodo["@type"] === "Course") {
          /* Cada CourseInstance hereda del curso lo que Google pide y el
             curso ya declara. Sin esto Search Console los cuenta como
             eventos incompletos, y son nueve. */
          [].concat(nodo.hasCourseInstance || []).forEach(function (inst) {
            if (!inst.organizer) inst.organizer = {
              "@type": "Organization", name: "Clorofila", url: "https://clorofila.uy/"
            };
            if (!inst.performer) {
              var docente = [].concat(nodo.instructor || [])[0];
              inst.performer = docente || {
                "@type": "Person", name: "Leonardo Lemes",
                url: "https://clorofila.uy/leonardo"
              };
            }
            if (!inst.description && nodo.description) inst.description = nodo.description;
            if (!inst.image && nodo.image) inst.image = nodo.image;
          });
          nodo.provider = { "@id": "https://clorofila.uy/#organization", "@type": "Organization",
                            name: "Clorofila", url: "https://clorofila.uy/" };
          const insts = [].concat(nodo.hasCourseInstance || []);
          insts.forEach(function (i) { if (i.offers) i.offers.category = "Paid"; });
          if (insts[0] && insts[0].offers) nodo.offers = Object.assign({}, insts[0].offers, { category: "Paid" });
          // El curso se puede comprar si algún grupo se puede comprar, no
          // solo el primero.
          if (nodo.offers) {
            const algunoAbierto = insts.some(function (i) { return i.offers && /InStock$/.test(i.offers.availability || ''); });
            if (algunoAbierto) nodo.offers.availability = 'https://schema.org/InStock';
          }

          /* Los talleres también son Course —el de /pastas y los cinco de
             /talleres— y no tenían offers: Google no les podía mostrar el
             precio. La oferta sale del mismo taller en ofertas.json, igual
             que la del evento. Sin fecha en el JSON no lleva fecha; sin
             precio cargado no lleva oferta, porque una Offer sin price es un
             error para Google y el precio no se inventa. */
          const claveTaller = archivo === 'pastas.html' ? 'pastas-sin-gluten'
            : archivo === 'talleres.html'
              ? Object.keys(datos.talleres).find(function (k) {
                  return datos.talleres[k] && datos.talleres[k].nombre === nodo.name;
                })
              : null;
          const taller = claveTaller && datos.talleres[claveTaller];
          if (taller) {
            // La duración sale del horario del taller: estaba a mano en P1D
            // con talleres de 3 h 30 (14/10). Sin horario queda lo que haya.
            const tramoT = [taller.hora_inicio, taller.hora_fin].map(function (x) {
              const q = String(x || '').split(':'); return Number(q[0]) * 60 + Number(q[1] || 0);
            });
            const minsT = taller.hora_inicio && taller.hora_fin ? tramoT[1] - tramoT[0] : 0;
            if (minsT > 0 && taller.estado !== 'sin-fecha') {
              [].concat(nodo.hasCourseInstance || []).forEach(function (inst) {
                inst.courseWorkload = 'PT' + Math.floor(minsT / 60) + 'H' + (minsT % 60 ? (minsT % 60) + 'M' : '');
              });
            }
            if (taller.precio_num) {
              nodo.offers = {
                '@type': 'Offer',
                category: 'Paid',
                url: claveTaller === 'pastas-sin-gluten'
                  ? 'https://clorofila.uy/pastas' : 'https://clorofila.uy/talleres',
                priceCurrency: 'UYU',
                price: String(taller.precio_num)
              };
              if (taller.estado === 'agotado') nodo.offers.availability = 'https://schema.org/SoldOut';
              else if (taller.estado === 'abierto' || taller.estado === 'ultimos') nodo.offers.availability = 'https://schema.org/InStock';
              if (taller.fecha_iso && taller.estado !== 'sin-fecha') {
                nodo.offers.validThrough = taller.fecha_iso + 'T' + (taller.hora_inicio || '00:00') + ':00-03:00';
              }
              if (desde(taller.venta_desde) && taller.estado !== 'sin-fecha') nodo.offers.validFrom = desde(taller.venta_desde);
            } else {
              delete nodo.offers;
            }
            /* La fecha del taller no llegaba al CourseInstance: Google veía el
               taller de pan o el de alfajores sin día, aunque la página lo
               muestra arriba de todo. Sin fecha (o vencida) no se escribe. */
            /* Una instancia por fecha: Google veía solo la noche y no la mañana
               siguiente (26/12). Se rehacen siempre desde la primera. */
            const molde = [].concat(nodo.hasCourseInstance || [])[0];
            const segundaT = taller.estado !== 'sin-fecha' && taller.segunda_fecha && taller.segunda_fecha.iso && !fechaLlena(taller.segunda_fecha)
              ? taller.segunda_fecha : null;
            if (molde) nodo.hasCourseInstance = molde;
            [].concat(nodo.hasCourseInstance || []).forEach(function (inst) {
              if (taller.fecha_iso && taller.estado !== 'sin-fecha' && taller.hora_inicio && taller.hora_fin) {
                inst.startDate = taller.fecha_iso + 'T' + taller.hora_inicio + ':00-03:00';
                inst.endDate = taller.fecha_iso + 'T' + taller.hora_fin + ':00-03:00';
                if (taller.clases_iso) {
                  inst.endDate = taller.clases_iso[taller.clases_iso.length - 1] + 'T' + taller.hora_fin + ':00-03:00';
                  inst.courseWorkload = 'PT' + (minsT * taller.clases_iso.length / 60) + 'H';
                }
                if (nodo.offers) inst.offers = Object.assign({}, nodo.offers, taller.link_compra ? { url: taller.link_compra } : {});
              } else {
                delete inst.startDate; delete inst.endDate; delete inst.offers;
              }
            });
            if (molde && segundaT && molde.startDate) {
              const otra = JSON.parse(JSON.stringify(molde));
              const dias = segundaT.clases_iso || [segundaT.iso];
              otra.startDate = segundaT.iso + 'T' + segundaT.hora_inicio + ':00-03:00';
              otra.endDate = dias[dias.length - 1] + 'T' + segundaT.hora_fin + ':00-03:00';
              if (otra.offers) {
                if (segundaT.link) otra.offers.url = segundaT.link;
                if (otra.offers.validThrough) otra.offers.validThrough = otra.startDate;
              }
              nodo.hasCourseInstance = [molde, otra];
            }
          }
          tocado = true;
        }

        // Lo mismo con "¿puedo cambiarme de grupo?": prometía tres horarios.
        if (nodo['@type'] === 'Question' && /cambiarme de grupo/i.test(nodo.name || '') &&
            nodo.acceptedAnswer && datos.curso.faq_cambio_grupo) {
          nodo.acceptedAnswer.text = datos.curso.faq_cambio_grupo;
          tocado = true;
        }

        // La respuesta de "cómo se organiza la cursada" que ve Google sale de
        // los mismos grupos que la página, para que no queden desfasadas.
        if (nodo['@type'] === 'Question' && /organiza la cursada/i.test(nodo.name || '') &&
            nodo.acceptedAnswer && datos.curso.faq_cursada) {
          nodo.acceptedAnswer.text = datos.curso.faq_cursada;
          tocado = true;
        }

        // Tapeo: fecha, precio y disponibilidad reales, o ninguna oferta si no hay fecha.
        if (nodo['@id'] === 'https://clorofila.uy/tapeo#evento') {
          const t = datos.tapeo;
          if (t.estado === 'sin-fecha' || !t.fecha_iso) {
            /* La fecha se conserva a propósito. schema.org pide startDate en
               todo Event, y así es como se declara uno pospuesto: con la fecha
               que tenía, hasta que haya otra. Borrarla dejaba un bloque
               inválido que después había que sacar del HTML, y eso no se podía
               deshacer: al cargar la fecha nueva el evento no volvía. Probado
               el 7/9/2026 poniendo el tapeo en "sin-fecha". */
            nodo.eventStatus = 'https://schema.org/EventPostponed';
            /* Como en pastas: sin offers, Search Console avisa «Falta el campo
               offers». Se declara el precio, sin stock mientras no hay fecha. */
            if (t.precio_num) {
              nodo.offers = {
                '@type': 'Offer',
                url: 'https://clorofila.uy/tapeo',
                priceCurrency: 'UYU',
                price: String(t.precio_num),
                availability: 'https://schema.org/OutOfStock'
              };
            } else {
              delete nodo.offers;
            }
          } else {
            nodo.startDate = t.fecha_iso + 'T' + t.hora + ':00-03:00';
            nodo.endDate = t.fecha_iso + 'T' + t.hora_fin + ':00-03:00';
            nodo.eventStatus = 'https://schema.org/EventScheduled';
            nodo.maximumAttendeeCapacity = Number(t.cupos_total);
            // Sin precio cargado no publicamos oferta: una Offer sin price
            // es un error para los validadores de Google.
            if (t.precio_num) {
              nodo.offers = {
                '@type': 'Offer',
                url: 'https://clorofila.uy/tapeo',
                priceCurrency: 'UYU',
                price: String(t.precio_num),
                availability: t.estado === 'agotado'
                  ? 'https://schema.org/SoldOut'
                  : 'https://schema.org/InStock',
                validThrough: t.fecha_iso + 'T' + t.hora + ':00-03:00'
              };
              if (desde(t.venta_desde)) nodo.offers.validFrom = desde(t.venta_desde);
            } else {
              delete nodo.offers;
            }
          }
          tocado = true;
        }

        // Pastas sin gluten: mismo tratamiento que el evento de tapeo.
        if (nodo['@id'] === 'https://clorofila.uy/pastas#evento') {
          const w = datos.talleres['pastas-sin-gluten'];
          if (w.estado === 'sin-fecha' || !w.fecha_iso) {
            // Igual que el tapeo: el evento pospuesto conserva su fecha.
            nodo.eventStatus = 'https://schema.org/EventPostponed';
            /* Sin offers, Search Console marca «Falta el campo offers» (aviso
               del 26/11). Se declara el precio con disponibilidad «sin stock»:
               es lo cierto mientras no hay una fecha a la venta. */
            if (w.precio_num) {
              nodo.offers = {
                '@type': 'Offer',
                url: 'https://clorofila.uy/pastas',
                priceCurrency: 'UYU',
                price: String(w.precio_num),
                availability: 'https://schema.org/OutOfStock'
              };
            } else {
              delete nodo.offers;
            }
          } else {
            nodo.startDate = w.fecha_iso + 'T' + w.hora_inicio + ':00-03:00';
            nodo.endDate = w.fecha_iso + 'T' + w.hora_fin + ':00-03:00';
            nodo.eventStatus = 'https://schema.org/EventScheduled';
            nodo.maximumAttendeeCapacity = Number(w.cupos_total);
            if (w.precio_num) {
              nodo.offers = {
                '@type': 'Offer',
                url: 'https://clorofila.uy/pastas',
                priceCurrency: 'UYU',
                price: String(w.precio_num),
                availability: w.estado === 'agotado'
                  ? 'https://schema.org/SoldOut'
                  : 'https://schema.org/InStock',
                validThrough: w.fecha_iso + 'T' + w.hora_inicio + ':00-03:00'
              };
              if (desde(w.venta_desde)) nodo.offers.validFrom = desde(w.venta_desde);
            } else {
              delete nodo.offers;
            }
          }
          tocado = true;
        }

        /* Gift card (3/12, «que las gift cards se vendan cuando busquen en la
           web»): una oferta por cada actividad que se puede regalar, con el
           mismo precio que la propuesta. Siempre a la venta: no depende de que
           haya fecha, porque quien la recibe elige la fecha dentro del año. */
        if (nodo['@id'] === 'https://clorofila.uy/gift-card#producto') {
          const pastasG = datos.talleres['pastas-sin-gluten'] || {};
          const ofertasG = [
            ['Gift card: Cena y Taller de Tapeo para dos', datos.regalo.tapeo_para_dos_num],
            ['Gift card: Cena y Taller de Tapeo', datos.tapeo.precio_num],
            ['Gift card: Taller de Pastas sin gluten', pastasG.precio_num],
            ['Gift card: curso de cocina, pago total', String(datos.curso.precio_total || '').replace(/\D/g, '')]
          ].filter(function (o) { return o[1]; }).map(function (o) {
            return {
              '@type': 'Offer',
              name: o[0],
              url: 'https://clorofila.uy/gift-card',
              priceCurrency: 'UYU',
              price: String(o[1]),
              availability: 'https://schema.org/InStock'
            };
          });
          if (ofertasG.length) nodo.offers = ofertasG; else delete nodo.offers;
          tocado = true;
        }

        Object.keys(nodo).forEach(function (k) { recorrer(nodo[k]); });
      })(ld);

      /* Una propuesta con dos fechas se vendía como un solo evento: Google
         solo veía la primera. Se declara la segunda como un evento aparte,
         con su fecha. Antes esto exigía un link de Tikzet propio para la
         segunda fecha, y el tapeo de octubre se vende por WhatsApp: sin ese
         link, el viernes 16 no existía ni para Google ni para ChatGPT. Si no
         hay link propio, la oferta apunta a la página, igual que la primera. */
      function armarSegundo(base, idSeg, s2, horaBase, finBase) {
        const seg = JSON.parse(JSON.stringify(base));
        seg['@id'] = idSeg;
        // La segunda fecha puede ir a otra hora: el mismo taller a veces es
        // de mañana y a veces de noche. Si no trae horario, hereda el primero.
        seg.startDate = s2.iso + 'T' + (s2.hora_inicio || s2.hora || horaBase) + ':00-03:00';
        seg.endDate = s2.iso + 'T' + (s2.hora_fin || finBase) + ':00-03:00';
        if (seg.offers) {
          if (s2.link) seg.offers.url = s2.link;
          // Que la primera noche esté llena no llena las demás.
          if (seg.offers.availability) seg.offers.availability = s2.estado === 'agotado'
            ? 'https://schema.org/SoldOut' : 'https://schema.org/InStock';
          // La oferta de la segunda noche vale hasta esa noche, no hasta la primera.
          if (seg.offers.validThrough) seg.offers.validThrough = seg.startDate;
          if (desde(s2.venta_desde)) seg.offers.validFrom = desde(s2.venta_desde);
        }
        return seg;
      }
      // Las fechas que siguen a la primera: la segunda y las de mas_fechas.
      function fechasQueSiguen(o) {
        if (!o || o.estado === 'sin-fecha') return [];
        return [].concat(o.segunda_fecha || [], o.mas_fechas || []).filter(function (f) { return f && f.iso; });
      }
      // ¿Es un evento derivado de idBase (idBase-2, idBase-3…)?
      function esDerivado(id, idBase) {
        return typeof id === 'string' && id.indexOf(idBase + '-') === 0 && /^-\d+$/.test(id.slice(idBase.length));
      }
      /* En /experiencias el evento vive anidado en un ItemList y no en la raíz
         del @graph, así que segundoEvento() no lo encontraba: Google veía una
         sola de las dos noches (14/10). Acá cada fecha que sigue va como otro ítem. */
      function segundoEnLista(idBase, o, horaBase, finBase) {
        const extra = fechasQueSiguen(o);
        (function buscar(n) {
          if (!n || typeof n !== 'object') return;
          if (Array.isArray(n)) { n.forEach(buscar); return; }
          const lista = n.itemListElement;
          if (n['@type'] === 'ItemList' && Array.isArray(lista)) {
            const i = lista.findIndex(function (li) { return li && li.item && li.item['@id'] === idBase; });
            if (i !== -1) {
              const antes = JSON.stringify(n);
              const molde = lista[i];
              // Se rehacen todos los derivados desde el principal, en orden.
              const sinDerivados = lista.filter(function (li) { return !(li && li.item && esDerivado(li.item['@id'], idBase)); });
              const k = sinDerivados.indexOf(molde);
              const nuevos = extra.map(function (s2, j) {
                const li = JSON.parse(JSON.stringify(molde));
                li.item = armarSegundo(molde.item, idBase + '-' + (j + 2), s2, horaBase, finBase);
                return li;
              });
              const final = sinDerivados.slice(0, k + 1).concat(nuevos, sinDerivados.slice(k + 1));
              lista.length = 0;
              final.forEach(function (li) { lista.push(li); });
              lista.forEach(function (li, m) { if (li && li.position != null) li.position = m + 1; });
              if (n.numberOfItems != null) n.numberOfItems = lista.length;
              if (JSON.stringify(n) !== antes) tocado = true;
              return;
            }
          }
          Object.keys(n).forEach(function (k) { buscar(n[k]); });
        })(ld);
      }
      function segundoEvento(idBase, o, horaBase, finBase) {
        if (!Array.isArray(ld['@graph'])) return;
        const base = ld['@graph'].find(function (n) { return n && n['@id'] === idBase; });
        if (!base) return;
        const extra = fechasQueSiguen(o);
        const vigentes = {};
        extra.forEach(function (s2, j) {
          const idSeg = idBase + '-' + (j + 2);
          vigentes[idSeg] = true;
          const seg = armarSegundo(base, idSeg, s2, horaBase, finBase);
          // Se rehace desde el evento principal en vez de dejar el que ya estaba:
          // si cambió el precio o el horario, el bloque viejo seguía mintiendo.
          const donde = ld['@graph'].findIndex(function (n) { return n && n['@id'] === idSeg; });
          if (donde === -1) {
            ld['@graph'].push(seg);
            tocado = true;
          } else if (JSON.stringify(ld['@graph'][donde]) !== JSON.stringify(seg)) {
            ld['@graph'][donde] = seg;
            tocado = true;
          }
        });
        // Una fecha que se cerró deja de publicarse.
        const antes = ld['@graph'].length;
        ld['@graph'] = ld['@graph'].filter(function (n) {
          return !n || !esDerivado(n['@id'], idBase) || vigentes[n['@id']];
        });
        if (ld['@graph'].length !== antes) tocado = true;
      }
      const wPastas = datos.talleres['pastas-sin-gluten'];
      segundoEvento('https://clorofila.uy/pastas#evento', wPastas, wPastas && wPastas.hora_inicio, wPastas && wPastas.hora_fin);
      segundoEvento('https://clorofila.uy/tapeo#evento', datos.tapeo, datos.tapeo.hora, datos.tapeo.hora_fin);
      segundoEnLista('https://clorofila.uy/tapeo#evento', datos.tapeo, datos.tapeo.hora, datos.tapeo.hora_fin);

      /* Presencial, siempre: cocinar es presencial. Google lo recomienda para
         todo Event y se perdía al copiar el evento de /tapeo a /experiencias,
         donde además vive anidado dentro de otro nodo y no suelto en el
         @graph: por eso esto recorre el árbol entero y no solo la raíz. */
      (function ponerModo(o) {
        if (!o || typeof o !== 'object') return;
        if (Array.isArray(o)) return o.forEach(ponerModo);
        if (typeof o['@type'] === 'string' && /Event$/.test(o['@type']) && !o.eventAttendanceMode) {
          o.eventAttendanceMode = 'https://schema.org/OfflineEventAttendanceMode';
          tocado = true;
        }
        Object.values(o).forEach(ponerModo);
      }(ld));

      /* El menú del evento vive en data/ofertas.json: escrito a mano dentro
         del JSON-LD se quedó viejo sin que nadie lo notara, en las dos
         páginas que lo declaran. */
      (function ponerMenu(o) {
        if (!o || typeof o !== 'object') return;
        if (Array.isArray(o)) return o.forEach(ponerMenu);
        if (o['@type'] === 'Event' && /Tapeo/i.test(o.name || '')
            && datos.tapeo.descripcion_schema
            && o.description !== datos.tapeo.descripcion_schema) {
          o.description = datos.tapeo.descripcion_schema;
          tocado = true;
        }
        Object.values(o).forEach(ponerMenu);
      }(ld));

      /* El evento nombraba al organizador con una referencia al nodo del home.
         Es válido en JSON-LD, pero Google lee cada página por separado y ahí
         esa referencia no resuelve: pedía el nombre y la dirección sueltos. */
      if (Array.isArray(ld['@graph'])) {
        ld['@graph'].forEach(function (n) {
          if (n && n['@type'] === 'Event' && n.organizer && !n.organizer.name) {
            n.organizer = {
              '@id': 'https://clorofila.uy/#organization',
              '@type': 'Organization',
              name: 'Clorofila',
              url: 'https://clorofila.uy/'
            };
            tocado = true;
          }
        });
      }

      /* Cuando una fecha vence, arriba se le sacan startDate, endDate y la
         oferta al evento. Pero schema.org pide startDate en todo Event, así que
         lo que quedaba era un evento inválido: Google lo rechazaba entero.
         Un evento sin fecha no es un evento. Sale del @graph; el Course y las
         preguntas siguen describiendo la propuesta, que es lo que no cambia. */
      if (Array.isArray(ld['@graph'])) {
        const antes = ld['@graph'].length;
        ld['@graph'] = ld['@graph'].filter(function (n) {
          return !(n && n['@type'] === 'Event' && !n.startDate);
        });
        if (ld['@graph'].length !== antes) tocado = true;
      }

      if (!tocado) return _m;
      /* JSON.stringify no escapa "<", así que un texto de ofertas.json que
         contenga la cadena de cierre de un script partiría el bloque JSON-LD
         al medio y Google perdería los datos estructurados de esa página, sin
         que nada avise. Hoy no hay ningún "<" en el JSON, pero un testimonio
         o una descripción futura puede traerlo. \u003c es el mismo carácter
         para cualquier parser de JSON y ya no cierra la etiqueta. */
      return abre + '\n  ' + JSON.stringify(ld).replace(/</g, '\\u003c') + '\n  ' + cierra;
    }
  );

  if (salida !== original) {
    cambiados.push(archivo);
    if (!CHECK) porEscribir.set(ruta, salida);
  }
}

if (VALORES) {
  if (errores.length) {
    errores.forEach(function (e) { console.error('  - ' + e); });
    process.exit(1);
  }
  process.stdout.write(JSON.stringify(vistos));
  process.exit(0);
}

/* --- La lista de artículos para llms.txt sale de los archivos, no de una lista
   a mano: la plantilla nombraba cuatro de los once y el artículo nuevo de B12
   no figuraba. Son las respuestas que un modelo puede citar. --- */
{
  const dir = path.join(raiz, 'articulos');
  const arts = fs.readdirSync(dir).filter(function (f) { return f.endsWith('.html'); }).sort();
  datos.articulos_lista = arts.map(function (f) {
    const html = fs.readFileSync(path.join(dir, f), 'utf8');
    const h1 = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/);
    const titulo = h1 ? h1[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim() : f;
    // La respuesta corta va al lado del título: un modelo cita la respuesta,
    // no la pregunta.
    const corta = html.match(/<p class="respuesta-corta">([\s\S]*?)<\/p>/);
    const respuesta = corta ? ': ' + corta[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim().replace(/^En corto:\s*/, '') : '';
    return '- [' + titulo + '](https://clorofila.uy/articulos/' + f.replace(/\.html$/, '') + ')' + respuesta;
  }).join('\n');
}

/* --- El índice de artículos, ordenado por fecha ---
   Las tarjetas estaban a mano y en un orden que no era ni por fecha ni por
   tema: el artículo más nuevo caía tercero. Quien ve uno en Instagram y entra
   al sitio tiene que encontrarlo arriba. Se reordenan las tarjetas que ya
   están escritas —no se toca su texto— usando el datePublished de cada
   artículo, así el próximo que se agregue se acomoda solo. --- */
{
  const ruta = path.join(raiz, 'articulos.html');
  let pagina = fs.readFileSync(ruta, 'utf8');
  const bloque = pagina.match(/(<div class="articulos sube">)([\s\S]*?)(<\/div>)/);
  if (bloque) {
    const tarjetas = bloque[2].match(/<article class="art">[\s\S]*?<\/article>/g) || [];
    const fechaDe = function (tarjeta) {
      const href = tarjeta.match(/href="\/articulos\/([a-z0-9-]+)"/);
      if (!href) return '';
      try {
        const art = fs.readFileSync(path.join(raiz, 'articulos', href[1] + '.html'), 'utf8');
        const f = art.match(/"datePublished"\s*:\s*"([^"]+)"/);
        return f ? f[1] : '';
      } catch (e) { return ''; }
    };
    // Lo más nuevo primero. A igual fecha, se respeta el orden que ya tenían.
    const conOrden = tarjetas.map(function (t, i) { return { t: t, f: fechaDe(t), i: i }; });
    conOrden.sort(function (a, b) { return a.f === b.f ? a.i - b.i : (a.f < b.f ? 1 : -1); });
    const ordenado = bloque[1] + '\n' +
      conOrden.map(function (x) { return '        ' + x.t; }).join('\n') + '\n      ' + bloque[3];
    if (ordenado !== bloque[0]) {
      // Con función: si una tarjeta trae $& o $', un reemplazo por string lo
      // reinterpreta. Ya nos pasó con el símbolo de peso en un precio.
      pagina = pagina.replace(bloque[0], function () { return ordenado; });
      if (CHECK) {
        errores.push('articulos.html: las tarjetas no están ordenadas por fecha. Corré: npm run ofertas');
      } else {
        porEscribir.set(ruta, pagina);
        if (!cambiados.includes('articulos.html')) cambiados.push('articulos.html');
      }
    }
  }
}

/* --- llms.txt (el resumen que leen los buscadores de IA) sale de su plantilla --- */
{
  const tmpl = fs.readFileSync(path.join(raiz, 'partials', 'llms.txt.tmpl'), 'utf8');
  const generado = tmpl.replace(/\{\{([a-zA-Z0-9_.\-]+)\}\}/g, function (_m, ruta_) {
    const v = valor(ruta_);
    if (v === undefined) { errores.push('llms.txt.tmpl: no existe "' + ruta_ + '" en ofertas.json'); return _m; }
    return String(v);
  });
  const rutaLlms = path.join(raiz, 'llms.txt');
  const actual = fs.existsSync(rutaLlms) ? fs.readFileSync(rutaLlms, 'utf8') : '';
  if (actual !== generado) {
    cambiados.push('llms.txt');
    if (!CHECK) porEscribir.set(rutaLlms, generado);
  }
}

/* --- estados.json: cómo se ve el sitio desde cada fecha que viene (ver «Lo
   que cambia solo»). Cada entrada trae todo lo que cambia respecto de hoy, no
   respecto de la anterior: el navegador aplica solo la última que ya llegó. --- */
{
  const rutaEstados = path.join(raiz, 'estados.json');
  const generado = JSON.stringify({ cambios: cambios }) + '\n';
  const actual = fs.existsSync(rutaEstados) ? fs.readFileSync(rutaEstados, 'utf8') : '';
  if (actual !== generado) {
    cambiados.push('estados.json');
    if (!CHECK) porEscribir.set(rutaEstados, generado);
  }
}

/* Antes cada página se escribía en disco apenas se armaba, y recién al final se
   miraba si hubo errores. Con un problema en la página 20, las 19 de antes ya
   habían quedado escritas: el build salía con error y el repo quedaba a medio
   renderizar. Peor si el proceso se cortaba en el medio, porque media docena de
   páginas quedaba con el precio nuevo y el resto con el viejo. Ahora se junta
   todo en memoria y se vuelca de una sola vez, abajo, solo si no hubo errores. */
if (errores.length) {
  console.error('✗ render-ofertas: ' + errores.length + ' problema(s):');
  errores.forEach(function (e) { console.error('  - ' + e); });
  process.exit(1);
}

/* Recién acá se toca el disco: pasada la barrera de errores de arriba, ya
   sabemos que las 28 páginas se armaron enteras. */
if (!CHECK && porEscribir.size) {
  porEscribir.forEach(function (contenido, ruta) { fs.writeFileSync(ruta, contenido); });
}

if (CHECK) {
  if (cambiados.length) {
    console.error('✗ El HTML no coincide con data/ofertas.json. Corré: npm run ofertas');
    cambiados.forEach(function (f) { console.error('  - ' + f); });
    process.exit(1);
  }
  console.log('✓ El HTML está al día con data/ofertas.json');
} else {
  console.log(cambiados.length
    ? '✓ Ofertas aplicadas en: ' + cambiados.join(', ')
    : '✓ Ofertas ya estaban al día');
}
