const test = require('node:test');
const assert = require('node:assert/strict');
const { openStore } = require('../backend/store.cjs');
const { catalog, fromMalXml } = require('../backend/export.cjs');
const { createApi } = require('../backend/api.cjs');
const { gzipSync } = require('node:zlib');

test('Playnite reimporta sin duplicar y conserva copias, notas y favoritos', () => {
  const db = openStore(':memory:');
  const games = [
    { id:'a', title:'Jardín', source:'Steam', steamId:'42', platforms:['PC'], year:2022 },
    { id:'b', title:'Jardín', source:'GOG', steamId:'42' },
  ];
  const original = { schema:1, libraryId:'fixture', complete:true, games, generatedAt:'2026-12-01T10:00:00Z' };
  assert.equal(db.playniteImport(original,JSON.stringify(original)).count,2);
  assert.equal(db.playniteImport(original,JSON.stringify(original)).unchanged,true);
  const [item] = db.all('library');
  assert.equal(db.all('library').length,1);
  assert.equal(item.copies.length,2);
  assert.equal(item.year,2022);
  db.saveItem({ ...item, favorite:true, notes:'Mi copia.' });
  const second = { ...original, generatedAt:'2026-12-02T10:00:00Z', games:games.slice(0,1) };
  db.playniteImport(second,JSON.stringify(second));
  assert.equal(db.all('library')[0].notes,'Mi copia.');
  assert.equal(db.all('library')[0].favorite,true);
  assert.deepEqual(db.all('library')[0].copies.map(x=>x.missing),[false,true]);
  assert.throws(()=>db.playniteImport({...second,complete:false},'bad'),/incompleta/);
  assert.throws(()=>db.playniteImport(original,JSON.stringify(original)),/más reciente/);
  db.db.close();
});

test('El respaldo restaura listas y progreso. El catálogo escapa texto y omite notas', () => {
  const db = openStore(':memory:');
  const item = db.saveItem({type:'series',title:'<script>alert(1)</script>',score:8,notes:'privado',episodes:['1.3'],episodeCounts:{1:3},poster:'data:image/png;base64,AA=='});
  db.saveList({name:'Pendientes',items:[item.id]});
  db.saveSettings({accent:'orchid'});
  const second = openStore(':memory:');
  assert.equal(second.restore(db.backup()).items,1);
  assert.equal(second.all('library')[0].episodeCounts[1],3);
  assert.equal(second.settings().accent,'orchid');
  const html = catalog(second.backup(),{posters:new Map([[item.id,item.poster]])});
  assert.match(html,/&lt;script&gt;/);
  assert.match(html,/data:image\/png;base64,AA==/);
  assert.doesNotMatch(html,/privado/);
  assert.equal(second.all('lists').length,1);
  db.db.close(); second.db.close();
});
test('Importa una exportación XML de MAL comprimida', () => {
  const xml = '<myanimelist><anime><series_animedb_id>42</series_animedb_id><series_title><![CDATA[Título & ejemplo]]></series_title><my_watched_episodes>4</my_watched_episodes><my_score>8</my_score><my_status>On-Hold</my_status></anime></myanimelist>';
  const [item] = fromMalXml(gzipSync(xml));
  assert.equal(item.title,'Título & ejemplo');
  assert.equal(item.status,'on_hold');
  assert.equal(item.watched,4);
});
test('Comparación coalesce peticiones iguales y usa la caché', async () => {
  const db = openStore(':memory:');
  let hits = 0;
  const mock = async () => {
    hits++;
    return Response.json({results:[{name:'Juego',currency:'USD',offers:[{store:'eneba',price:2}]}]});
  };
  const api = createApi(db,{get:()=>null},()=>{},mock);
  const results = await Promise.all([api.prices('Juego'),api.prices('Juego')]);
  assert.equal(results[0].data[0].offers[0].price,2);
  assert.equal(results[1].data[0].name,'Juego');
  db.saveSettings({offline:true});
  assert.equal((await api.prices('Juego')).data[0].name,'Juego');
  assert.equal(hits,1);
  db.db.close();
});
test('HTTP 429 activa una pausa y evita otra solicitud al proveedor', async () => {
  const db = openStore(':memory:');
  let hits = 0;
  const mock = async () => {
    hits++;
    return new Response('{}',{status:429,headers:{'retry-after':'120'}});
  };
  const api = createApi(db,{get:()=>null},()=>{},mock);
  await assert.rejects(api.prices('Juego A'),/limitó/);
  await assert.rejects(api.prices('Juego B'),/en pausa/i);
  assert.equal(hits,1);
  assert.equal(api.status().prices.reason,'HTTP 429');
  db.db.close();
});
