const {DatabaseSync}=require('node:sqlite');
const {randomUUID}=require('node:crypto');
const {itemFrom}=require('./store.cjs');
const labels={anilist:'AniList',steam:'Steam',trakt:'Trakt',jellyfin:'Jellyfin',heroic:'Heroic',lutris:'Lutris',hardcover:'Hardcover',hltb:'HowLongToBeat'};
const sourceGame=(source,id,title,fields={})=>({provider:source,externalId:String(id||''),title,type:'game',
 copies:[{id:source+'/'+id,source:labels[source]}],...fields});

function parseCSV(text){
 const records=[];
 const separator=(text.split(/\r?\n/,1)[0].match(/[,;\t]/)||[','])[0];
 let row=[],value='',quoted=false;
 for(let i=0;i<text.length;i++){
  const char=text[i];
  if(char==='"'){
    if(quoted&&text[i+1]==='"'){value+='"';i++;}
    else quoted=!quoted;
  }else if(!quoted&&(char===separator||char==='\n')){
    row.push(value.trim());value='';
    if(char==='\n'){records.push(row);row=[];}
  }else value+=char;
 }
 if(quoted)throw Error('Comillas sin cerrar en el CSV.');
 if(value||row.length)records.push([...row,value.trim()]);
 const keys=(records.shift()||[]).map(k=>k.toLowerCase().replace(/[ _-]/g,''));
 return records.filter(r=>r.some(Boolean)).map(r=>Object.fromEntries(keys.map((k,i)=>[k,r[i]||''])));
}
function localItems(source,text){
 if(source==='heroic'){
  const data=JSON.parse(text),list=data.installed||data.library||data.games||data;
  return Object.entries(list).map(([key,x])=>{
   const id=x.app_name||x.appName||x.id||key;
   const runner=['gog','nile','legendary'].includes(x.runner)?x.runner:'';
   return sourceGame('heroic',id,x.title||x.name||x.app_title,{launcher:runner&&{kind:'heroic',target:runner+'/'+id}});
  });
 }
 return parseCSV(text).map(row=>{
   const title=row.title||row.booktitle||row.game||row.gamename||row.name;
   if(source==='hardcover'){
    const authors=(row.authors||row.author||'').split(';').filter(Boolean);
    return {type:'book',title,provider:source,externalId:row.bookid||row.isbn13||row.isbn||[title,...authors].join('/'),
      isbn:row.isbn13||row.isbn,authors,totalPages:row.pages||row.pagecount,pagesRead:row.pagesread,
      status:({'read':'finished','currently reading':'watching','reading':'watching','did not finish':'dropped'})[row.status?.toLowerCase()]||'pending',
      score:Math.round(Number(row.rating||0)*2)};
   }
   const hours=Number((row.mainstory||row.main||row.hours||'').replace(',','.'));
   const duration=Number(row.minutes)||Math.round(hours*60);
   if(!Number.isFinite(duration)||duration<=0)throw Error('Indica la duración en minutes o main_story (horas).');
   return {type:'game',title,provider:'hltb',externalId:row.gameid||row.id||title,duration,steamId:row.steamid};
 });
}
function lutris(file){
 const db=new DatabaseSync(file,{readOnly:true,allowExtension:false});
 try{
   db.exec('PRAGMA trusted_schema=OFF');
   return db.prepare('SELECT id,name FROM games WHERE installed=1').all().map(g=>
     sourceGame('lutris',g.id,g.name,{launcher:{kind:'lutris',target:String(g.id)}}));
 }finally{db.close();}
}
async function onlineItems({source,user='',token='',url='',adult=false},fetcher=fetch){
 async function request(endpoint,options={}){
  const response=await fetcher(endpoint,{...options,redirect:'error',signal:AbortSignal.timeout(20000)});
  if(!response.ok)throw Error('Error HTTP '+response.status+' al consultar '+labels[source]+'.');
  const bytes=[];
  let size=0;
  for await(const chunk of response.body){
   if((size+=chunk.length)>32*1024*1024)throw Error('Respuesta demasiado grande.');
   bytes.push(chunk);
  }
  return JSON.parse(Buffer.concat(bytes).toString('utf8'));
 }
 if(source==='steam'){
  if(!/^\d{17}$/.test(user)||!token)throw Error('Indica el SteamID64 y tu clave de Steam Web API.');
  const query=new URLSearchParams({key:token,steamid:user,include_appinfo:'1',include_played_free_games:'1',format:'json'});
  const data=await request('https://api.steampowered.com/IPlayerService/GetOwnedGames/v1/?'+query);
  if(!data.response?.games)throw Error('Steam no devolvió juegos. Revisa los permisos de la cuenta.');
  return data.response.games.map(x=>sourceGame('steam',x.appid,x.name,{steamId:String(x.appid),playMinutes:x.playtime_forever}));
 }
 if(source==='anilist'){
  if(!user)throw Error('Escribe el nombre de usuario público de AniList.');
  const query=`query($user:String!,$kind:MediaType!,$chunk:Int!){
   MediaListCollection(userName:$user,type:$kind,chunk:$chunk,perChunk:500){
    hasNextChunk lists{entries{status score(format:POINT_10) progress progressVolumes
    media{id idMal isAdult title{romaji english native} episodes chapters volumes startDate{year} coverImage{large}}}}
   }}`;
  const items=[];
  for(const type of ['anime','manga']){
   for(let chunk=1;chunk<=100;chunk++){
    const data=await request('https://graphql.anilist.co',{method:'POST',headers:{'Content-Type':'application/json'},
     body:JSON.stringify({query,variables:{user,kind:type.toUpperCase(),chunk}})});
    const result=data.data?.MediaListCollection;
    if(!result)throw Error('No se pudo consultar el perfil de AniList.');
    for(const list of result.lists)for(const e of list.entries){
     const m=e.media;
     if(!m||(!adult&&m.isAdult))continue;
     items.push({type,provider:'anilist',externalId:String(m.id),malId:m.idMal,title:m.title.romaji||m.title.english||m.title.native,
      aliases:[m.title.english,m.title.native].filter(Boolean),score:e.score,poster:m.coverImage?.large,year:m.startDate?.year,
      status:({CURRENT:'watching',COMPLETED:'finished',PAUSED:'on_hold',DROPPED:'dropped',REPEATING:'watching'})[e.status]||'pending',
      ...(type==='anime'?{watched:e.progress,total:m.episodes}:{chaptersRead:e.progress,totalChapters:m.chapters,volumesRead:e.progressVolumes,totalVolumes:m.volumes})});
    }
    if(!result.hasNextChunk)break;
    if(chunk===100)throw Error('La colección excede el límite de importación.');
   }
  }
  return items;
 }
 if(source==='trakt'){
  if(!user||!token)throw Error('Indica el usuario y el Client ID de Trakt.');
  const items=[];
  for(const kind of ['movies','shows']){
   const data=await request('https://api.trakt.tv/users/'+encodeURIComponent(user)+'/watched/'+kind,{headers:{'trakt-api-version':'2','trakt-api-key':token}});
   for(const row of data){
    const x=row.movie||row.show;
    items.push({provider:'trakt',type:row.movie?'movie':'series',title:x.title,externalId:String(x.ids.trakt),year:x.year,
      tmdbId:x.ids.tmdb,status:row.movie?'finished':'watching',episodes:(row.seasons||[]).flatMap(s=>(s.episodes||[]).map(ep=>s.number+'.'+ep.number))});
   }
  }
  return items;
 }
 if(source!=='jellyfin')throw Error('Fuente no disponible.');
 const base=new URL(url);
 if(base.protocol!=='https:'&&!(base.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(base.hostname)))throw Error('Usa HTTPS o un servidor local en este equipo.');
 if(base.username||base.password||base.search||base.hash||!token)throw Error('Revisa la URL base y la clave de Jellyfin.');
 base.pathname=base.pathname.replace(/\/$/,'')+'/Items';
 const items=[];
 while(items.length<100000){
  base.search=new URLSearchParams({Recursive:'true',IncludeItemTypes:'Movie,Series',StartIndex:String(items.length),Limit:'500',Fields:'Overview,ProviderIds',...(user?{UserId:user}:{})});
  const page=await request(base.href,{headers:{'X-Emby-Token':token}});
  for(const x of page.Items)items.push({type:x.Type==='Movie'?'movie':'series',title:x.Name,year:x.ProductionYear,
    tmdbId:x.ProviderIds?.Tmdb,provider:'jellyfin',externalId:x.Id,description:x.Overview,
    status:x.UserData?.Played?'finished':x.UserData?.PlaybackPositionTicks?'watching':'pending'});
  if(!page.Items.length||items.length>=page.TotalRecordCount)return items;
 }
 throw Error('La colección excede el límite de importación.');
}

