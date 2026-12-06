const { test } = require('node:test');
const assert = require('node:assert/strict');
const { searchComparison } = require('../backend/price-comparison.cjs');

const catalogue = {
  prices:async () => ({data:[
    {name:'Etrian Odyssey HD',steamId:1868180,url:'https://superduperbundle.com/game/one/',offers:[{store_name:'Eneba',price:4}]},
    {name:'Etrian Odyssey II HD',steamId:1868170,url:'https://superduperbundle.com/game/two/',offers:[{store_name:'Kinguin',price:8}]},
  ]}),
  gameSearch:{alternatives:async () => ({data:[
    {name:'Etrian Odyssey II HD',steamId:'1868170',id:'7'},
    {name:'Etrian Odyssey III HD',steamId:'1810820',id:'8'},
  ]})},
};

test('Relaciona ambos proveedores por App ID sin perder ofertas de mercados de claves', async () => {
  const result = await searchComparison(catalogue,{query:'Etrian Odyssey 2'});
  assert.equal(result.data.length,3);
  const [game] = result.data;
  assert.equal(game.steamId,'1868170');
  assert.equal(game.cheapSharkId,'7');
  assert.equal(game.offers[0].store_name,'Kinguin');
  assert.equal(game.offers[0].provider,'SuperDuperBundle');
  assert.equal(game.offers[0].url,'https://superduperbundle.com/game/two/');
  assert.equal(result.data.find((record) => record.steamId === '1810820').offers.length,0);
});

test('Conserva ofertas si falla CheapShark y permite consultar solo CheapShark si falta la otra fuente', async () => {
  const unavailable = async () => { throw Error('429'); };
  const primary = await searchComparison({...catalogue,gameSearch:{alternatives:unavailable}},{query:'Etrian Odyssey'});
  assert.equal(primary.data[0].offers[0].store_name,'Eneba');
  assert.equal(primary.sources[1].status,'unavailable');
  const secondary = await searchComparison({...catalogue,prices:unavailable},{query:'Etrian Odyssey 2'});
  assert.equal(secondary.data[0].cheapSharkId,'7');
  assert.equal(secondary.sources[0].status,'unavailable');
});
