const {catalogIndex}=require('./catalog.cjs');
const { DatabaseSync } = require('node:sqlite');
const { createHash, randomUUID } = require('node:crypto');
const { coverName } = require('./covers.cjs');

const types = ['game', 'anime', 'manga', 'movie', 'series', 'book'];
function categoryScope(category = '') {
  if (category !== '' && !types.includes(category)) throw Error('Categoría inválida.');
  return category;
}
function scopedLists(lists, ids) {
  return lists.map((list) => ({ ...list, items:list.items.filter((id) => ids.has(id)) })).filter((list) => list.items.length);
}
const statuses = ['pending', 'watching', 'finished', 'on_hold', 'dropped'];
const defaults = { theme:'dark', accent:'mint', surface:'forest', frame:'glow', region:'MX', currency:'MXN', offline:false, hiddenTabs:[] };
const stripText = (value, max = 4000) => String(value ?? '').trim().slice(0, max);
const key = (value) => stripText(value, 240);
const unique = (values) => [...new Set(values.map((value) => stripText(value, 120)).filter(Boolean))];
const number = (value) => Math.min(100000, Math.max(0, Math.floor(Number(value) || 0)));
const texts = (values) => unique(Array.isArray(values) ? values : []).slice(0, 32);
const safeUrl = (value) => {
  if (typeof value === 'string' && value.length <= 1100000 && /^data:image\/(?:png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(value)) return value;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' ? url.href : '';
  } catch { return ''; }
};