function importPlan(store,rows){
 if(!rows.length||rows.length>100000)throw Error('No hay fichas compatibles o la colección supera 100 000 títulos.');
 const known=store.catalog.cards();
 const seen=new Set(known.map(x=>x.id)),steam=new Set(known.map(x=>x.steamId).filter(Boolean));
 const fresh=[];
 for(const raw of rows){
  if(!raw.title||!raw.externalId)throw Error('La fuente contiene una ficha sin título o identificador.');
  const row=itemFrom(raw);
  if(seen.has(row.id)||(row.steamId&&steam.has(row.steamId))||
     (raw.malId&&seen.has(row.type+':mal:'+raw.malId))||(raw.tmdbId&&seen.has(row.type+':tmdb:'+raw.tmdbId))||
     store.get('config','trash:'+row.id))continue;
  seen.add(row.id);
  if(row.steamId)steam.add(row.steamId);
  const link=raw.launcher;
  const safe=link&&((link.kind==='lutris'&&/^\d{1,10}$/.test(link.target))||
    (link.kind==='heroic'&&/^(legendary|gog|nile)\/[\w.-]{1,180}$/.test(link.target)&&!link.target.includes('..')));
  fresh.push({item:row,launcher:safe?link:null});
 }
 return fresh;
}
function importHandlers({store,chooseFile,readFile,checkpoint}){
 let preview;
 return {
  'import-preview':async input=>{
    preview=null;
    const {source}=input;
    let rows;
    if(['heroic','lutris','hardcover','hltb'].includes(source)){
      const file=await chooseFile(labels[source],source==='lutris'?['db','sqlite']:source==='heroic'?['json']:['csv']);
      if(!file)return null;
      rows=source==='lutris'?lutris(file):localItems(source,(await readFile(file)).toString('utf8').replace(/^\uFEFF/,''));
    }else{
      if(store.settings().offline)throw Error('Desactiva el modo local para consultar el servicio.');
      rows=await onlineItems({...input,adult:store.settings().includeAdult});
    }
    const plan=importPlan(store,rows);
    const id=randomUUID();
    preview={id,rows};
    return {id,count:plan.length,skipped:rows.length-plan.length,sample:plan.slice(0,8).map(x=>x.item.title),launchers:plan.filter(x=>x.launcher).length};
  },
  'import-cancel':()=>{preview=null;},
  'import-apply':async({id,links})=>{
    if(!preview||preview.id!==id)throw Error('Repite la vista previa.');
    const {rows}=preview;
    preview=null;
    await checkpoint(true);
    return store.transaction(()=>{
      const plan=importPlan(store,rows);
      for(const {item,launcher} of plan){
       store.saveItem(item,false);
       if(links&&launcher&&process.platform==='linux')store.put('config','launch:'+item.id,{...launcher,type:'game'});
      }
      return plan.length;
    });
  }
 };
}
module.exports={parseCSV,localItems,lutris,onlineItems,importPlan,importHandlers};
