const { stripText } = require('./store.cjs');
const { client } = require('./game-search.cjs');

const day = 86400000;
const array = (value) => Array.isArray(value) ? value : [];
const olId = (value, type) => new RegExp('^OL[0-9]+' + type + '$').test(value) ? value : '';
const olCover = (id) => Number.isSafeInteger(id) && id > 0 ? 'https://covers.openlibrary.org/b/id/' + id + '-M.jpg?default=false' : '';
const year = (value) => Number(String(value || '').match(/\b\d{4}\b/)?.[0]) || 0;
const names = (entries) => array(entries).map((entry) => entry?.name).filter(Boolean);

function createExtraCatalogs({ request, cached, secrets }) {
  const ol = (path, params = {}) => request('openlibrary', 'https://openlibrary.org/' + path + '?' + new URLSearchParams(params), { headers:client });

  function books(term) {
    const isbn = term.replace(/[-\s]/g, '').toUpperCase();
    return cached('openlibrary', 'search:' + term.toLowerCase(), day, async () => {
      if (/^(?:\d{9}[\dX]|\d{13})$/.test(isbn)) {
        const result = await ol('search.json', { q:'isbn:' + isbn, limit:2,
          fields:'key,title,author_name,first_publish_year,cover_i,editions,editions.key,editions.title,editions.publisher,editions.language,editions.cover_i' });
        const match = array(result.docs).find((work) => olId(work.editions?.docs?.[0]?.key?.split('/').pop(),'M'));
        if (!match) return [];
        const edition = match.editions.docs[0];
        const id = edition.key.split('/').pop();
        const details = await cached('openlibrary','edition:' + id,day,() => ol('books/' + id + '.json')).catch(() => null);
        return [{ type:'book', provider:'openlibrary', externalId:id, title:edition.title || match.title,
          authors:match.author_name, year:year(details?.data.publish_date) || match.first_publish_year, isbn,
          totalPages:details?.data.number_of_pages, publisher:edition.publisher?.[0], language:edition.language?.[0],
          poster:olCover(edition.cover_i || match.cover_i) }];
      }
      const result = await ol('search.json', { q:term, limit:20, fields:'key,title,author_name,first_publish_year,cover_i' });
      return array(result.docs).flatMap((record) => {
        const id = olId(record.key?.split('/').pop(),'W');
        return id && record.title ? [{ type:'book', provider:'openlibrary', externalId:id, workId:id,
          title:record.title, year:record.first_publish_year, authors:record.author_name, poster:olCover(record.cover_i) }] : [];
      });
    });
  }

  function bookEditions(workId) {
    if (!olId(workId,'W')) throw Error('Obra de Open Library inválida.');
    return cached('openlibrary', 'editions:' + workId, day, async () => {
      const result = await ol('works/' + workId + '/editions.json', { limit:30 });
      return array(result.entries).flatMap((edition) => {
        const id = olId(edition.key?.split('/').pop(),'M');
        return id && edition.title ? [{ externalId:id, title:edition.title, year:year(edition.publish_date),
          poster:olCover(edition.covers?.find((cover) => cover > 0)), publisher:edition.publishers?.[0],
          isbn:edition.isbn_13?.[0] || edition.isbn_10?.[0], totalPages:edition.number_of_pages,
          language:edition.languages?.[0]?.key?.split('/').pop() }] : [];
      });
    });
  }

  let igdbToken;
  function igdbAuth(id, secret) {
    if (igdbToken?.id === id && igdbToken.secret === secret && igdbToken.expiry > Date.now() + 60000) return Promise.resolve(igdbToken);
    const body = new URLSearchParams({ client_id:id, client_secret:secret, grant_type:'client_credentials' });
    return request('igdb', 'https://id.twitch.tv/oauth2/token', { method:'POST', body }).then((result) => {
      if (!result.access_token) throw Error('Twitch no devolvió una autorización para IGDB.');
      igdbToken = { id, secret, access:result.access_token, expiry:Date.now() + (Number(result.expires_in) || 0)*1000 };
      return igdbToken;
    });
  }

  function gameDetails(name) {
    const id = secrets.get('igdbClient');
    const secret = secrets.get('igdbSecret');
    if (!id || !secret) throw Error('Guarda el Client ID y el Client Secret de IGDB en Configuración.');
    const term = stripText(name,150).replace(/[\x00-\x1f";\\]/g,' ').trim();
    if (term.length < 2) throw Error('Introduce el nombre del juego.');
    return cached('igdb','games:' + term.toLowerCase(),7*day,async () => {
      const token = await igdbAuth(id,secret);
      const fields = 'name,version_title,summary,first_release_date,cover.image_id,genres.name,platforms.name,involved_companies.developer,involved_companies.publisher,involved_companies.company.name';
      const body = 'search "' + term + '"; fields ' + fields + '; limit 8;';
      let result;
      try {
        result = await request('igdb','https://api.igdb.com/v4/games',{ method:'POST', body, headers:{
          'Client-ID':id, Authorization:'Bearer ' + token.access, 'Content-Type':'text/plain', Accept:'application/json',
        } });
      } catch (error) {
        if (error.status === 401 && igdbToken === token) igdbToken = null;
        throw error;
      }
      return array(result).filter((game) => Number.isSafeInteger(game?.id) && game.name).map((game) => {
        const companies = array(game.involved_companies);
        return { id:String(game.id), name:game.name, edition:game.version_title, summary:game.summary,
          date:Number.isFinite(game.first_release_date) && Math.abs(game.first_release_date)<8640000000000
            ? new Date(game.first_release_date*1000).toISOString().slice(0,10) : '',
          poster:/^[a-z0-9_]+$/i.test(game.cover?.image_id) ? 'https://images.igdb.com/igdb/image/upload/t_cover_big/' + game.cover.image_id + '.jpg' : '',
          genres:names(game.genres), platforms:names(game.platforms),
          developers:names(companies.filter((row) => row.developer).map((row) => row.company)),
          publishers:names(companies.filter((row) => row.publisher).map((row) => row.company)) };
      });
    });
  }

  return { books, bookEditions, gameDetails };
}

module.exports = { createExtraCatalogs };
