const { version, homepage } = require('../package.json');

const client = { 'User-Agent': 'Vitrio/' + version + ' (' + homepage + ')' };
const cheapShark = 'https://www.cheapshark.com';
const roman = ['i','ii','iii','iv','v','vi','vii','viii','ix','x'];

function titleKey(title) {
  return String(title).normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase()
    .replace(/\b(?:ii|iii|iv|vi|vii|viii|ix|i|v|x)\b/g, (value) => String(roman.indexOf(value)+1))
    .replace(/[^a-z0-9]+/g,' ').trim();
}

function titleScore(candidate, requested) {
  const a = titleKey(candidate);
  const b = titleKey(requested);
  if (!a || !b) return 0;
  if (a === b) return 3;
  if (a.replace(/ hd$/,'') === b && a !== b) return 2;
  if (a.startsWith(b + ' ')) return 1;
  return 0;
}

function romanQuery(name) {
  return name.replace(/\b(10|[2-9])(?=\s+(?:HD|Remaster(?:ed)?)$|$)/gi, (_, n) => roman[Number(n)-1].toUpperCase());
}

function dealUrl(id) {
  try {
    const tag = decodeURIComponent(id);
    return typeof id === 'string' && /^[A-Za-z0-9+/=]{8,300}$/.test(tag)
      ? cheapShark + '/redirect?' + new URLSearchParams({dealID:tag}) : '';
  } catch { return ''; }
}

function createGameSearch({ request, cached }) {
  function get(route, args) {
    return request('cheapshark',cheapShark + '/api/1.0/' + route + '?' + new URLSearchParams(args),{headers:client});
  }
  function gameList(title, steamId) {
    const args = steamId ? {steamAppID:steamId} : {title:romanQuery(title),limit:'10'};
    return cached('cheapshark','games:' + JSON.stringify(args),24*3600000,async () => {
      const response = await get('games',args);
      if (!Array.isArray(response)) throw Error('CheapShark devolvió un catálogo inválido.');
      return response.filter((game) => /^\d+$/.test(game.gameID) && game.external).map((game) => ({
        id:String(game.gameID), name:game.external, steamId:/^\d+$/.test(game.steamAppID) ? String(game.steamAppID) : '',
      }));
    }, {emptyTtl:24*3600000});
  }
  async function offers(id) {
    if (!/^\d{1,12}$/.test(id)) throw Error('Identificador de CheapShark inválido.');
    const [game, stores] = await Promise.all([
      cached('cheapshark','offers:' + id,30*60000,() => get('games',{id})),
      cached('cheapshark','stores',7*24*3600000,async () => {
        const records = await get('stores',{});
        return Object.fromEntries((Array.isArray(records)?records:[]).map((record) => [record.storeID,record.storeName]));
      }).catch(() => ({data:{}})),
    ]);
    const deals = Array.isArray(game.data.deals) ? game.data.deals : [];
    return { stale:game.stale, saved:game.saved, offers:deals.map((offer) => ({
      store_name:stores.data[offer.storeID] || 'Tienda ' + offer.storeID,
      price:offer.price, currency:'USD', region:'Precio de referencia de EE. UU.',
      drm:offer.storeID === '1' ? 'Steam' : '', url:dealUrl(offer.dealID),
    })).filter((offer) => offer.url && /^\d+(?:\.\d+)?$/.test(String(offer.price))) };
  }
  async function alternatives(title, steamId) {
    const matched = await gameList(title,steamId);
    let games = matched.data;
    if (!steamId) {
      if (!games.length && romanQuery(title) !== title) {
        games = (await gameList(title.replace(/\s+\d+(?:\s+HD)?$/i,''),'')).data;
      }
      games = games.map((game) => ({...game, score:titleScore(game.name,title)}))
        .filter((game) => game.score > 0).sort((a,b) => b.score-a.score).slice(0,6);
    }
    return {data:games, stale:matched.stale, saved:matched.saved};
  }
  async function coverSteamId(title) {
    const games = (await gameList(title,'')).data.filter((game) => game.steamId && titleScore(game.name,title) === 3);
    return new Set(games.map((game) => game.steamId)).size === 1 ? games[0].steamId : '';
  }
  return { alternatives, offers, coverSteamId };
}

module.exports = { client, createGameSearch, titleScore, romanQuery };
