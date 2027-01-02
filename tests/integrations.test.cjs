const {test}=require('node:test');
const assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const {DatabaseSync}=require('node:sqlite');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {openStore}=require('../backend/store.cjs');
const {createApi}=require('../backend/api.cjs');
const {frame,presence}=require('../backend/presence.cjs');
const {localItems,lutris,onlineItems,importPlan,importHandlers}=require('../backend/imports.cjs');

function memory(t){
 const store=openStore(':memory:');
 t.after(()=>store.db.close());
 return store;
}

test('Vista previa de CSV, confirmación única y copia previa',async t=>{
 const store=memory(t);
 let copies=0;
 const handlers=importHandlers({store,chooseFile:async()=>'/demo',readFile:async()=>Buffer.from('Title,Author,ISBN,Rating,Status\r\n"El libro, tomo 2",Ana,123,4.5,Read\r\n'),checkpoint:async()=>copies++});
 const preview=await handlers['import-preview']({source:'hardcover'});
 assert.equal(store.catalog.cards().length,0);
 assert.deepEqual(preview.sample,['El libro, tomo 2']);
 assert.equal(await handlers['import-apply']({id:preview.id}),1);
 assert.equal(copies,1);
 await assert.rejects(handlers['import-apply']({id:preview.id}),/vista previa/);
 assert.equal((await handlers['import-preview']({source:'hardcover'})).count,0);
 const book=store.all('library')[0];
 assert.equal(book.score,9);assert.equal(book.status,'finished');
 assert.equal(book.provider,'hardcover');
 assert.equal(localItems('hltb','name;main_story\nJuego;2,5')[0].duration,150);
});
test('Lutris y Heroic importan identificadores, sin copiar ejecutables',t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'vitrio-lutris-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const file=path.join(dir,'pga.db'),db=new DatabaseSync(file);
 db.exec("CREATE TABLE games(id,name,installed); INSERT INTO games VALUES (4,'Uno',1),(5,'Dos',0);");
 db.close();
 const rows=lutris(file);
 assert.equal(rows.length,1);
 assert.deepEqual(rows[0].launcher,{kind:'lutris',target:'4'});
 const hero=localItems('heroic',JSON.stringify({installed:[{app_name:'abc',title:'Prueba',runner:'gog',executable:'private.exe'}]}));
 const [plan]=importPlan(memory(t),hero);
 assert.equal(plan.launcher.target,'gog/abc');assert.doesNotMatch(JSON.stringify(plan),/private/);
});
test('Steam omite copias locales y separa el tiempo remoto de las sesiones',async t=>{
 const store=memory(t);
 store.saveItem({type:'game',steamId:'1',title:'Original',playMinutes:88});
 const rows=await onlineItems({source:'steam',user:'12345678901234567',token:'fixture'},async()=>Response.json({response:{games:[
  {appid:1,name:'Coincidencia',playtime_forever:20},{appid:2,name:'Nuevo',playtime_forever:40}
 ]}}));
 const plan=importPlan(store,rows);
 assert.equal(plan.length,1);
 assert.equal(plan[0].item.playMinutes,40);assert.equal(plan[0].item.sessions,0);
 assert.doesNotMatch(JSON.stringify(plan),/fixture/);
});
test('AniList respeta contenido adulto, listas repetidas e identificadores de MAL',async t=>{
 const store=memory(t);
 store.saveItem({type:'anime',title:'Original',provider:'mal',externalId:'32'});
 const rows=await onlineItems({source:'anilist',user:'fixture'},async(_,options)=>{
  const anime=JSON.parse(options.body).variables.kind==='ANIME';
  const entry={progress:12,media:{title:{romaji:'Nombre'},id:5,idMal:32}};
  return Response.json({data:{MediaListCollection:{lists:[{entries:[entry,entry,{media:{id:6,isAdult:true}}]}],hasNextChunk:false}}});
 });
 const plan=importPlan(store,rows);
 assert.equal(plan.length,1);assert.equal(plan[0].item.type,'manga');assert.equal(plan[0].item.chaptersRead,12);
});
test('Trakt y Jellyfin conservan episodios y evitan duplicar una obra vinculada a TMDB',async t=>{
 const store=memory(t);
 store.saveItem({type:'movie',provider:'tmdb',externalId:'99',title:'Conservar'});
 const rows=await onlineItems({source:'trakt',user:'fixture',token:'fixture'},async url=>Response.json(url.endsWith('movies')?
 [{movie:{title:'Coincide',ids:{tmdb:99,trakt:1}}}]:[{show:{title:'Serie',ids:{trakt:2}},seasons:[{number:2,episodes:[{number:4}]}]}]));
 assert.deepEqual(importPlan(store,rows)[0].item.episodes,['2.4']);
 const jelly=await onlineItems({source:'jellyfin',url:'https://demo.invalid/media',token:'fixture'},async(url,options)=>{
  assert.equal(new URL(url).pathname,'/media/Items');
  assert.ok(!url.includes('fixture'));assert.equal(options.redirect,'error');
  return Response.json({TotalRecordCount:1,Items:[{Name:'Cine',Id:'a',Type:'Movie',ProviderIds:{Tmdb:99}}]});
 });
 assert.equal(importPlan(store,jelly).length,0);
 await assert.rejects(onlineItems({source:'jellyfin',url:'http://demo.invalid',token:'fixture'}),/HTTPS/);
});
test('Google Books reutiliza caché, sin guardar la clave en la ficha',async t=>{
 const store=memory(t);
 const api=createApi(store,new Map([['googlebooks','fixture-secret']]),()=>{},async()=>Response.json({
  items:[{id:'A',volumeInfo:{title:'El libro',pageCount:92,authors:['Ana'],imageLinks:{thumbnail:'http://books.google.com/demo'}}}]
 }));
 const result=await api.search('book','El libro','googlebooks');
 assert.equal(result.data[0].totalPages,92);
 assert.equal(result.data[0].poster,'https://books.google.com/demo');
 store.saveItem(result.data[0]);store.saveSettings({offline:true});
 assert.deepEqual((await api.search('book','El libro','googlebooks')).data[0].title,'El libro');
 assert.doesNotMatch(JSON.stringify(store.backup()),/fixture-secret/);
 await assert.rejects(importHandlers({store})['import-preview']({source:'steam'}),/modo local/);
});
test('Discord requiere activación local, acepta marcos fragmentados y se desconecta al activar el modo local',t=>{
 const store=memory(t);
 const previous=process.env.XDG_RUNTIME_DIR;
 process.env.XDG_RUNTIME_DIR=os.tmpdir();
 t.after(()=>{if(previous===undefined)delete process.env.XDG_RUNTIME_DIR;else process.env.XDG_RUNTIME_DIR=previous;});
 const game=store.saveItem({title:'Título',type:'game',notes:'Privado'});
 const sessions=new Map([[game.id,1000]]);
 const payloads=[];
 const socket=Object.assign(new EventEmitter(),{setTimeout(){},destroy(){this.destroyed=true;},
  write(b){payloads.push(JSON.parse(b.subarray(8)));},end(b){this.write(b);}});
 const service=presence(store,()=>socket);
 service.refresh(sessions);assert.equal(service.status().enabled,false);
 store.put('config','discord','12345678912345678');
 service.refresh(sessions);socket.emit('connect');
 const bytes=frame(1,{evt:'READY'});
 socket.emit('data',bytes.subarray(0,5));socket.emit('data',bytes.subarray(5));
 assert.equal(payloads[1].args.activity.details,'Jugando a Título');
 assert.doesNotMatch(JSON.stringify(payloads),/Privado/);
 assert.doesNotMatch(JSON.stringify(store.backup()),/12345678912345678/);
 store.saveSettings({offline:true});service.refresh(sessions);
 assert.equal(payloads.at(-1).args.activity,null);
});
