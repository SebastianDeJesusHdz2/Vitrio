const assert = require('node:assert/strict');
const test = require('node:test');
const { openStore } = require('../backend/store.cjs');
const { catalog } = require('../backend/export.cjs');

test('Un respaldo de libros restaura progreso y combina listas sin tocar series ni preferencias', () => {
  const source = openStore(':memory:');
  const book = source.saveItem({type:'book',id:'book-1',title:'Obra ficticia',authors:['Autora ficticia'],pagesRead:41,totalPages:100});
  const series = source.saveItem({type:'series',id:'series-1',title:'Serie del respaldo',episodeCounts:{1:3}});
  source.saveSettings({theme:'light'});
  source.saveList({id:'shared',name:'Para después',items:[book.id,series.id]});
  source.put('config','watch',{file:'archivo ficticio'});
  const partial = source.backup('book');
  assert.equal(partial.schema,2);
  assert.equal(partial.category,'book');
  assert.equal(partial.settings,undefined);
  assert.deepEqual(partial.lists[0].items,[book.id]);
  assert.doesNotMatch(JSON.stringify(partial),/archivo ficticio|Serie del respaldo/);

  const target = openStore(':memory:');
  const existing = target.saveItem({...series,title:'Serie local',episodeCounts:{1:9}});
  target.saveList({id:'shared',name:'Mi lista local',items:[existing.id]});
  assert.deepEqual(target.restore(partial),{items:1,lists:1});
  assert.deepEqual(target.get('library',existing.id),existing);
  assert.equal(target.get('library',book.id).pagesRead,41);
  assert.equal(target.settings().theme,'dark');
  assert.deepEqual(target.get('lists','shared'),{id:'shared',name:'Mi lista local',items:[series.id,book.id]});
  assert.throws(()=>target.restore(partial,'series'),/otra categoría/);
  assert.throws(()=>target.restore({...partial,category:undefined}),/Falta la categoría/);
  assert.deepEqual(target.restore(source.backup(),'series'),{items:1,lists:1});
  assert.equal(target.get('library',series.id).episodeCounts[1],3);
  assert.deepEqual(target.get('lists','shared').items,[series.id,book.id]);
  source.db.close(); target.db.close();
});

test('El catálogo por categoría incluye solo fichas seleccionadas y controla las imágenes remotas', () => {
  const store = openStore(':memory:');
  const book = store.saveItem({type:'book',title:'<Obra ficticia>',poster:'https://covers.openlibrary.org/b/id/1.jpg',pagesRead:41,totalPages:100,notes:'Nota privada'});
  store.saveItem({type:'book',title:'Portada no permitida',poster:'https://otro.ejemplo/portada.jpg'});
  store.saveItem({type:'game',title:'Juego fuera del catálogo'});
  const scope = store.backup('book');
  const embedded = catalog(scope,{posters:new Map([[book.id,'data:image/jpeg;base64,AA==']])});
  assert.match(embedded,/<h1>Libros<\/h1>/);
  assert.match(embedded,/&lt;Obra ficticia&gt;/);
  assert.match(embedded,/41 \/ 100 páginas/);
  assert.match(embedded,/src="data:image\/jpeg;base64,AA=="/);
  assert.doesNotMatch(embedded,/Nota privada|Juego fuera|covers\.openlibrary\.org/);
  const online = catalog(scope,{remote:true});
  assert.match(online,/src="https:\/\/covers\.openlibrary\.org\/b\/id\/1\.jpg"/);
  assert.doesNotMatch(online,/otro\.ejemplo/);
  store.db.close();
});
