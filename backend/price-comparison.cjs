const { stripText } = require('./store.cjs');
const { titleScore } = require('./game-search.cjs');

const steamKey = (id) => /^\d{1,12}$/.test(String(id ?? '')) ? String(id) : '';
const primaryOffers = (game) => game.offers.map((offer) => ({
  ...offer, provider:'SuperDuperBundle', url:game.url,
}));

function compareGames(primary, alternate, title) {
  const games = new Map();
  for (const game of primary) {
    const steamId = steamKey(game.steamId);
    const id = steamId ? 'steam:' + steamId : 'sdb:' + (game.url || game.name);
    if (!games.has(id)) games.set(id,{
      id,name:game.name,year:game.year,steamId,cheapSharkId:'',offers:primaryOffers(game),
    });
  }
  for (const game of alternate) {
    const steamId = steamKey(game.steamId);
    const id = steamId ? 'steam:' + steamId : 'cheapshark:' + game.id;
    const match = games.get(id);
    if (match) {
      if (!match.cheapSharkId) match.cheapSharkId = game.id;
    } else {
      games.set(id,{id,name:game.name,steamId,cheapSharkId:game.id,offers:[]});
    }
  }
  return [...games.values()].sort((a,b) => titleScore(b.name,title)-titleScore(a.name,title));
}

async function searchComparison(api,{query,steamId} = {}) {
  const title = stripText(query,150);
  const id = steamKey(steamId);
  if (!id && title.length < 2) throw Error('Introduce el nombre del juego.');
  const [primary,alternate] = await Promise.allSettled([
    api.prices(title,id),api.gameSearch.alternatives(title,id),
  ]);
  if (primary.status === 'rejected' && alternate.status === 'rejected') {
    throw Error('Por ahora, los dos comparadores están fuera de servicio.');
  }
  const sources = [primary,alternate].map((result,index) => ({
    name:index ? 'CheapShark' : 'SuperDuperBundle',
    status:result.status === 'rejected' ? 'unavailable' : result.value.stale ? 'cached' : 'ready',
  }));
  return {data:compareGames(primary.value?.data || [],alternate.value?.data || [],title),sources};
}

module.exports = { searchComparison };
