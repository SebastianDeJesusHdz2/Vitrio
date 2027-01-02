const { stripText } = require('./store.cjs');
const { gunzipSync } = require('node:zlib');

const encode = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[char]));
const labels = { game:'Videojuegos', anime:'Anime', manga:'Manga', movie:'Cine', series:'Series', book:'Libros' };
const statuses = { pending: 'Por ver', watching: 'En curso', finished: 'Terminada', on_hold: 'En pausa', dropped: 'Abandonada' };
const posterHosts = ['image.tmdb.org','cdn.myanimelist.net','static.tvmaze.com','m.media-amazon.com','images-na.ssl-images-amazon.com','covers.openlibrary.org','images.igdb.com'];
const embeddedPoster = (value) => typeof value === 'string' && /^data:image\/(?:png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(value);
function webPoster(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.port && !url.username && !url.password && posterHosts.includes(url.hostname) ? url.href : '';
  } catch { return ''; }
}
function catalogSelection(backup, listId = '') {
  const chosen = backup.lists.find((list) => list.id === listId);
  if (listId && !chosen) throw Error('La lista no está disponible en esta categoría.');
  const ids = chosen && new Set(chosen.items);
  return { chosen, entries:backup.library.filter((item) => !ids || ids.has(item.id)) };
}

function itemDetails(item) {
  const reading = item.type === 'manga' || item.type === 'book';
  const status = item.type==='movie'?({pending:'Por ver',watching:'Viendo',finished:'Vista'}[item.status]||statuses[item.status]):reading ? ({ pending:'Por leer', watching:'Leyendo', finished:'Terminado' }[item.status] || statuses[item.status]) : statuses[item.status];
  const editions = [...new Set(item.copies.filter((copy) => !copy.missing).map((copy) => copy.source).filter(Boolean))];
  return [
    item.authors?.join(', '), item.year, item.type === 'game' ? editions.join(' · ') : status, item.score ? item.score + '/10' : '',
    item.type === 'anime' && (item.watched || item.total) ? (item.watched || 0) + (item.total ? ' / ' + item.total : '') + ' episodios' : '',
    item.lastWatchedSeason ? 'Temporada ' + item.lastWatchedSeason : '',
    item.chaptersRead ? item.chaptersRead + ' capítulos' : '', item.volumesRead ? item.volumesRead + ' volúmenes' : '',
    item.type === 'book' && (item.pagesRead || item.totalPages) ? (item.pagesRead || 0) + (item.totalPages ? ' / ' + item.totalPages : '') + ' páginas' : '',
    item.publisher, item.gameInfo?.edition,
  ].filter(Boolean);
}

