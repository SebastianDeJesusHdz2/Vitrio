const assert = require('node:assert/strict');
const test = require('node:test');
const { createApi } = require('../backend/api.cjs');
const { openStore } = require('../backend/store.cjs');
const { catalog, fromMalXml } = require('../backend/export.cjs');

test('Open Library separates a work and edition and preserves reading progress in portable backups', async () => {
  const store = openStore(':memory:');
  const api = createApi(store,new Map(),null,async (url) => {
    const endpoint = new URL(url);
    switch (endpoint.pathname) {
      case '/search.json': {
        const record = { key:'/works/OL123W', title:'Obra de prueba', author_name:['Autor de prueba'], cover_i:8 };
        if (endpoint.searchParams.get('q') === 'isbn:9780140328721') {
          record.editions = { docs:[{ key:'/books/OL321M', title:'Edición de prueba' }] };
        }
        return Response.json({docs:[record]});
      }
      case '/works/OL123W/editions.json': return Response.json({ entries:[{ key:'/books/OL321M', title:'Edición de prueba', number_of_pages:246, covers:[-1,9], isbn_13:['9780140328721'] }] });
      case '/books/OL321M.json': return Response.json({ number_of_pages:246 });
      default: throw Error('Unexpected request');
    }
  });
  const { data:[work] } = await api.search('book','Obra de prueba');
  const { data:[edition] } = await api.bookEditions(work.workId);
  const [byIsbn] = (await api.search('book','978-0-14-032872-1')).data;
  assert.deepEqual([byIsbn.externalId,byIsbn.totalPages],[edition.externalId,246]);
  assert.match(edition.poster,/\/9-M\.jpg/);
  const saved = store.saveItem({ ...work,...edition,pagesRead:80,status:'watching' });
  const restored = openStore(':memory:');
  restored.restore(store.backup());
  assert.deepEqual(restored.get('library',saved.id),saved);
  assert.match(catalog(restored.backup()),/80 \/ 246 páginas/);
});

test('IGDB exchanges private credentials and returns selectable editions without modifying Playnite ownership', async () => {
  const store = openStore(':memory:');
  const secrets = new Map([['igdbClient','fixture-client'],['igdbSecret','fixture-secret']]);
  const api = createApi(store,secrets,null,async (url,options) => {
    if (url.startsWith('https://id.twitch.tv/')) {
      assert.equal(options.body.get('client_secret'),'fixture-secret');
      assert.equal(new URL(url).search,'');
      return Response.json({access_token:'fixture-access',expires_in:3600});
    }
    assert.equal(options.headers.Authorization,'Bearer fixture-access');
    assert.match(options.body,/search "Edición de prueba";/);
    assert.doesNotMatch(options.body,/fixture-secret/);
    return Response.json([{ id:999888, name:'Edición de prueba', version_title:'Deluxe',
      cover:{image_id:'test_cover'}, platforms:[{name:'PC'}], involved_companies:[{developer:true,company:{name:'Estudio de prueba'}}] }]);
  });
  const copy = { id:'fixture/game', source:'Steam' };
  const item = store.saveItem({ title:'Edición de prueba', type:'game', provider:'playnite', externalId:'steam/12', copies:[copy] });
  const { data:[choice] } = await api.gameDetails(item.title);
  assert.deepEqual(choice.developers,['Estudio de prueba']);
  const saved = store.saveItem({ ...item,gameInfo:choice });
  assert.equal(saved.gameInfo.id,'999888');
  assert.equal(saved.copies[0].id,copy.id);
  assert.doesNotMatch(JSON.stringify(store.backup()),/fixture-secret/);
});

test('Manga and anime with the same catalog ID sync independently and use different progress fields', async () => {
  const store = openStore(':memory:');
  const secrets = new Map([['malToken',{ account:'fixture', name:'Fixture', access:'fixture-access', expiry:Date.now()+3600000 }]]);
  const api = createApi(store,secrets,null,async (url,options) => {
    const path = new URL(url).pathname;
    if (path === '/v2/users/@me/mangalist') return Response.json({data:[]});
    if (path === '/v2/manga') return Response.json({ data:[{node:{id:7,title:'Manga de prueba',num_chapters:42,num_volumes:5}}] });
    assert.equal(path,'/v2/manga/7/my_list_status');
    assert.equal(options.body.get('status'),'reading');
    assert.equal(options.body.get('num_chapters_read'),'9');
    assert.equal(options.body.get('num_volumes_read'),'1');
    return Response.json({status:'reading',num_chapters_read:9,num_volumes_read:1,score:0});
  });
  const { data:[result] } = await api.search('manga','Manga de prueba');
  const manga = store.saveItem({...result,status:'watching',chaptersRead:9,volumesRead:1});
  const anime = store.saveItem({type:'anime',provider:'mal',externalId:'7',title:'Anime de prueba',watched:3});
  api.saveProgress(anime);
  api.saveProgress(manga);
  assert.equal((await api.sync(true,'manga')).pushed,1);
  assert.deepEqual(store.all('pending').map(item=>item.id),[anime.id]);
  assert.equal(store.get('library',manga.id).totalChapters,42);
  assert.match(catalog(store.backup()),/9 capítulos/);
  const [imported] = fromMalXml(Buffer.from('<myanimelist><manga><manga_mangadb_id>7</manga_mangadb_id><manga_title>Prueba</manga_title><my_read_chapters>8</my_read_chapters><my_read_volumes>2</my_read_volumes><my_status>Reading</my_status></manga></myanimelist>'));
  assert.deepEqual([imported.type,imported.chaptersRead,imported.volumesRead,imported.status],['manga',8,2,'watching']);
});
