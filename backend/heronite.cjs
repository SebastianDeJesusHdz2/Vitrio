const { createHash } = require('node:crypto');
const { stripText } = require('./store.cjs');

function fromHeronite(input) {
  if (input?.format !== 'heronite-library' || input.version !== 1 || !Array.isArray(input.games) ||
      input.games.length > 100000 || !Number.isFinite(Date.parse(input.exportedAt))) {
    throw Error('El archivo debe ser un JSON de Library Exporter de Heronite.');
  }
  const ids = new Set();
  const games = input.games.map((game) => {
    const title = stripText(game?.title,300);
    const source = stripText(game?.store,100);
    if (!title || !source || typeof game.key !== 'string' || !game.key.trim() || ids.has(game.key)) {
      throw Error('La exportación de Heronite contiene juegos inválidos o duplicados.');
    }
    ids.add(game.key);
    return {
      id:createHash('sha256').update(game.key).digest('hex'), title, source,
      steamId:source === 'Steam' ? /^(?:sideload_)?steam_([1-9]\d{0,9})$/.exec(game.key)?.[1] : undefined,
      platforms:game.platforms, favorite:game.favourite === true, installed:game.installed === true,
    };
  });
  return { schema:1, complete:true, libraryId:'collection', generatedAt:input.exportedAt, games };
}

module.exports = { fromHeronite };