const numberDate = value => Number.isSafeInteger(value) && value>0 && value<8640000000000000 ? value : 0;
function itemFrom(raw) {
  const title = stripText(raw.title, 300);
  if (!title || !types.includes(raw.type)) throw Error('La ficha tiene un tipo o título inválido.');
  const provider = ['manual', 'mal', 'tmdb', 'omdb', 'tvmaze', 'playnite', 'heronite', 'openlibrary','googlebooks','anilist','steam','trakt','jellyfin','heroic','lutris','hardcover','hltb'].includes(raw.provider) ? raw.provider : 'manual';
  const externalId = key(raw.externalId);
  if (provider === 'mal' && !/^\d+$/.test(externalId)) throw Error('Identificador de MyAnimeList inválido.');
  const id = provider !== 'manual' && externalId ? [raw.type, provider, externalId].join(':') : key(raw.id) || randomUUID();
  const progress = typeof raw.progress === 'object' && raw.progress !== null ? raw.progress : {};
  return {
    id, title, type: raw.type, provider, externalId,
    aliases:texts(raw.aliases), tags:texts(raw.tags), franchise:stripText(raw.franchise,120),
    archived:raw.archived===true, releaseDate:/^\d{4}-\d{2}-\d{2}$/.test(raw.releaseDate) ? raw.releaseDate : '',
    history:Array.isArray(raw.history)?raw.history.filter(entry=>numberDate(entry?.at))
      .map(entry=>({at:entry.at,minutes:number(entry.minutes),units:number(entry.units)})):[],
    touched:numberDate(raw.touched), playMinutes:numberDate(raw.playMinutes), sessions:numberDate(raw.sessions),
    lastPlayed:numberDate(raw.lastPlayed), customPoster:safeUrl(raw.customPoster),
    duration:number(raw.duration), audioPosition:number(raw.audioPosition),
    loan:stripText(raw.loan,120), due:/^\d{4}-\d{2}-\d{2}$/.test(raw.due)?raw.due:'',
    creator:stripText(raw.creator,160), cycle:number(raw.cycle),
    preferredLauncher:['auto','steam','playnite','local'].includes(raw.preferredLauncher)?raw.preferredLauncher:'auto',
    targetCurrency:['MXN','USD','EUR'].includes(raw.targetCurrency)?raw.targetCurrency:'MXN',
    paid:Math.max(0,Number(raw.paid)||0),purchaseCurrency:['MXN','USD','EUR'].includes(raw.purchaseCurrency)?raw.purchaseCurrency:'MXN',
    targetPrice:Math.max(0,Number(raw.targetPrice)||0), wishlist:raw.wishlist===true,
    year: Math.max(0, Math.min(3000, Number(raw.year) || 0)),
    status: statuses.includes(raw.status) ? raw.status : 'pending',
    score: Math.max(0, Math.min(10, Math.floor(Number(raw.score) || 0))),
    ...(['anime','series'].includes(raw.type)?{aired:number(raw.aired),newEpisodes:raw.newEpisodes===true}:{}),
    watched: Math.max(0, Math.floor(Number(raw.watched) || 0)),
    total: Math.max(0, Math.floor(Number(raw.total) || 0)),
    episodes: Array.isArray(raw.episodes) ? unique(raw.episodes).slice(0, 100000) : [],
    episodeCounts: Object.fromEntries(Object.entries(progress).filter(([season, count]) => /^\d{1,3}$/.test(season) && Number.isInteger(count) && count >= 0).slice(0, 150)),
    ...(raw.type === 'series' && Number.isInteger(raw.lastWatchedSeason) && raw.lastWatchedSeason >= 1 && raw.lastWatchedSeason <= 150
      ? { lastWatchedSeason: raw.lastWatchedSeason } : {}),
    ...(raw.type === 'series' ? {
      episodeOmissions: Array.isArray(raw.episodeOmissions) ? unique(raw.episodeOmissions).slice(0, 100000) : [],
      manualSeasons: Object.fromEntries(Object.entries(raw.manualSeasons || {}).filter(([season, count]) =>
        /^[1-9]\d{0,2}$/.test(season) && Number(season) <= 150 && Number.isInteger(count) && count >= 1 && count <= 5000)),
    } : {}),
    ...(raw.type === 'manga' ? {
      chaptersRead:number(raw.chaptersRead), totalChapters:number(raw.totalChapters),
      volumesRead:number(raw.volumesRead), totalVolumes:number(raw.totalVolumes),
    } : {}),
    ...(raw.type === 'book' ? {
      authors:texts(raw.authors), isbn:stripText(raw.isbn,20), publisher:stripText(raw.publisher,160),
      language:stripText(raw.language,50), workId:stripText(raw.workId,24),
      pagesRead:number(raw.pagesRead), totalPages:number(raw.totalPages),
    } : {}),
    ...(raw.type === 'game' && raw.gameInfo?.id ? {
      gameInfo: { id:stripText(raw.gameInfo.id,18), name:stripText(raw.gameInfo.name,300),
        date:stripText(raw.gameInfo.date,10), edition:stripText(raw.gameInfo.edition,120),
        summary:stripText(raw.gameInfo.summary), poster:safeUrl(raw.gameInfo.poster), genres:texts(raw.gameInfo.genres),
        platforms:texts(raw.gameInfo.platforms), developers:texts(raw.gameInfo.developers), publishers:texts(raw.gameInfo.publishers) },
    } : {}),
    poster: safeUrl(raw.poster),
    description: stripText(raw.description),
    notes: stripText(raw.notes),
    favorite: raw.favorite === true,
    favoriteOverride: typeof raw.favoriteOverride === 'boolean' ? raw.favoriteOverride : null,
    copies: (Array.isArray(raw.copies) ? raw.copies : []).filter((copy) => copy && key(copy.id)).slice(0, 1000).map((copy) => ({
      id: key(copy.id), source: stripText(copy.source, 100), platforms: unique(Array.isArray(copy.platforms) ? copy.platforms : []),
      installed: copy.installed === true, missing: copy.missing === true,
      favorite: copy.favorite === true, cover:coverName(copy.cover),
    })),
    steamId: /^\d+$/.test(String(raw.steamId || '')) ? String(raw.steamId) : '',
    demo: Number.isInteger(raw.demo) ? Math.min(7, Math.max(0, raw.demo)) : null,
  };
}

