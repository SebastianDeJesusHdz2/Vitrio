const {test}=require('node:test');
const assert=require('node:assert/strict');
const {openStore}=require('../backend/store.cjs');
const {createApi}=require('../backend/api.cjs');
const {record}=require('../backend/activity.cjs');
const {complete,seriesSnapshot,localSnapshot,hasNew,available,scheduleReleases}=require('../backend/releases.cjs');

test('Terminar conserva huecos sin fecha, ignora duplicados y excluye episodios futuros',()=>{
 const snapshot=seriesSnapshot([{number:1,episodes:[
  {number:1,airDate:'2000-01-01'},{number:1},{number:2,airDate:null},{number:3,airDate:'2000-02-01'},
  {number:4,airDate:'2100-02-01'},{number:5,airstamp:'2099-01-01T01:00:00Z'}
 ]},{number:2,episodes:[{number:1,airDate:'2001-01-01'}]}]);
 const item=complete({type:'series'},snapshot);
 assert.equal(snapshot.count,3);
 assert.deepEqual(item.episodeCounts,{1:1,2:1});
 assert.deepEqual(item.episodes,['1.3']);
 assert.equal(hasNew(item,snapshot),false);
 assert.equal(hasNew(item,{latest:{season:2,number:2}}),true);
 assert.equal(hasNew(item,{latest:{season:1,number:3}}),false);
 assert.equal(hasNew(item,{latest:{season:1,number:2}}),true);
 assert.equal(record(item,{}).history[0].units,3);
 assert.deepEqual(record(item,item).history,[]);
});

test('Una serie manual vuelve a estar pendiente de episodios al agregar una temporada',()=>{
 const series={type:'series',manualSeasons:{1:10,2:6}};
 const item=complete(series,localSnapshot(series));
 assert.equal(item.aired,16);
 assert.equal(hasNew(item,localSnapshot(item)),false);
 assert.equal(hasNew(item,localSnapshot({...series,manualSeasons:{1:10,2:6,3:1}})),true);
 assert.throws(()=>complete({type:'anime'},{count:0}),/estrenado/);
});

test('AniList usa el ID de MAL y el próximo episodio, sin anticipar el total anunciado',async t=>{
 const store=openStore(':memory:');
 t.after(()=>store.db.close());
 const api=createApi(store,{get:()=>''},()=>{},async(url,options)=>{
   const {query,variables}=JSON.parse(options.body);
   assert.match(query,/idMal/);
   assert.equal(variables.id,42);
   return Response.json({data:{Media:{status:'RELEASING',episodes:12,nextAiringEpisode:{episode:7,airingAt:Date.now()/1000+500}}}});
 });
 const item={type:'anime',provider:'mal',externalId:'42',total:12};
 const done=complete(item,await available(api,item));
 assert.equal(done.watched,6);
 assert.equal(done.total,12);
 assert.equal(hasNew(done,{count:7}),true);
 assert.deepEqual(await available(api,{...item,confirmedAired:5}),{count:5});
});

test('Buscar episodios respeta modo local, caché y progreso previo en SQLite',async t=>{
 const store=openStore(':memory:');
 t.after(()=>store.db.close());
 const anime=store.saveItem({type:'anime',provider:'mal',externalId:'1',title:'Anime',watched:6,status:'finished'});
 const series=store.saveItem({type:'series',provider:'tvmaze',externalId:'2',title:'Serie',episodeCounts:{1:3},status:'finished'});
 let calls=0,notices=0,saves=0;
 const check=scheduleReleases(store,{
  animeAired:async()=>({data:6+calls++}),
  seasons:async()=>({data:[{number:1,episodes:[1,2,3,4].map(number=>({number}))}]}),
  saveProgress:()=>saves++
 },()=>notices++);
 store.saveSettings({offline:true});
 assert.equal((await check('anime',true)).offline,true);
 assert.equal(calls,0);
 store.saveSettings({offline:false});
 assert.equal((await check('anime')).changed,0);
 assert.equal((await check('anime')).checked,0);
 assert.equal((await check('anime',true)).changed,1);
 assert.equal((await check('series')).changed,1);
 assert.equal(store.get('library',anime.id).watched,6);
 assert.equal(store.get('library',series.id).episodeCounts[1],3);
 for(const item of [anime,series]){
  const saved=store.get('library',item.id);
  assert.equal(saved.status,'watching');
  assert.equal(saved.newEpisodes,true);
 }
 assert.equal(saves,2);
 assert.equal(notices,2);
});

test('Si el catálogo falla o devuelve datos caducados se conserva el progreso',async()=>{
 const item={type:'series',provider:'tmdb',externalId:'1'};
 await assert.rejects(available({seasons:async()=>({data:[{number:1}],stale:true})},item),/temporadas/);
 await assert.rejects(available({seasons:async()=>({data:[{number:1,count:12}]}),episodes:async()=>({data:[]})},item),/Faltan datos/);
});
