const crypto = require('node:crypto');
const http = require('node:http');
const { stripText } = require('./store.cjs');
const { createGameSearch } = require('./game-search.cjs');
const { createExtraCatalogs } = require('./extra-catalogs.cjs');
const { API_KEYS } = require('./api-key-backup.cjs');

const hour = 3600000;
const day = 24 * hour;
const MAL_REDIRECT = 'http://127.0.0.1:34191/callback';
const policy = {
  mal: { gap: 1000, quota: 400 }, tmdb: { gap: 500, quota: 500 }, omdb: { gap: 1000, quota: 200 },
  tvmaze: { gap: 1000, quota: 400 }, prices: { gap: 1000, quota: 400 }, exchange:{gap:1000,quota:3},
  anilist:{gap:2200,quota:350},
  googlebooks:{gap:600,quota:200},
  cheapshark:{gap:1250,quota:105},
  igdb:{gap:1000,quota:80}, openlibrary:{gap:1200,quota:100},
};
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const collection = (value) => Array.isArray(value) ? value : [];
const yearOf = (value) => Number(String(value || '').slice(0, 4)) || 0;
const textOnly = (value) => stripText(String(value || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' '));
const query = (values) => new URLSearchParams(Object.entries(values).filter(([, value]) => value !== undefined));
const malKinds = {
  anime: { fields:{ watched:'num_episodes_watched' }, write:{ watched:'num_watched_episodes' }, active:'watching', pending:'plan_to_watch' },
  manga: { fields:{ chaptersRead:'num_chapters_read', volumesRead:'num_volumes_read' }, write:{ chaptersRead:'num_chapters_read', volumesRead:'num_volumes_read' }, active:'reading', pending:'plan_to_read' },
};
const syncKey = (type) => type === 'manga' ? 'malSync:manga' : 'malSync';

class RequestError extends Error {
  constructor(message, status) { super(message); this.status = status; }
}