function openStore(path) {
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS library (id TEXT PRIMARY KEY, data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS lists (id TEXT PRIMARY KEY, data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS config (id TEXT PRIMARY KEY, data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS cache (id TEXT PRIMARY KEY, saved INTEGER NOT NULL, data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS pending (id TEXT PRIMARY KEY, data TEXT NOT NULL);
  `);
  if(path!==':memory:'&&db.prepare('PRAGMA user_version').get().user_version<4&&db.prepare('SELECT 1 FROM library LIMIT 1').get()){
    const backup=path+'.pre-4-'+Date.now();
    db.prepare('VACUUM INTO ?').run(backup);
    require('node:fs').chmodSync(backup,0o600);
  }
  const catalog=catalogIndex(db);
  const tables = new Set(['library', 'lists', 'config', 'pending']);
  function sqlTable(table) {
    if (!tables.has(table)) throw Error('Tabla inválida.');
    return table;
  }
  const get = (table, id) => {
    const row = db.prepare('SELECT data FROM ' + sqlTable(table) + ' WHERE id=?').get(id);
    return row ? JSON.parse(row.data) : undefined;
  };
  const all = (table) => db.prepare('SELECT data FROM ' + sqlTable(table)).all().map((row) => JSON.parse(row.data));
  const put = (table, id, value) => {
    db.prepare('INSERT INTO ' + sqlTable(table) + ' (id,data) VALUES (?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data').run(id, JSON.stringify(value));
    return value;
  };
  const remove = (table, id) => db.prepare('DELETE FROM ' + sqlTable(table) + ' WHERE id=?').run(id);
  function transaction(action) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const value = action();
      db.exec('COMMIT');
      return value;
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }
  function saveItem(input, recordFavoriteChange = true) {
    const normalized = itemFrom(input);
    const existing = get('library', normalized.id);
    const item = itemFrom({ ...existing, ...input, id: normalized.id, progress: input.episodeCounts ?? existing?.episodeCounts ?? input.progress });
    if (recordFavoriteChange !== false && item.type === 'game' &&
        typeof input.favorite === 'boolean' && input.favorite !== existing?.favorite && item.favoriteOverride === null) {
      item.favoriteOverride = input.favorite;
    }
    return put('library', item.id, item);
  }
  function listFrom(raw) {
    const name = stripText(raw.name, 90);
    if (!name) throw Error('Escribe el nombre de la lista.');
    return { id: key(raw.id) || randomUUID(), name, items: unique(Array.isArray(raw.items) ? raw.items : []) };
  }
  function saveList(raw) {
    const value = listFrom(raw);
    return put('lists', value.id, value);
  }
  function settings() { return { ...defaults, ...get('config', 'settings') }; }
  function saveSettings(input) {
    const current = settings();
    for (const [name, allowed] of Object.entries({
      view:['grid','dense','rows','shelf','minimal','table','carousel','detail'],theme:['dark','light','system','amoled'], accent:['mint','orchid','amber','ocean','rose','slate','coral','lime','teal','ruby','copper','lavender','olive','fuchsia','electric'],
      surface:['forest','graphite','navy','stone','smoke'], frame:['glow','line','double','dashed','none'], currency:['MXN','USD','EUR'],
    })) {
      if (allowed.includes(input[name])) current[name] = input[name];
    }
    if (/^[A-Z]{2}$/.test(input.region ?? '')) current.region = input.region;
    for (const flag of ['includeAdult','autoSync','autoBackup','compactNav','reduceMotion','contrast']) {
      if (typeof input[flag] === 'boolean') current[flag] = input[flag];
    }
    if(['home',...types].includes(input.startPage))current.startPage=input.startPage;
    for(const field of ['zoom','cardWidth','goal','coverLimit','retention']){
      const [min,max]=({zoom:[80,125],cardWidth:[120,260],goal:[1,10000],coverLimit:[1,8],retention:[1,30]})[field];
      if(Number.isInteger(input[field])&&input[field]>=min&&input[field]<=max)current[field]=input[field];
    }
    if(Array.isArray(input.blocks))current.blocks=unique(input.blocks).slice(0,12);
    if(Array.isArray(input.rules))current.rules=input.rules.slice(0,100).filter(r=>r?.name&&r?.query).map(r=>({
      name:stripText(r.name,80),query:stripText(r.query,500),pin:r.pin===true,sort:stripText(r.sort,24)
    }));
    if(typeof input.autoEpisodes==='boolean')current.autoEpisodes=input.autoEpisodes;
    if (typeof input.offline === 'boolean') current.offline = input.offline;
    if (Array.isArray(input.hiddenTabs)) current.hiddenTabs = types.filter((type) => input.hiddenTabs.includes(type));
    return put('config', 'settings', current);
  }
  function cacheGet(id) {
    const row = db.prepare('SELECT saved,data FROM cache WHERE id = ?').get(id);
    return row ? { saved: row.saved, data: JSON.parse(row.data) } : undefined;
  }
  function cacheSave(id, value) {
    db.prepare('INSERT OR REPLACE INTO cache VALUES (?,?,?)').run(id, Date.now(), JSON.stringify(value));
    db.exec('DELETE FROM cache WHERE saved < (SELECT saved FROM cache ORDER BY saved DESC LIMIT 1 OFFSET 1999)');
    return value;
  }
  function importGameLibrary(input, text, provider) {
    const label = provider === 'heronite' ? 'Heronite' : 'Playnite';
    if (input.schema !== 1 || !key(input.libraryId) || !Array.isArray(input.games) || input.complete !== true) {
      throw Error('La exportación de ' + label + ' está incompleta o tiene un formato incompatible.');
    }
    if (input.games.length > 100000 || input.games.some((game) => !game || !key(game.id) || !stripText(game.title, 300))) {
      throw Error('La exportación contiene juegos inválidos.');
    }
    const hash = createHash('sha256').update(text).digest('hex');
    const configKey = provider + ':' + key(input.libraryId);
    const prefix = gameCopyPrefix(provider, input.libraryId);
    const existingImport = get('config', configKey);
    if (existingImport?.hash === hash) return { unchanged: true };
    const importedAt = Date.parse(input.generatedAt);
    if (!Number.isFinite(importedAt)) throw Error('La exportación tiene una fecha inválida.');
    if (existingImport?.importedAt > importedAt) throw Error('Ya hay una exportación más reciente de esta biblioteca.');
    return transaction(() => {
      const previous = all('library').filter((item) => item.type === 'game');
      const byCopy = new Map(previous.flatMap((item) => item.copies.map((copy) => [copy.id, item.id])));
      const bySteam = new Map(previous.filter((item) => item.steamId).map((item) => [item.steamId, item.id]));
      const grouped = new Map();
      for (const game of input.games) {
        const copyId = prefix + key(game.id);
        const steamId = /^\d+$/.test(String(game.steamId || '')) ? String(game.steamId) : '';
        const name = stripText(game.title, 300);
        const identity = byCopy.get(copyId) || bySteam.get(steamId) || ['game', provider, steamId ? 'steam/' + steamId : copyId].join(':');
        if (steamId) bySteam.set(steamId, identity);
        if (!grouped.has(identity)) grouped.set(identity, { name, steamId, year: game.year, copies: new Map() });
        grouped.get(identity).copies.set(copyId, {
          id: copyId, source: game.source || label, platforms: game.platforms, installed: game.installed,
          favorite: typeof game.favorite === 'boolean' ? game.favorite : undefined, cover:game.cover,
        });
      }
      for (const item of previous) {
        if (!item.copies.some((copy) => copy.id.startsWith(prefix))) continue;
        if (!grouped.has(item.id)) grouped.set(item.id, { name: item.title, steamId: item.steamId, copies: new Map() });
      }
      for (const [id, group] of grouped) {
        const old = get('library', id);
        const retained = (old?.copies || []).filter((copy) => !group.copies.has(copy.id)).map((copy) =>
          copy.id.startsWith(prefix) ? { ...copy, missing: true } : copy);
        const copies = [...group.copies.values(), ...retained];
        const favoriteOverride = old?.favoriteOverride ??
          (old?.favorite && old.copies.every((copy) => copy.favorite === undefined) ? true : null);
        const favorite = favoriteOverride ?? (copies.some((copy) => !copy.missing && copy.favorite) ||
          (copies.every((copy) => copy.favorite === undefined) && old?.favorite === true));
        saveItem({ ...old, id, type:'game', title:old && old.provider !== provider ? old.title : group.name,
          provider:old?.provider || provider, externalId:old ? old.externalId : id.slice(('game:' + provider + ':').length),
          copies, favorite, favoriteOverride,
          steamId:group.steamId || old?.steamId, year:group.year || old?.year },false);
      }
      const info = { hash, importedAt, count: input.games.length };
      put('config', configKey, info);
      put('config', provider === 'heronite' ? 'lastHeronite' : 'lastPlaynite', info);
      return info;
    });
  }
  const playniteImport = (input, text) => importGameLibrary(input, text, 'playnite');
  const heroniteImport = (input, text) => importGameLibrary(input, text, 'heronite');

  function clearCategory(category,nested=false) {
    const scope = categoryScope(category);
    if (!scope) throw Error('Elige una categoría para eliminar.');
    const apply=() => {
      const ids = new Set(all('library').filter((item) => item.type === scope).map((item) => item.id));
      for (const id of ids) {
        remove('library', id);
        remove('pending', id);
        remove('config','online-cover:' + id);
        remove('config','launch:' + id);
        remove('config','session:'+id);
        remove('config','parts:'+id);
      }
      for (const list of all('lists')) {
        const items = list.items.filter((id) => !ids.has(id));
        if (items.length && items.length !== list.items.length) saveList({ ...list, items });
        else if (!items.length && list.items.length) remove('lists', list.id);
      }
      db.prepare("DELETE FROM config WHERE id GLOB 'trash:*' AND json_extract(data,'$.item.type')=?").run(scope);
      if (scope === 'game') {
        db.exec(`DELETE FROM config WHERE id IN ('watch','lastPlaynite','lastHeronite')
          OR id GLOB 'playnite:*' OR id GLOB 'heronite:*'`);
      }
      if (scope === 'anime' || scope === 'manga') {
        remove('config', scope === 'anime' ? 'malSync' : 'malSync:manga');
        db.prepare('DELETE FROM config WHERE id GLOB ?').run('malItem:*:' + scope + ':mal:*');
        db.prepare('DELETE FROM pending WHERE id GLOB ?').run(scope + ':mal:*');
      }
      return ids.size;
    };
    return nested?apply():transaction(apply);
  }

  function backup(category = '') {
    const scope = categoryScope(category);
    const library = all('library').filter((item) => !scope || item.type === scope).map((item) => ({
      ...item, copies:item.copies.map(({ installed, ...portable }) => portable),
    }));
    const ids = new Set(library.map((item) => item.id));
    return { schema:scope ? 2 : 1, createdAt:new Date().toISOString(),
      ...(scope ? { category:scope } : { settings:settings() }),
      library, lists:scope ? scopedLists(all('lists'),ids) : all('lists'),
      pending:all('pending').filter((entry) => entry.account && ids.has(entry.id)) };
  }
  function restore(value, category = '', mode='merge') {
    if (![1,2].includes(value?.schema) || !Array.isArray(value.library) || !Array.isArray(value.lists) || value.library.length > 100000 || value.lists.length > 5000) {
      throw Error('Formato de respaldo incompatible.');
    }
    const storedCategory = categoryScope(value.category);
    if (value.schema === 2 && !storedCategory) throw Error('Falta la categoría del respaldo parcial.');
    const requested = categoryScope(category);
    if (storedCategory && requested && storedCategory !== requested) throw Error('El respaldo corresponde a otra categoría.');
    const scope = storedCategory || requested;
    if(!['merge','missing','replace'].includes(mode))throw Error('Modo inválido.');
    const items = value.library.filter((item) => !scope || item?.type === scope)
      .map((item) => itemFrom({ ...item, progress:item?.episodeCounts,
        copies:Array.isArray(item?.copies) ? item.copies.map((copy) => copy && { ...copy, installed:false }) : [],
      }));
    const ids = new Set(items.map((item) => item.id));
    if(ids.size!==items.length)throw Error('Hay identificadores repetidos en el respaldo.');
    const parsedLists = value.lists.map(listFrom);
    const lists = scope ? scopedLists(parsedLists,ids) : parsedLists;
    const malIds = new Set(items.filter((item) => item.provider === 'mal').map((item) => item.id));
    return transaction(() => {
      if(mode==='replace') {
        if(!scope)throw Error('Elige una categoría para reemplazar.');
        clearCategory(scope,true);
      }
      const skipped=new Set();
      let applied=0;
      for (const item of items) {
        const existing = get('library',item.id);
        if(mode==='missing'&&existing){skipped.add(item.id);continue;}
        applied++;
        if (existing && existing.type !== item.type) throw Error('Una ficha del respaldo usa un identificador de otra categoría.');
        saveItem(item,false);
      }
      for (const list of lists) {
        const existing = (scope||mode==='missing') && get('lists',list.id);
        saveList(existing ? { ...existing, items:[...existing.items,...list.items] } : list);
      }
      if (mode!=='missing' && !scope && value.settings && typeof value.settings === 'object') saveSettings(value.settings);
      if (Array.isArray(value.pending)) {
        for (const change of value.pending) {
          if (change?.account && malIds.has(change.id) && !skipped.has(change.id)) {
            const fields=['watched','chaptersRead','volumesRead','status','score'];
            const clean=obj=>Object.fromEntries(fields.filter(f=>typeof obj?.[f]==='string'||Number.isFinite(obj?.[f])).map(f=>[f,obj[f]]));
            const conflict=Array.isArray(change.conflict)?change.conflict.filter(f=>fields.includes(f)&&change.remote?.[f]!=null):[];
            put('pending', key(change.id), {id:key(change.id),account:key(change.account),base:clean(change.base),
              ...(conflict.length?{conflict,remote:clean(change.remote)}:{})});
          }
        }
      }
      return { items: applied, lists: lists.length };
    });
  }
  return { db, catalog, get, all, put, remove, transaction, saveItem, saveList, settings, saveSettings, cacheGet, cacheSave, playniteImport, heroniteImport, clearCategory, backup, restore };
}

function gameCopyPrefix(provider, libraryId) {
  return (provider === 'heronite' ? 'heronite/' : '') + key(libraryId) + '/';
}

module.exports = { openStore, itemFrom, stripText, categoryScope, gameCopyPrefix };
