const { stripText } = require('./store.cjs');
const { gunzipSync } = require('node:zlib');

const encode = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[char]));
const labels = { game:'Videojuegos', anime:'Anime', manga:'Manga', movie:'Cine', series:'Series', book:'Libros' };
const statuses = { pending: 'Por ver', watching: 'En curso', finished: 'Terminada', on_hold: 'En pausa', dropped: 'Abandonada' };

function catalog(backup, listId = '', withPosters = false) {
  const chosen = backup.lists.find((list) => list.id === listId);
  if (listId && !chosen) throw Error('La lista ya no está disponible.');
  const entries = backup.library.filter((item) => !chosen || chosen.items.includes(item.id));
  const lists = backup.lists.filter((list) => !chosen || list.id === chosen.id);
  const listOptions = lists.map((list) => '<option value="' + encode(list.id) + '">' + encode(list.name) + '</option>').join('');
  const options = Object.entries(labels).map(([id, label]) => '<option value="' + id + '">' + label + '</option>').join('');
  const cards = entries.map((item) => {
    const listIds = lists.filter((list) => list.items.includes(item.id)).map((list) => list.id);
    const store = item.copies.filter((copy) => !copy.missing).map((copy) => copy.source).filter(Boolean).join(' · ');
    const reading = item.type === 'manga' || item.type === 'book';
    const status = reading ? ({ pending:'Por leer', watching:'Leyendo', finished:'Terminado' }[item.status] || statuses[item.status]) : statuses[item.status];
    const details = [item.year, labels[item.type], item.type === 'game' ? store : status,
      item.score ? item.score + '/10' : '', item.watched ? item.watched + ' episodios' : '',
      item.chaptersRead ? item.chaptersRead + ' capítulos' : '', item.volumesRead ? item.volumesRead + ' volúmenes' : '',
      item.authors?.join(', '), item.pagesRead ? item.pagesRead + ' páginas' : ''].filter(Boolean);
    const picture = withPosters && /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(item.poster)
      ? '<img alt="" src="' + item.poster + '">' : '';
    return '<article data-kind="' + item.type + '" data-lists="' + encode(JSON.stringify(listIds)) + '">' + picture +
      '<h2>' + encode(item.title) + '</h2><p>' + encode(details.join(' · ')) + '</p></article>';
  }).join('');
  return '<!doctype html><html lang="es-MX"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
    '<title>Colección Vitrio</title><style>body{margin:0;background:#111619;color:#e9efe9;font:16px system-ui}main{max-width:1100px;padding:2rem;margin:auto}' +
    'h1{font-size:clamp(2rem,7vw,4rem);margin:.2em 0;color:#abefc7}p{color:#adbbb5}input,select{background:#212a29;color:white;border:1px solid #52635c;border-radius:8px;padding:.7em;margin:0 .4rem .6rem 0}#grid{margin-top:1rem;display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:1rem}article{border:1px solid #33443d;border-radius:12px;padding:1rem;background:#192322}h2{margin:0;font-size:1.1rem}article p{font-size:.86rem;margin:.5rem 0 0}img{width:100%;max-height:180px;object-fit:contain;margin-bottom:.7rem}[hidden]{display:none}</style>' +
    '<main><p>Vitrio</p><h1>' + encode(chosen?.name || 'Mi colección') + '</h1><p id="total"></p><input id="query" placeholder="Buscar por título…" aria-label="Buscar por título">' +
    '<select id="kind" aria-label="Apartado"><option value="">Todos los apartados</option>' + options + '</select><select id="lists" aria-label="Lista"><option value="">Todas las listas</option>' + listOptions + '</select>' +
    '<div id="grid">' + cards + '</div></main><script>const get=id=>document.getElementById(id);const cards=[...document.querySelectorAll("article")];function filter(){const q=get("query").value.toLocaleLowerCase();const k=get("kind").value;const l=get("lists").value;let count=0;for(const x of cards){x.hidden=!(x.textContent.toLocaleLowerCase().includes(q)&&(!k||x.dataset.kind===k)&&(!l||JSON.parse(x.dataset.lists).includes(l)));if(!x.hidden)count++;}get("total").textContent=count+" títulos";}document.querySelectorAll("input,select").forEach(x=>x.addEventListener("input",filter));filter();</script></html>';
}

function fromMalXml(buffer) {
  const xml = buffer[0] === 0x1f && buffer[1] === 0x8b ? gunzipSync(buffer, { maxOutputLength: 32 * 1024 * 1024 }).toString('utf8') : buffer.toString('utf8');
  if (!/<myanimelist(?:\s|>)/i.test(xml) || /<!DOCTYPE/i.test(xml)) throw Error('El archivo no es un respaldo XML de MyAnimeList.');
  const get = (entry, tag) => {
    const text = new RegExp('<' + tag + '(?:\\s[^>]*)?>([\\s\\S]*?)<\\/' + tag + '>', 'i').exec(entry)?.[1] || '';
    const cdata = /^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/.exec(text);
    if (cdata) return stripText(cdata[1]);
    return stripText(text.replace(/&(?:amp|lt|gt|quot|apos|#39);/g, (entity) =>
      ({ '&amp;':'&', '&lt;':'<', '&gt;':'>', '&quot;':'"', '&apos;':"'", '&#39;':"'" })[entity]));
  };
  const values = { 'Watching':'watching', 'Reading':'watching', 'Completed':'finished', 'On-Hold':'on_hold', 'Dropped':'dropped' };
  const result = [];
  for (const [, anime] of xml.matchAll(/<anime(?:\s[^>]*)?>([\s\S]*?)<\/anime>/gi)) {
    const id = get(anime, 'series_animedb_id');
    const title = get(anime, 'series_title');
    if (!/^\d+$/.test(id) || !title) continue;
    result.push({ type:'anime', provider:'mal', externalId:id, title, total:Number(get(anime,'series_episodes')), watched:Number(get(anime,'my_watched_episodes')), score:Number(get(anime,'my_score')), status:values[get(anime,'my_status')] || 'pending' });
  }
  for (const [, manga] of xml.matchAll(/<manga(?:\s[^>]*)?>([\s\S]*?)<\/manga>/gi)) {
    const id = get(manga,'manga_mangadb_id');
    const title = get(manga,'manga_title');
    if (!/^\d+$/.test(id) || !title) continue;
    result.push({ type:'manga', provider:'mal', externalId:id, title, totalChapters:Number(get(manga,'manga_chapters')),
      totalVolumes:Number(get(manga,'manga_volumes')), chaptersRead:Number(get(manga,'my_read_chapters')),
      volumesRead:Number(get(manga,'my_read_volumes')), score:Number(get(manga,'my_score')), status:values[get(manga,'my_status')] || 'pending' });
  }
  if (!result.length) throw Error('El archivo no contiene títulos de anime o manga reconocibles.');
  return result;
}

module.exports = { catalog, fromMalXml };
