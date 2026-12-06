const { test } = require('node:test');
const assert = require('node:assert/strict');
const { mkdtemp, rm } = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createGameSearch, titleScore } = require('../backend/game-search.cjs');
const { createCoverLookup } = require('../backend/online-covers.cjs');
const { openStore } = require('../backend/store.cjs');

test('Etrian Odyssey 2 selecciona la segunda edición y devuelve enlaces válidos de CheapShark', async () => {
  const calls = [];
  const api = createGameSearch({
    cached: async (provider,key,ttl,task) => ({data:await task(),stale:false}),
    request: async (provider,url,options) => {
      const endpoint = new URL(url);
      calls.push(endpoint);
      assert.match(options.headers['User-Agent'], /^Vitrio\//);
      if (endpoint.searchParams.has('title')) return [
        {gameID:'1',external:'Etrian Odyssey HD',steamAppID:'1868180'},
        {gameID:'2',external:'Etrian Odyssey II HD',steamAppID:'1868170'},
        {gameID:'3',external:'Etrian Odyssey III HD',steamAppID:'1810820'},
      ];
      if (endpoint.pathname.endsWith('/stores')) return [{storeID:'1',storeName:'Steam'}];
      return {deals:[{storeID:'1',price:'39.99',dealID:'ABCDEFGHIJ%2B%3D'}]};
    },
  });
  assert.equal(titleScore('Etrian Odyssey III HD','Etrian Odyssey 2'),0);
  assert.equal(titleScore('Etrian Odyssey II HD','Etrian Odyssey 2'),2);
  const found=await api.alternatives('Etrian Odyssey 2','');
  assert.deepEqual(found.data.map((game) => game.steamId),['1868170']);
  assert.equal(calls[0].searchParams.get('title'),'Etrian Odyssey II');
  const {offers}=await api.offers(found.data[0].id);
  assert.equal(offers[0].store_name,'Steam');
  assert.equal(offers[0].currency,'USD');
  assert.equal(new URL(offers[0].url).searchParams.get('dealID'),'ABCDEFGHIJ+=');
  assert.equal(await api.coverSteamId('Etrian Odyssey II HD'),'1868170');
  assert.equal(await api.coverSteamId('Etrian Odyssey II'),'');
});

test('La portada automática se baja una vez y sobrevive al modo sin conexión', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(),'vitrio-art-'));
  const store = openStore(':memory:');
  let hits = 0;
  let catalog = 0;
  try {
    const lookup = createCoverLookup({store,directory:root,
      findSteamId:async () => {catalog++;return '1868170';},
      toThumbnail:(image) => image,
      fetcher:async (url) => {
        hits++;
        assert.match(url,/\/1868170\/library_600x900\.jpg$/);
        return new Response(Buffer.from([0xff,0xd8,0xff,0xd9]),{headers:{'content-type':'image/jpeg'}});
      },
    });
    const item = {id:'test',type:'game',title:'Etrian Odyssey II HD'};
    const [first,second] = await Promise.all([lookup(item),lookup(item)]);
    assert.equal(first,second);
    assert.match(first,/\.jpg$/);
    store.saveSettings({offline:true});
    assert.equal(await lookup(item),first);
    assert.equal(await lookup({...item,id:'other'}),null);
    assert.equal(hits,1);
    assert.equal(catalog,1);
  } finally {
    store.db.close();
    await rm(root,{recursive:true,force:true});
  }
});