function createApi(store, secrets, openLink, fetcher = globalThis.fetch) {
  const inflight = new Map();
  const queue = [];
  let active = 0;
  const providers = new Map();
  let authRunning = false;
  let refreshRunning;
  const syncRunning = new Map();
  const extra = createExtraCatalogs({ request, cached, secrets });
  function state(name) {
    if (!providers.has(name)) providers.set(name, { tail: Promise.resolve(), next: 0 });
    return providers.get(name);
  }
  function slot(task) {
    return new Promise((resolve, reject) => {
      const work = () => {
        active += 1;
        Promise.resolve().then(task).then(resolve, reject).finally(() => {
          active -= 1;
          queue.shift()?.();
        });
      };
      if (active < 2) work();
      else queue.push(work);
    });
  }
  function cached(name, id, ttl, task, { stale = true, emptyTtl = hour, fresh = false } = {}) {
    const cacheId = name + ':' + id;
    const previous = ttl ? store.cacheGet(cacheId) : undefined;
    if (!fresh && previous && Date.now() - previous.saved < (Array.isArray(previous.data) && previous.data.length === 0 ? emptyTtl : ttl)) {
      return Promise.resolve({ data: previous.data, saved: previous.saved, stale: false });
    }
    if (inflight.has(cacheId)) return inflight.get(cacheId);
    const pending = Promise.resolve().then(task).then((data) => {
      if (ttl) store.cacheSave(cacheId, data);
      return { data, saved: Date.now(), stale: false };
    }).catch((error) => {
      if (previous && stale && error.status !== 401 && error.status !== 403) {
        return { data: previous.data, saved: previous.saved, stale: true };
      }
      throw error;
    }).finally(() => inflight.delete(cacheId));
    inflight.set(cacheId, pending);
    return pending;
  }
  function schedule(name, task) {
    const gate = state(name);
    const result = gate.tail.then(async () => {
      await wait(Math.max(0, gate.next - Date.now()));
      return slot(async () => {
        gate.next = Date.now() + policy[name].gap;
        return task();
      });
    });
    gate.tail = result.catch(() => {});
    return result;
  }
  async function request(name, url, options = {}) {
    const method = options.method ?? 'GET';
    for (let attempt = 0; ; attempt += 1) {
      try {
        return await schedule(name, async () => {
          if (store.settings().offline) throw new RequestError('Modo sin conexión activado.', 0);
          const today = new Date().toLocaleDateString('sv-SE');
          const stats = store.get('config', 'api:' + name) || {};
          const count = stats.day === today ? stats.count : 0;
          if (count >= policy[name].quota) throw new RequestError('Se alcanzó el presupuesto diario de este proveedor.', 429);
          if (stats.pausedUntil > Date.now()) throw new RequestError('Proveedor en pausa. Puedes seguir usando la biblioteca local.', 429);
          store.put('config', 'api:' + name, { ...stats, day: today, count: count + 1, last: Date.now() });
          let response;
          try {
            response = await fetcher(url, { ...options, signal: AbortSignal.timeout(10000), redirect: 'error' });
          } catch {
            throw new RequestError('El proveedor no respondió. Revisa la conexión.', 503);
          }
          if (response.status === 429) {
            const value = response.headers.get('retry-after');
            const specified = value !== null && (/^\d+$/.test(value) ? Number(value) * 1000 : Date.parse(value) - Date.now());
            const cooldown = Number.isFinite(specified) && specified > 0 ? specified : Math.min(900000, Math.max(60000, (stats.cooldown || 30000) * 2));
            store.put('config', 'api:' + name, { day: today, count: count + 1, last: Date.now(), pausedUntil: Date.now() + cooldown, cooldown, reason: 'HTTP 429' });
            throw new RequestError('El servicio limitó las consultas temporalmente.', 429);
          }
          if (response.status === 401 || response.status === 403) throw new RequestError('El proveedor requiere credenciales válidas o permisos adicionales.', response.status);
          if (!response.ok) throw new RequestError('El proveedor respondió con HTTP ' + response.status + '.', response.status);
          if (stats.pausedUntil || stats.cooldown) store.put('config', 'api:' + name, { day: today, count: count + 1, last: Date.now() });
          return response.status === 204 ? {} : response.json();
        });
      } catch (error) {
        if (method !== 'GET' || error.status < 500 || !error.status) throw error;
        if (attempt >= 2) {
          const stats = store.get('config', 'api:' + name) || {};
          store.put('config', 'api:' + name, { ...stats, pausedUntil: Date.now() + 5 * 60000, reason: 'Sin respuesta' });
          throw error;
        }
        await wait(500 * 2 ** attempt + Math.random() * 250);
      }
    }
  }
  const requireSecret = (name, message) => {
    const value = secrets.get(name);
    if (!value) throw Error(message);
    return value;
  };
  function tmdb(path, params) {
    const token = requireSecret('tmdb', 'Agrega el token de lectura de TMDB en Configuración.');
    return request('tmdb', 'https://api.themoviedb.org/3/' + path + '?' + query({ language: 'es-MX', ...params }), { headers: { Authorization: 'Bearer ' + token } });
  }
  function omdb(params) {
    const token = requireSecret('omdb', 'Agrega la clave gratuita de OMDb en Configuración.');
    return request('omdb', 'https://www.omdbapi.com/?' + query({ apikey: token, ...params }));
  }
  const tvmaze = (path) => request('tvmaze', 'https://api.tvmaze.com/' + path);
  function malItem(node, type) {
    return { type, title: node.title, provider: 'mal', externalId: String(node.id),
      aliases:[node.alternative_titles?.en,node.alternative_titles?.ja,...(node.alternative_titles?.synonyms||[])].filter(Boolean),
      releaseDate:node.start_date, year: yearOf(node.start_date), description: node.synopsis,
      ...(type === 'manga' ? { totalChapters:node.num_chapters, totalVolumes:node.num_volumes } : { total:node.num_episodes }),
      poster: node.main_picture?.large || node.main_picture?.medium };
  }
  const malFields = (type) => 'id,title,main_picture,start_date,alternative_titles,synopsis,' + (type === 'manga' ? 'num_chapters,num_volumes' : 'num_episodes');
  async function search(type, term, provider) {
    term = stripText(term, 160);
    if (term.length < 2) return { data: [], stale: false };
    const key = type + ':search:' + term.toLocaleLowerCase('es-MX');
    if(type==='book'&&provider==='googlebooks'){
      return cached(provider,key,day,async()=>{
        const url='https://www.googleapis.com/books/v1/volumes?'+query({q:term,maxResults:30,printType:'books',key:secrets.get('googlebooks')||undefined});
        const data=await request(provider,url);
        return collection(data.items).filter(row=>row.id&&row.volumeInfo?.title).map(({id,volumeInfo:v})=>({
          type,provider,externalId:id,title:v.title,authors:v.authors||[],totalPages:v.pageCount,
          description:textOnly(v.description),publisher:v.publisher,language:v.language,
          isbn:v.industryIdentifiers?.find(x=>x.type==='ISBN_13')?.identifier||v.industryIdentifiers?.[0]?.identifier,
          releaseDate:v.publishedDate,year:yearOf(v.publishedDate),poster:v.imageLinks?.thumbnail?.replace(/^http:/,'https:')
        }));
      });
    }
    if (type === 'book') return extra.books(term);
    if (type === 'anime' || type === 'manga') {
      return cached('mal', key+':v3:'+!!store.settings().includeAdult, day, async () => {
        const path = type + '?' + query({ q: term, limit: '100', nsfw:String(!!store.settings().includeAdult), fields: malFields(type) });
        const result = account() ? await malAuthorized(path) : await request('mal', 'https://api.myanimelist.net/v2/' + path, {
          headers: { 'X-MAL-CLIENT-ID': requireSecret('malClient', 'Agrega el ID de cliente de MyAnimeList en Configuración.') },
        });
        return collection(result.data).filter((entry) => entry?.node?.id && entry.node.title).map(({ node }) => malItem(node,type));
      });
    }
    if (!['movie', 'series'].includes(type)) throw Error('Apartado inválido.');
    if (type === 'series' && provider === 'tvmaze') {
      return cached('tvmaze', key, day, async () => collection(await tvmaze('search/shows?' + query({ q: term }))).slice(0, 20).map(({ show }) => ({
        type, provider: 'tvmaze', externalId: String(show.id), title: show.name, year: yearOf(show.premiered),
        poster: show.image?.medium, description: textOnly(show.summary),
      })));
    }
    if (type === 'movie' && provider === 'omdb') {
      return cached('omdb', key, day, async () => {
        const result = await omdb({ s: term, type });
        if (result.Response === 'False' && !/not found|too many results/i.test(result.Error || '')) throw Error('OMDb devolvió ' + stripText(result.Error, 120));
        return collection(result.Search).map((x) => ({ type, provider: 'omdb', externalId: x.imdbID, title: x.Title, year: yearOf(x.Year), poster: x.Poster }));
      });
    }
    return cached('tmdb', key, day, async () => {
      const result = await tmdb('search/' + (type === 'movie' ? 'movie' : 'tv'), { query: term, page: 1, include_adult: false });
      return collection(result.results).slice(0, 20).map((x) => ({
        type, provider: 'tmdb', externalId: String(x.id), title: x.title || x.name,
        year: yearOf(x.release_date || x.first_air_date), description: x.overview,
        poster: x.poster_path ? 'https://image.tmdb.org/t/p/w342' + x.poster_path : '',
      }));
    });
  }
  async function animeAired(item,fresh=false){
    const external=Number(item.externalId);
    if(!Number.isSafeInteger(external)||external<1)throw Error('Identificador de anime inválido.');
    return cached('anilist','aired:'+item.provider+':'+external,6*hour,async()=>{
      const field=item.provider==='mal'?'idMal':'id';
      const response=await request('anilist','https://graphql.anilist.co',{
        method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({query:'query($id:Int!){Media('+field+':$id,type:ANIME){status episodes nextAiringEpisode{episode airingAt}}}',variables:{id:external}})
      });
      const media=response.data?.Media;
      if(media?.status==='NOT_YET_RELEASED')return 0;
      if(media?.status==='FINISHED'&&media.episodes>0)return media.episodes;
      const next=media?.nextAiringEpisode;
      if(next?.episode>0)return Math.max(0,next.episode-(next.airingAt*1000>Date.now()?1:0));
      throw Error('No se pudo confirmar el último episodio. Introduce el número de episodios estrenados.');
    },{fresh});
  }
  async function episodes(item, seasonValue, fresh=false) {
    const season = Number(seasonValue);
    if (!Number.isInteger(season) || season < 1 || season > 150) throw Error('Temporada inválida.');
    const external = item.externalId;
    if (!/^\d+$/.test(external)) return { data: [], stale: false };
    if (item.provider === 'tvmaze') {
      const result = await cached('tvmaze', 'episodes:' + external, 6*hour, () => tvmaze('shows/' + external + '/episodes'),{fresh});
      return { ...result, data: result.data.filter((x) => x.season === season).map((x) => ({ number: x.number, title: x.name,airDate:x.airdate||null,airstamp:x.airstamp })) };
    }
    if (item.provider === 'tmdb') {
      return cached('tmdb', 'episodes:v41:' + external + ':' + season, 6*hour, async () => {
        const result = await tmdb('tv/' + external + '/season/' + season);
        return collection(result.episodes).map((x) => ({ number: x.episode_number, title: x.name,airDate:x.air_date||null }));
      },{fresh});
    }
    return { data: [], stale: false };
  }
  async function seasons(item,fresh=false) {
    const external = item.externalId;
    if (!/^\d+$/.test(external)) return { data:[], stale:false };
    if (item.provider === 'tvmaze') {
      const result = await cached('tvmaze', 'episodes:' + external, 6*hour, () => tvmaze('shows/' + external + '/episodes'),{fresh});
      const grouped = new Map();
      for (const { season, number, name,airdate,airstamp } of result.data) {
        if (!Number.isInteger(season) || season <= 0 || !Number.isInteger(number) || number <= 0) continue;
        if (!grouped.has(season)) grouped.set(season,[]);
        grouped.get(season).push({ number, title:name,airDate:airdate||null,airstamp });
      }
      return { ...result, data:[...grouped].sort(([a],[b]) => a-b).map(([number, episodes]) => ({ number, episodes })) };
    }
    if (item.provider === 'tmdb') {
      return cached('tmdb','seasons:v41:' + external,6*hour,async () => {
        const data = await tmdb('tv/' + external, {});
        const last=data.last_episode_to_air;
        const latest=last?.season_number>0&&last.episode_number>0&&last.air_date&&last.air_date<=new Date().toLocaleDateString('sv-SE')?
          {season:last.season_number,number:last.episode_number}:null;
        return collection(data.seasons).filter((row) => Number.isInteger(row.season_number) && row.season_number > 0)
          .map((row) => ({ number:row.season_number, count:row.episode_count,airDate:row.air_date||null,latest })).sort((a,b) => a.number-b.number);
      },{fresh});
    }
    return { data:[], stale:false };
  }
  function prices(term, steamId) {
    term = stripText(term, 150);
    if (term.length < 2 && !/^\d+$/.test(steamId ?? '')) throw Error('Introduce el nombre del juego.');
    const params = /^\d+$/.test(steamId ?? '') ? { steam_id: steamId } : { q: term, limit: 3 };
    return cached('prices', JSON.stringify(params), 30 * 60000, async () => {
      const result = await request('prices', 'https://superduperbundle.com/api/v1/lookup/?' + query({ ...params, client: 'vitrio' }));
      return collection(result.results).map((game) => ({
        name: game.name, url: game.url, currency: game.currency || 'USD', state: game.state, steamId: game.steam_app_id,
        year:yearOf(game.release_date || game.release_year || game.year),
        offers: collection(game.offers).map((offer) => ({ ...offer, currency: offer.currency || game.currency || 'USD' })),
      }));
    });
  }
  function exchangeRates() {
    return cached('exchange','EUR-USD-MXN',day,async () => {
      const rows = await request('exchange','https://api.frankfurter.dev/v2/rates?base=EUR&quotes=USD,MXN');
      const rates = { EUR:1 };
      const dates = [];
      for (const row of collection(rows)) {
        if (row.base === 'EUR' && ['USD','MXN'].includes(row.quote) && Number.isFinite(row.rate) && row.rate > 0) {
          rates[row.quote] = row.rate;
          if (typeof row.date === 'string') dates.push(row.date);
        }
      }
      if (!rates.USD || !rates.MXN) throw Error('No hay un tipo de cambio disponible.');
      return { rates, date:dates.sort()[0] || '' };
    });
  }
  function credentials() {
    return { ...Object.fromEntries(API_KEYS.map(key => [key,!!secrets.get(key)])), secure:secrets.persistent };
  }
  function account() {
    const token = secrets.get('malToken');
    return token?.account && token?.name ? { id: token.account, name: token.name } : null;
  }
  function tokenData(result, previous = {}) {
    if (!result.access_token) throw Error('MyAnimeList no devolvió una autorización válida.');
    return { account: previous.account, name: previous.name, access: result.access_token, refresh: result.refresh_token || previous.refresh, expiry: Date.now() + (Number(result.expires_in) || 3600) * 1000 };
  }
  async function tokenRequest(params, clientSecret) {
    try {
      return await request('mal', 'https://myanimelist.net/v1/oauth2/token', {
        method: 'POST', body: query({ ...params, client_secret: clientSecret || undefined }),
      });
    } catch (error) {
      if (![400, 401, 403].includes(error.status)) throw error;
      throw Error('MyAnimeList rechazó el token. Revisa el ID y el secreto del cliente Web, y confirma que la URL de retorno registrada sea ' + MAL_REDIRECT + '.');
    }
  }
  async function authorization() {
    if (authRunning) throw Error('Ya hay una autorización en curso.');
    const client = requireSecret('malClient', 'Agrega el ID de cliente de MyAnimeList.');
    const clientSecret = secrets.get('malSecret');
    authRunning = true;
    const verifier = crypto.randomBytes(48).toString('base64url');
    const stateValue = crypto.randomBytes(32).toString('base64url');
    let server;
    let timer;
    try {
      const code = await new Promise((resolve, reject) => {
        server = http.createServer((req, res) => {
          const url = new URL(req.url, MAL_REDIRECT);
          if (url.pathname !== '/callback') { res.writeHead(404).end(); return; }
          if (url.searchParams.get('state') !== stateValue) { res.writeHead(400).end('Solicitud inválida.'); return; }
          const returned = url.searchParams.get('code');
          if (!returned) {
            res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' }).end('La autorización no se completó. Puedes volver a Vitrio.');
            reject(Error('No se completó la autorización de MyAnimeList.'));
            return;
          }
          res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Vitrio recibió la autorización. Puedes cerrar esta pestaña.');
          resolve(returned);
        });
        server.once('error', () => reject(Error('No se pudo abrir el puerto local 34191.')));
        timer = setTimeout(() => reject(Error('Venció el plazo para autorizar MyAnimeList. Verifica la URL de retorno registrada y vuelve a pulsar Conectar.')), 180000);
        server.listen(34191, '127.0.0.1', () => {
          const url = 'https://myanimelist.net/v1/oauth2/authorize?' + query({
            response_type:'code', client_id: client, code_challenge: verifier, code_challenge_method:'plain',
            state: stateValue, redirect_uri: MAL_REDIRECT,
          });
          Promise.resolve(openLink(url)).catch(reject);
        });
      });
      const tokens = tokenData(await tokenRequest({ client_id: client, code, code_verifier: verifier, grant_type: 'authorization_code', redirect_uri: MAL_REDIRECT }, clientSecret));
      const user = await request('mal', 'https://api.myanimelist.net/v2/users/@me', { headers: { Authorization: 'Bearer ' + tokens.access } });
      if (!user.id || !user.name) throw Error('No se pudo identificar la cuenta de MyAnimeList.');
      if (client !== secrets.get('malClient') || clientSecret !== secrets.get('malSecret')) throw Error('Las credenciales cambiaron. Vuelve a conectar MyAnimeList.');
      secrets.set('malToken', { ...tokens, account: String(user.id), name: user.name });
      if (store.get('config', 'malSync')?.account !== String(user.id)) {
        store.remove('config', 'malSync');
      }
      if (store.get('config', 'malSync:manga')?.account !== String(user.id)) store.remove('config', 'malSync:manga');
      return account();
    } finally {
      clearTimeout(timer);
      server?.close();
      authRunning = false;
    }
  }
  async function access(force = false) {
    const token = requireSecret('malToken', 'Conecta tu cuenta de MyAnimeList en Configuración.');
    if (!force && token.expiry > Date.now() + 30000) return token.access;
    if (!token.refresh) throw Error('Autoriza nuevamente MyAnimeList.');
    if (!refreshRunning) {
      refreshRunning = tokenRequest({ client_id: requireSecret('malClient','Falta el cliente de MyAnimeList.'), refresh_token: token.refresh, grant_type: 'refresh_token' }, secrets.get('malSecret'))
        .then((result) => {
          if (secrets.get('malToken')?.account !== token.account) throw Error('Cambió la cuenta activa.');
          const refreshed = tokenData(result, token);
          secrets.set('malToken', refreshed);
          return refreshed.access;
        }).finally(() => { refreshRunning = null; });
    }
    return refreshRunning;
  }
  async function malAuthorized(path, options = {}) {
    async function run(force) {
      return request('mal', 'https://api.myanimelist.net/v2/' + path, {
        ...options, headers: { Authorization: 'Bearer ' + await access(force) },
      });
    }
    try { return await run(false); }
    catch (error) { if (error.status === 401) return run(true); throw error; }
  }
  const commonStatus = { completed:'finished', on_hold:'on_hold', dropped:'dropped' };
  function remoteFields(data, kind) {
    return { status:data.status === kind.active ? 'watching' : commonStatus[data.status] || 'pending', score:data.score || 0,
      ...Object.fromEntries(Object.entries(kind.fields).map(([key, field]) => [key,data[field] || 0])) };
  }
  const progressFields = (kind) => ['status','score',...Object.keys(kind.fields)];
  function saveProgress(item, previous) {
    const current = account();
    const kind = malKinds[item.type];
    if (!current || item.provider !== 'mal' || !kind) return;
    const fields = progressFields(kind);
    if (!fields.some((field) => item[field] !== previous?.[field])) return;
    const pending = store.get('pending', item.id);
    const baseline = store.get('config', 'malItem:' + current.id + ':' + item.id);
    if (pending && pending.account !== current.id) return;
    const base = pending?.base ?? baseline ?? Object.fromEntries(fields.flatMap((field) => previous ? [[field,previous[field]]] : []));
    store.put('pending', item.id, { id:item.id, account:current.id, base });
  }
  function reconcile(item, remote, queued, fields) {
    return fields.filter((field) => item[field] !== queued.base[field] && remote[field] !== queued.base[field] &&
      item[field] !== remote[field] && (queued.base[field] !== undefined || field === 'status' || remote[field] !== 0));
  }
  async function doSync(force, type, review=false, repair=false) {
    const current = account();
    if (!current) throw Error('Conecta una cuenta de MyAnimeList antes de sincronizar.');
    const kind = malKinds[type];
    const fields = progressFields(kind);
    const pendingHere = (entry) => entry.account === current.id && entry.id.startsWith(type + ':mal:');
    const last = store.get('config', syncKey(type));
    const hasPending = store.all('pending').some((entry) => pendingHere(entry) && !entry.conflict);
    if (!review && !repair && !hasPending && last?.account === current.id && Date.now() - last.at < (force ? 60000 : 6 * hour)) return { unchanged: true };
    const remote = new Map();
    let offset = 0;
    for (let pageIndex = 0; pageIndex < 250; pageIndex += 1) {
      const result = await malAuthorized('users/@me/' + type + 'list?' + query({ limit:200, offset, nsfw:String(!!store.settings().includeAdult), fields:malFields(type) + ',list_status' }));
      for (const { node, list_status } of collection(result.data)) {
        if (node?.id && node.title && list_status) remote.set(type + ':mal:' + node.id, { item:malItem(node,type), fields:remoteFields(list_status,kind) });
      }
      if (!result.paging?.next) break;
      const next = Number(new URL(result.paging.next).searchParams.get('offset'));
      if (next <= offset || pageIndex === 249) throw Error('La lista de MyAnimeList supera el límite de sincronización.');
      offset = next;
    }
    if (review) {
      if (account()?.id!==current.id) throw Error('Cambió la cuenta activa.');
      const local = store.all('library').filter(item=>item.type===type && item.provider==='mal');
      const ids = new Set(local.map(item=>item.id));
      return {count:remote.size, local:local.length,
        missing:[...remote].filter(([id])=>!ids.has(id)).map(([,row])=>row.item.title),
        extra:local.filter(item=>!remote.has(item.id)).map(item=>item.title)};
    }
    const assertAccount = () => { if (account()?.id !== current.id) throw Error('Cambió la cuenta activa.'); };
    assertAccount();
    store.transaction(() => {
      for (const [id, value] of remote) {
        if(store.get('config','trash:'+id))continue;
        const queued = store.get('pending', id);
        if(queued && queued.account!==current.id)continue;
        const local = store.get('library', id);
        const changedHere = queued?.account === current.id && local;
        store.saveItem({ ...value.item,
          aliases:[...new Set([...value.item.aliases,...(local?.aliases||[])])],
          releaseDate:local?.releaseDate||value.item.releaseDate,
          ...(local?.poster?.startsWith('data:') ? {poster:local.poster} : {}),
          ...(changedHere ? Object.fromEntries(fields.map((field) => [field, local[field]])) : value.fields) });
        store.put('config', 'malItem:' + current.id + ':' + id, value.fields);
      }
    });
    let pushed = 0;
    let conflicts = 0;
    for (const queued of store.all('pending').filter(pendingHere)) {
      assertAccount();
      const item = store.get('library', queued.id);
      if (!item) continue;
      const value = remote.get(item.id)?.fields;
      const conflict = value ? reconcile(item, value, queued, fields) : [];
      if (conflict.length) {
        store.put('pending', item.id, { ...queued, conflict, remote: value });
        conflicts += 1;
        continue;
      }
      const effective = Object.fromEntries(fields.map((field) => [field, !value || item[field] !== queued.base[field] ? item[field] : value[field]]));
      if (!value || fields.some((field) => effective[field] !== value[field])) {
        const writes = fieldValues(effective, value, kind);
        const result = await malAuthorized(type + '/' + item.externalId + '/my_list_status', { method:'PATCH', body:query(writes) });
        Object.assign(effective, remoteFields(result,kind));
        pushed += 1;
      }
      assertAccount();
      const latest = store.get('library', item.id);
      if(!latest || store.get('pending',item.id)?.account!==current.id)continue;
      const changedDuringSend = fields.some((field) => latest?.[field] !== item[field]);
      if (changedDuringSend) {
        store.put('pending', item.id, { id: item.id, account: current.id, base: effective });
      } else {
        store.saveItem({ ...latest, ...effective });
        store.remove('pending', item.id);
      }
      store.put('config', 'malItem:' + current.id + ':' + item.id, effective);
    }
    store.put('config', syncKey(type), { account:current.id, at:Date.now(), count:remote.size });
    return { count: remote.size, pushed, conflicts };
  }
  function fieldValues(value, before, kind) {
    const statuses = { watching:kind.active, pending:kind.pending, finished:'completed', on_hold:'on_hold', dropped:'dropped' };
    const names = { status:'status', score:'score', ...kind.write };
    return Object.fromEntries(Object.entries(names).filter(([field]) => !before || value[field] !== before[field])
      .map(([field, name]) => [name,field === 'status' ? statuses[value.status] : value[field]]));
  }
  function sync(force = false, type = 'anime', repair=false) {
    if (!Object.hasOwn(malKinds,type)) throw Error('Lista de MyAnimeList inválida.');
    if (!syncRunning.has(type)) syncRunning.set(type,doSync(force,type,false,repair).finally(() => syncRunning.delete(type)));
    return syncRunning.get(type);
  }
  function resolveConflict(id, choice, field) {
    const current = account();
    const queued = store.get('pending', id);
    const item = store.get('library', id);
    if (!queued?.remote || !item || queued.account !== current?.id) throw Error('Conflicto no disponible.');
    if (!['local','remote'].includes(choice)) throw Error('Selección inválida.');
    const selected=queued.conflict.filter(name=>!field||field===name);
    if(!selected.length)throw Error('Campo no disponible.');
    const remaining=queued.conflict.filter(name=>!selected.includes(name));
    const values=Object.fromEntries(selected.map(name=>[name,queued.remote[name]]));
    if(choice==='remote')store.saveItem({...item,...values});
    store.put('pending',id,{id,account:queued.account,base:{...queued.base,...values},
      ...(remaining.length?{remote:queued.remote,conflict:remaining}:{})});
    store.remove('config', syncKey(item.type));
  }
  return { review:(type)=> {
    if (!Object.hasOwn(malKinds,type)) throw Error('Categoría inválida.');
    return doSync(true,type,true);
  }, credentials, account, authorization, search, seasons, episodes, animeAired, prices, exchangeRates, sync, isSyncing:(type) => syncRunning.has(type), saveProgress, resolveConflict,
    bookEditions:extra.bookEditions, gameDetails:extra.gameDetails,
    gameSearch:createGameSearch({request,cached}),
    disconnect: () => { secrets.set('malToken', null); store.remove('config','malSync'); store.remove('config','malSync:manga'); },
    status: () => Object.fromEntries(Object.keys(policy).map((name) => [name, store.get('config','api:' + name) || {}])) };
}

module.exports = { createApi, MAL_REDIRECT };