function catalog(backup, { listId = '', posters = new Map(), remote = false } = {}) {
  const { chosen, entries } = catalogSelection(backup,listId);
  const lists = backup.lists.filter((list) => !chosen || list.id === chosen.id);
  const memberships = new Map();
  for (const list of lists) {
    for (const id of list.items) {
      const tags = memberships.get(id) || [];
      tags.push(list.id);
      memberships.set(id,tags);
    }
  }
  const filters = [
    !backup.category && '<label>Categoría<select id="kind"><option value="">Todas</option>' +
      Object.entries(labels).map(([id,label]) => '<option value="' + id + '">' + label + '</option>').join('') + '</select></label>',
    !chosen && lists.length && '<label>Lista<select id="lists"><option value="">Todas</option>' +
      lists.map((list) => '<option value="' + encode(list.id) + '">' + encode(list.name) + '</option>').join('') + '</select></label>',
  ].filter(Boolean).join('');
  const cards = entries.map((item) => {
    const local = posters.get(item.id);
    const source = embeddedPoster(local) ? local : remote && (webPoster(item.poster) || webPoster(item.gameInfo?.poster));
    const image = source ? '<img alt="" loading="lazy" decoding="async" src="' + encode(source) + '">' : '';
    return '<article data-kind="' + encode(item.type) + '" data-lists="' + encode(JSON.stringify(memberships.get(item.id) || [])) + '">' +
      '<div class="cover"><span aria-hidden="true">' + encode(item.title.trim().split(/\s+/).slice(0,2).map(word => Array.from(word)[0]).join('').toLocaleUpperCase('es-MX')) + '</span>' + image + '</div>' +
      '<div class="details"><small>' + labels[item.type] + '</small><h2>' + encode(item.title) + '</h2><p>' + encode(itemDetails(item).join(' · ')) + '</p></div></article>';
  }).join('\n');
  const title = encode(chosen?.name || labels[backup.category] || 'Mi colección');
  const summary = (entries.length === 1 ? '1 título' : entries.length + ' títulos');
  const sources = remote ? ' ' + posterHosts.map(host => 'https://' + host).join(' ') : '';
  return `<!doctype html>
<html lang="es-MX">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:${sources}; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>${title} · Vitrio</title>
<style>
*{box-sizing:border-box}
body{margin:0;background:#121715;color:#edf3ee;font:15px system-ui,sans-serif;color-scheme:dark}
main{max-width:1380px;margin:auto;padding:42px clamp(16px,5vw,66px) 60px}
header{padding:0 0 26px;border-bottom:1px solid #35463d}
header span{color:#a4ebbc;font-weight:700} h1{font-size:clamp(32px,6vw,58px);letter-spacing:-.045em;margin:5px 0 0;overflow-wrap:anywhere}
.filters{display:flex;align-items:end;flex-wrap:wrap;gap:12px;margin:20px 0}
.filters label{display:grid;gap:5px;font-size:13px;color:#c5d4ca}
.filters label:first-child{flex:1;min-width:min(100%,220px)}
input,select{width:100%;min-height:40px;border-radius:8px;border:1px solid #52665a;background:#1b2620;color:#edf3ee;font:inherit;padding:8px 12px}
:focus-visible{outline:2px solid #a4ebbc;outline-offset:2px}
#total{margin:0 0 12px;color:#afc2b4}
.cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,226px),1fr));gap:14px}
article{min-width:0;display:flex;gap:12px;align-items:flex-start;border:1px solid #35463d;border-radius:10px;background:#1b2320;padding:12px;break-inside:avoid}
.cover{flex:0 0 58px;aspect-ratio:2/3;position:relative;display:grid;place-items:center;overflow:hidden;border-radius:6px;background:#273e33;color:#b9f3ce;font-weight:700}
.cover img{position:absolute;inset:0;background:#273e33;width:100%;height:100%;object-fit:cover}
.details{min-width:0;overflow-wrap:anywhere}small{color:#abedc1}
h2{font-size:1.05rem;line-height:1.28;margin:3px 0 0}article p{color:#c1cfc6;font-size:.83rem;margin:6px 0 0}
[hidden]{display:none!important}
@media print{body,article{background:white;color:black}main{padding:0}.filters{display:none}small,header span,article p,#total{color:#354139}.cover{print-color-adjust:exact}}
</style>
<main>
<header><span>Vitrio</span><h1>${title}</h1></header>
<div class="filters"><label>Buscar<input type="search" id="query" placeholder="Título o autor"></label>${filters}</div>
<p id="total" aria-live="polite">${summary}</p>
<div id="empty"${entries.length ? ' hidden' : ''}>Sin títulos para mostrar.</div>
<div class="cards">${cards}</div>
</main>
<script>
const byId = id => document.getElementById(id);
const normalize = value => value.toLocaleLowerCase('es-MX').normalize('NFD').replace(/\\p{M}/gu, '');
const cards = [...document.querySelectorAll('article')].map(element => ({
  element, title:normalize(element.querySelector('h2').textContent + ' ' + element.querySelector('p').textContent),
  kind:element.dataset.kind, lists:JSON.parse(element.dataset.lists)
}));
function filter() {
  const query = normalize(byId('query').value.trim());
  const kind = byId('kind')?.value;
  const list = byId('lists')?.value;
  let total = 0;
  for (const card of cards) {
    const match = card.title.includes(query) && (!kind || card.kind === kind) && (!list || card.lists.includes(list));
    card.element.hidden = !match;
    if (match) total++;
  }
  byId('total').textContent = total === 1 ? '1 título' : total + ' títulos';
  byId('empty').hidden = total > 0;
}
for (const image of [...document.images]) {
  const discard = () => image.remove();
  image.addEventListener('error',discard,{once:true});
  if (image.complete && !image.naturalWidth) discard();
}
for (const input of document.querySelectorAll('input,select')) input.addEventListener('input',filter);
</script>
</html>`;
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

module.exports = { catalog, catalogSelection, embeddedPoster, fromMalXml };
