const test = require('node:test');
const assert = require('node:assert/strict');
const { openStore } = require('../backend/store.cjs');
const { fromHeronite } = require('../backend/heronite.cjs');
const { recoverSteamIds } = require('../backend/artwork.cjs');
const { desktopActions } = require('../backend/desktop.cjs');
const { createApi } = require('../backend/api.cjs');

test('Repara claves antiguas de Heronite sin crear otra copia y abre el juego correcto', async t=>{
  const store=openStore(':memory:');
  t.after(()=>store.db.close());
  const data=fromHeronite({format:'heronite-library',version:1,exportedAt:new Date().toISOString(),
    games:[{key:'sideload_steam_42',title:'Prueba',store:'Steam'}]});
  assert.equal(data.games[0].steamId,'42');
  delete data.games[0].steamId;
  store.heroniteImport(data,JSON.stringify(data));
  recoverSteamIds(store,['42']);
  const [item]=store.all('library');
  assert.equal(item.steamId,'42');
  const urls=[];
  const actions=desktopActions({store,shell:{openExternal:url=>urls.push(url)},notify:()=>{}});
  await actions.handlers['play-game']({id:item.id});
  await actions.handlers['play-game']({id:item.id});
  assert.deepEqual(urls,['steam://rungameid/42']);
  assert.equal(store.backup().library[0].sessions,1);
  assert.equal(store.all('library').length,1);
});

test('Vista previa de MAL respeta la paginación y la recuperación conserva las notas y los títulos alternativos', async t=>{
  const store=openStore(':memory:');
  t.after(()=>store.db.close());
  store.saveSettings({includeAdult:true});
  const secrets=new Map([['malToken',{account:'5',name:'Prueba',access:'fixture',expiry:Date.now()+3600000}]]);
  const api=createApi(store,secrets,()=>{},async url=>{
    const params=new URL(url).searchParams;
    assert.equal(params.get('nsfw'),'true');
    const id=params.get('offset')==='0'?1:2;
    const node={id,title:'Serie '+id,alternative_titles:{en:'Test '+id},num_episodes:12};
    return Response.json({data:[{node,list_status:{status:'watching',num_episodes_watched:2}}],
      paging:id===1?{next:'https://api.myanimelist.net/v2/users/@me/animelist?offset=200'}:{}});
  });
  store.saveItem({type:'anime',provider:'mal',externalId:'1',title:'Serie 1',notes:'Nota'});
  store.put('config','malSync',{account:'5',at:Date.now()});
  const preview=await api.review('anime');
  assert.deepEqual(preview.missing,['Serie 2']);
  assert.equal(store.all('library').length,1);
  await api.sync(true,'anime',true);
  assert.equal(store.get('library','anime:mal:1').notes,'Nota');
  assert.ok(store.get('library','anime:mal:2').aliases.includes('Test 2'));
});
