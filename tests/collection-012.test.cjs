const { test } = require('node:test');
const assert = require('node:assert/strict');
const { mkdtemp, rm, mkdir, writeFile } = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { openStore } = require('../backend/store.cjs');
const { createApi } = require('../backend/api.cjs');
const { copyCovers } = require('../backend/covers.cjs');
const { serveRenderer } = require('../backend/renderer.cjs');

test('Playnite guarda portadas, instalados y favoritos sin revertir una estrella local', () => {
  const db = openStore(':memory:');
  const cover = 'fedcba9876543210fedcba9876543210-10-200.jpg';
  try {
    const exportFor = (date, game) => ({ schema:1, complete:true, libraryId:'local', generatedAt:date, games:[game] });
    const game = { id:'copy', title:'Ejemplo', source:'Steam', favorite:true, installed:true, cover };
    const first = exportFor('2026-12-01T10:00:00Z',game);
    db.playniteImport(first,JSON.stringify(first));
    const [item] = db.all('library');
    assert.equal(item.favorite,true);
    assert.equal(item.copies[0].cover,cover);
    assert.equal(item.copies[0].installed,true);
    db.saveItem({...item,favorite:false,favoriteOverride:false});
    const second = exportFor('2026-12-02T10:00:00Z',{...game,installed:false});
    db.playniteImport(second,JSON.stringify(second));
    assert.equal(db.all('library')[0].favorite,false);
    assert.equal(db.all('library')[0].copies[0].installed,false);
  } finally {
    db.db.close();
  }
});

test('Las portadas copiadas se abren desde la caché aunque la exportación ya no esté', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(),'vitrio-cache-'));
  const covers = path.join(root,'covers');
  const cached = path.join(root,'cached');
  const cover = 'fedcba9876543210fedcba9876543210-10-200.jpg';
  try {
    await mkdir(covers);
    await writeFile(path.join(covers,cover),Buffer.from([0xff,0xd8,0xff,0xd9]));
    await copyCovers(path.join(root,'playnite-export.json'),cached,[{cover},{cover:'../credentials.bin'}],()=>true);
    await rm(path.join(covers,cover));
    const result = await serveRenderer(root,new Request('vitrio://app/covers/'+cover),cached);
    assert.equal(result.status,200);
    assert.equal(result.headers.get('content-type'),'image/jpeg');
    assert.equal((await serveRenderer(root,new Request('vitrio://app/covers/credentials.bin'),cached)).status,404);
  } finally {
    await rm(root,{recursive:true,force:true});
  }
});

test('La conversión en ambos sentidos usa un solo conjunto de tasas incluso sin conexión', async () => {
  const db = openStore(':memory:');
  const { convertOffer } = await import('../frontend/src/currency.mjs');
  let hits = 0;
  try {
    const api = createApi(db,{get:()=>null},()=>{},async () => {
      hits++;
      return Response.json([{base:'EUR',quote:'USD',rate:1.25,date:'2026-12-04'},
        {base:'EUR',quote:'MXN',rate:25,date:'2026-12-04'}]);
    });
    assert.equal(db.settings().currency,'MXN');
    const response = await api.exchangeRates();
    assert.equal(convertOffer(125,'USD','MXN',response.data.rates),2500);
    assert.equal(convertOffer(2500,'MXN','EUR',response.data.rates),100);
    assert.equal(convertOffer(100,'EUR','EUR',response.data.rates),null);
    assert.equal(convertOffer(100,'GBP','MXN',response.data.rates),null);
    db.saveSettings({offline:true});
    assert.equal((await api.exchangeRates()).data.date,'2026-12-04');
    assert.equal(hits,1);
  } finally {
    db.db.close();
  }
});
