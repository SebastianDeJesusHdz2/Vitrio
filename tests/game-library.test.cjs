const { test } = require('node:test');
const assert = require('node:assert/strict');
const { openStore } = require('../backend/store.cjs');
const { fromHeronite } = require('../backend/heronite.cjs');

const exported = (games, exportedAt = '2026-12-12T20:00:00.000Z') => ({
  format:'heronite-library', version:1, exportedAt, games,
});

test('Heronite importa juegos sin instalar y combina la edición de Steam sin descartar la ficha anterior', (t) => {
  const store = openStore(':memory:');
  t.after(() => store.db.close());
  const previous = { schema:1, libraryId:'original', complete:true, generatedAt:'2026-12-10T20:00:00Z',
    games:[{ id:'previous', title:'Juego original', steamId:'42', source:'Steam' }] };
  store.playniteImport(previous,JSON.stringify(previous));
  const original = store.all('library')[0];
  store.saveItem({ ...original, notes:'Mi nota', favorite:true });

  const input = exported([
    { key:'steam_42', title:'Juego de Steam', store:'Steam', installed:true, favourite:false },
    { key:'gog_41', title:'Juego de GOG', store:'GOG', installed:false, platforms:['PC'], favourite:true },
  ]);
  assert.equal(store.heroniteImport(fromHeronite(input),JSON.stringify(input)).count,2);
  assert.equal(store.heroniteImport(fromHeronite(input),JSON.stringify(input)).unchanged,true);
  assert.equal(store.all('library').length,2);
  assert.equal(store.get('library',original.id).copies.length,2);
  assert.equal(store.get('library',original.id).notes,'Mi nota');
  assert.equal(store.get('library',original.id).favorite,true);
  assert.equal(store.all('library').find((item) => item.provider === 'heronite').favorite,true);

  const backup = store.backup('game');
  assert.equal(backup.library.flatMap((item) => item.copies).some((copy) => 'installed' in copy),false);
  // Los respaldos de versiones anteriores podían contener el estado de otro equipo.
  backup.library[0].copies[0].installed = true;
  store.restore(backup);
  assert.equal(store.get('library',original.id).copies[0].installed,false);
});

test('Heronite rechaza archivos sin su formato y claves repetidas', () => {
  const game = { key:'steam_42', title:'Ejemplo', store:'Steam' };
  assert.throws(() => fromHeronite({games:[game]}),/Library Exporter/);
  assert.throws(() => fromHeronite(exported([game,game])),/duplicados/);
});

test('Eliminar videojuegos desvincula las fuentes y retira solo su contenido de las listas', (t) => {
  const store = openStore(':memory:');
  t.after(() => store.db.close());
  const input = exported([{ key:'legendary_test', title:'Epic', store:'Epic Games' }]);
  store.heroniteImport(fromHeronite(input),JSON.stringify(input));
  const game = store.all('library')[0];
  const book = store.saveItem({ type:'book', title:'Libro' });
  const mixed = store.saveList({ name:'Mixta', items:[book.id,game.id] });
  const games = store.saveList({ name:'Juegos', items:[game.id] });
  store.put('config','watch',{ file:'export.json', source:'heronite' });
  store.put('config','malSync',{ at:1 });

  assert.throws(() => store.clearCategory(''),/Elige/);
  assert.equal(store.clearCategory('game'),1);
  assert.deepEqual(store.all('library'),[book]);
  assert.deepEqual(store.get('lists',mixed.id).items,[book.id]);
  assert.equal(store.get('lists',games.id),undefined);
  assert.equal(store.get('config','watch'),undefined);
  assert.deepEqual(store.get('config','malSync'),{at:1});
  assert.equal(store.heroniteImport(fromHeronite(input),JSON.stringify(input)).count,1);
});
