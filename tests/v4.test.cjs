const {test}=require('node:test');
const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const fs=require('node:fs');
const path=require('node:path');
const {tmpdir}=require('node:os');
const {openStore}=require('../backend/store.cjs');
const {advance,record}=require('../backend/activity.cjs');
const {recycle,compress,decode,validateSize}=require('../backend/recovery.cjs');
const {desktopActions}=require('../backend/desktop.cjs');
const {maintenance}=require('../backend/maintenance.cjs');
const {compile}=require('../frontend/src/search.mjs');
function memory(t){
  const s=openStore(':memory:');t.after(()=>s.db.close());return s;
}
function temp(t){
  const dir=fs.mkdtempSync(path.join(tmpdir(),'vitrio-4-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));return dir;
}
test('Migración de una base 3.0 y segunda apertura sin duplicar eventos',t=>{
  const dir=temp(t),file=path.join(dir,'library.sqlite');
  const old=new DatabaseSync(file);
  old.exec('CREATE TABLE library(id TEXT PRIMARY KEY,data TEXT NOT NULL)');
  old.prepare('INSERT INTO library VALUES (?,?)').run('x',JSON.stringify({id:'x',type:'book',title:'Libro',history:[{at:55,units:3}]}));
  old.close();
  for(let i=0;i<2;i++){
    const s=openStore(file);
    assert.equal(s.catalog.cards('book').length,1);
    assert.equal(s.catalog.activity(0,56).length,1);
    assert.equal(s.catalog.activity(0,55).length,0);
    s.db.close();
  }
  assert.equal(fs.readdirSync(dir).filter(f=>f.includes('pre-4')).length,1);
});
test('Índice por categoría, páginas estables y detalles bajo demanda',t=>{
  const s=memory(t);
  const ids=Array.from({length:125},(_,i)=>s.saveItem({type:'movie',title:'Cine '+i,notes:'privadas',poster:'data:image/png;base64,AA=='}).id);
  assert.equal(s.catalog.cards('book').length,0);
  const card=s.catalog.cards('movie')[0];
  assert.equal(card.notes,undefined);
  assert.match(card.poster,/^vitrio:/);
  assert.deepEqual(s.catalog.page(ids,60).map(x=>x.id),ids.slice(60,120));
  assert.equal(s.catalog.page(ids,120).length,5);
  assert.throws(()=>s.transaction(()=>{s.remove('library',ids[0]);throw Error('cancelar');}));
  assert.equal(s.catalog.cards().length,125);
});
test('Papelera recupera listas ordenadas, cola y vínculos locales sin exportar rutas',t=>{
  const s=memory(t),bin=recycle(s);
  const {id}=s.saveItem({type:'anime',provider:'mal',externalId:'9',title:'Ejemplo'});
  const queue={id,account:'52',base:{watched:1},conflict:['watched'],remote:{watched:4}};
  s.put('pending',id,queue);
  s.put('config','launch:'+id,{file:'privado.mp4'});
  s.saveList({id:'l',name:'Orden',items:['a',id,'b']});
  s.transaction(()=>bin.discard(id));
  assert.equal(s.get('pending',id),undefined);
  s.transaction(()=>bin.recover('trash:'+id));
  assert.equal(s.get('config','launch:'+id).file,'privado.mp4');
  assert.deepEqual(s.get('lists','l').items,['a',id,'b']);
  assert.doesNotMatch(JSON.stringify(s.backup()),/privado/);
  const copy=memory(t);
  copy.restore(s.backup());
  assert.deepEqual(copy.get('pending',id),queue);
});
test('Respaldo comprimido, corrupción, modos de restauración y categoría aislada',async t=>{
  const s=memory(t);
  s.saveItem({type:'movie',id:'m',title:'Original'});
  const b=await compress(validateSize(s.backup('movie')));
  await assert.rejects(()=>decode(b.subarray(0,b.length-6)));
  const data=await decode(b);
  s.saveItem({type:'movie',id:'m',title:'Local'});
  s.saveItem({type:'movie',id:'n',title:'Extra'});
  s.saveItem({type:'game',id:'g',title:'Juego'});
  assert.equal(s.restore(data,'movie','missing').items,0);
  assert.equal(s.get('library','m').title,'Local');
  s.restore(data,'movie','replace');
  assert.equal(s.get('library','m').title,'Original');
  assert.equal(s.get('library','n'),undefined);
  assert.equal(s.catalog.cards().length,2);
});
test('Más de 5 000 cambios de MyAnimeList conservados',t=>{
  const s=memory(t);
  const library=Array.from({length:5001},(_,i)=>({type:'anime',title:'Prueba',provider:'mal',externalId:String(i+1)}));
  const pending=library.map(x=>({account:'1',id:'anime:mal:'+x.externalId,base:{watched:1}}));
  s.restore({schema:1,library,lists:[],pending});
  assert.equal(s.all('pending').length,5001);
});
test('Avances consecutivos, ciclos, películas y episodios sin truncar el historial',t=>{
  const s=memory(t);
  const {id}=s.saveItem({type:'book',title:'Libro',totalPages:3,history:Array.from({length:400},(_,i)=>({at:i+1,units:1}))});
  for(let i=0;i<4;i++)advance(s,{saveProgress(){}},id);
  assert.equal(s.get('library',id).pagesRead,3);
  assert.equal(s.catalog.activity(0,Date.now()+1).length,403);
  assert.equal(record({type:'movie',status:'finished'}).history[0].units,1);
  assert.equal(record({type:'series',episodeCounts:{1:4},episodeOmissions:['1.2']}).history[0].units,3);
});
test('Consultas con acentos, exclusiones, alternativas y progreso',()=>{
  const item={type:'book',title:'Último día',score:9,pagesRead:90,totalPages:100,tags:['Ficción']};
  assert.ok(compile('dia ultimo etiqueta:ficcion tipo:libro progreso:>=90% -calificacion:<8')(item));
  assert.ok(compile('tipo:juego | restan:<12')(item));
  assert.ok(!compile('tipo:anime | progreso:>90%')(item));
});
test('Sesión recuperada una sola vez tras reiniciar',t=>{
  const store=memory(t);
  const {id}=store.saveItem({title:'Juego',type:'game'});
  store.put('config','session:'+id,{id,start:Date.now()-360000});
  const app=desktopActions({store,notify(){}});
  for(let i=0;i<2;i++)app.handlers['session-recover']({id,minutes:6});
  assert.equal(store.get('library',id).playMinutes,6);
  assert.equal(store.get('library',id).sessions,1);
});
test('Limpieza respeta las portadas en papelera y archivos ajenos',async t=>{
  const root=temp(t),store=memory(t);
  const cover='a'.repeat(32)+'-1-1.jpg',unused='b'.repeat(32)+'-2-2.jpg';
  for(const file of [cover,unused,'otro.txt'])fs.writeFileSync(path.join(root,file),'test');
  const {id}=store.saveItem({type:'game',title:'Juego',copies:[{id:'1',cover}]});
  recycle(store).discard(id);
  const tools=maintenance({root,store});
  await tools['cache-clean']();
  assert.deepEqual(fs.readdirSync(root).sort(),[cover,'otro.txt']);
});
test('Copia fuera del proceso principal con datos en WAL y sin instalaciones locales',async t=>{
  const dir=temp(t),source=path.join(dir,'library.sqlite'),file=path.join(dir,'copia.vitrio');
  const s=openStore(source);
  s.saveItem({type:'game',title:'Ejemplo',copies:[{id:'g',installed:true}]});
  const {writeBackup}=require('../backend/backup-worker.cjs');
  assert.equal(await writeBackup({source,file,compressed:true}),1);
  const data=await decode(fs.readFileSync(file));
  assert.equal(data.library[0].copies[0].installed,undefined);
  assert.equal(memory(t).restore(data).items,1);
  s.db.close();
});
test('Historial diario por edición conserva el mínimo en cada moneda',t=>{
  const {prices}=require('../backend/prices.cjs');
  const s=memory(t);
  prices(s,{id:'steam:4',offers:[{currency:'USD',price:5},{currency:'USD',price:3},{currency:'MXN',price:8}]});
  assert.deepEqual(prices(s,{id:'steam:4'}).map(r=>r.price),[3,8]);
  assert.deepEqual(prices(s,{id:'steam:2'}),[]);
});
test('Paginación natural por título, actualización y filtro de archivo',t=>{
 const s=memory(t);
 for(let n=320;n>0;n--)s.saveItem({type:'game',title:'Juego '+n,id:'g'+n,copies:[{id:'k',source:'Steam'}]});
 const p=s.catalog.browse('game',1);
 assert.equal(p.total,320);assert.deepEqual(p.shops,['Steam']);assert.equal(p.items[0].title,'Juego 61');
 s.saveItem({...s.get('library','g61'),archived:true});
 assert.equal(s.catalog.browse('game',1).items[0].title,'Juego 62');
 s.remove('library','g62');
 assert.equal(s.catalog.browse('game',50).items.length,18);
});
test('Los vínculos por episodio sobreviven a la papelera y no viajan en el respaldo',async t=>{
 const store=memory(t);
 const id=store.saveItem({type:'series',title:'Serie'}).id;
 const file=path.join(temp(t),'capitulo.mp4');
 let opened;
 const {handlers}=desktopActions({store,window:()=>null,dialog:{showOpenDialog:async()=>({filePaths:[file]})},shell:{openPath:async f=>{opened=f;}}});
 await handlers['bind-file']({id,part:'1.2'});
 const bin=recycle(store);
 bin.discard(id);
 assert.deepEqual(handlers['media-parts'](id),{});
 bin.recover('trash:'+id);
 await handlers['open-part']({id,part:'1.2'});
 assert.equal(opened,file);
 assert.doesNotMatch(JSON.stringify(store.backup()),/capitulo.mp4/);
 store.clearCategory('series');
 assert.deepEqual(handlers['media-parts'](id),{});
});
test('Resolución campo por campo conserva la decisión anterior',t=>{
 const s=memory(t);
 const secrets=new Map([['malToken',{account:'5',name:'Demo'}]]);
 const api=require('../backend/api.cjs').createApi(s,secrets,()=>{});
 const {id}=s.saveItem({type:'anime',title:'Demo',provider:'mal',externalId:'18',watched:3,score:9});
 s.put('pending',id,{id,account:'5',base:{watched:1,score:4},conflict:['watched','score'],remote:{watched:2,score:6}});
 api.resolveConflict(id,'local','watched');
 assert.deepEqual(s.get('pending',id).conflict,['score']);
 api.resolveConflict(id,'remote','score');
 assert.equal(s.get('library',id).watched,3);
 assert.equal(s.get('library',id).score,6);
 assert.deepEqual(s.get('pending',id).base,{watched:2,score:6});
});
