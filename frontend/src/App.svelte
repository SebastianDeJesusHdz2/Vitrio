<script>
 import {onMount,tick} from 'svelte';
 import {icons} from './icons.js';
 import art from './demo-art.png';
 import {convertOffer} from './currency.mjs';
 import {isWatched,markThrough,seriesProgress,toggleEpisode} from './series-progress.mjs';
 const nav=[['game','Videojuegos','Tu colección y precios de juegos.'],['anime','Anime','Tu lista, tus episodios y calificaciones.'],['manga','Manga','Tu colección, capítulos y volúmenes leídos.'],['movie','Cine','Tus películas vistas, pendientes y listas.'],['series','Series','Tu progreso por temporada.'],['book','Libros','Tus lecturas, ediciones y listas.']];
 const states={pending:'Pendiente',watching:'En curso',finished:'Terminada',on_hold:'En pausa',dropped:'Abandonada'};
 const reading={pending:'Por leer',watching:'Leyendo',finished:'Terminado',on_hold:'En pausa',dropped:'Abandonado'};
 const malType=type=>['anime','manga'].includes(type);
 const listType=type=>['movie','series','book'].includes(type);
 const stateOptions=type=>Object.entries(['manga','book'].includes(type)?reading:states).slice(0,['anime','manga','book'].includes(type)?5:3);
 const providers={mal:'MyAnimeList',tmdb:'TMDB',omdb:'OMDb',tvmaze:'TVmaze',prices:'SuperDuperBundle',cheapshark:'CheapShark',exchange:'Frankfurter',igdb:'IGDB',openlibrary:'Open Library'};
 const keys=[['malClient','MyAnimeList · ID de cliente','Client ID','https://myanimelist.net/apiconfig'],['malSecret','MyAnimeList · Secreto de cliente','Client Secret','https://myanimelist.net/apiconfig'],['tmdb','TMDB','Token de lectura','https://www.themoviedb.org/settings/api'],['omdb','OMDb','Clave de OMDb','https://www.omdbapi.com/apikey.aspx'],['igdbClient','IGDB · ID de cliente','Client ID de Twitch','https://dev.twitch.tv/console/apps'],['igdbSecret','IGDB · Secreto de cliente','Client Secret de Twitch','https://dev.twitch.tv/console/apps']];
 const colors=[['mint','Menta','#a4ebbc'],['orchid','Orquídea','#c5afff'],['amber','Ámbar','#f0c77a'],['ocean','Océano','#8acff1'],['rose','Rosa arcilla','#f0aeb1'],['slate','Azul tinta','#aabefb'],['coral','Coral','#ffa88a'],['lime','Lima','#cee78b'],['teal','Turquesa','#77e2d6'],['ruby','Rubí','#fb9fb3'],['copper','Cobre','#eaba94'],['lavender','Lavanda','#dfb8ee'],['olive','Verde oliva','#c5d187'],['fuchsia','Fucsia','#ff9fd9'],['electric','Azul eléctrico','#a0baff']];
 const settingsTabs=[['appearance','Apariencia','palette'],['libraries','Bibliotecas','link'],['prices','Precios','tag'],['apis','APIs','key'],['collection','Exportación y respaldo','export']];
 const currencies=[['MXN','Peso mexicano'],['USD','Dólar estadounidense'],['EUR','Euro']];
 let db=$state({items:[],lists:[],settings:{theme:'dark',accent:'mint',frame:'glow',currency:'MXN'},configured:{},conflicts:[],api:{}});
 let page=$state('game'),query=$state(''),filter=$state(''),listId=$state('');
 let searchInput=$state(null);
 let shop=$state(''), settingsSection=$state('appearance'), exchange=$state(null);
 let result=$state(null),offerIndex=$state(0),edit=$state(null),season=$state(1);
 let seasonOptions=$state([]), seasonEpisodes=$state({}), episodeChoice=$state(0), seriesError=$state(''), seriesLoading=$state(false);
 let manualCount=$state(0), manualDraft=$state({}), configuringSeasons=$state(false);
 let bookEditions=$state(null), gameMatches=$state(null);
 const episodes=$derived(seasonEpisodes[season]);
 const progress=$derived(seriesProgress(edit));
 let learnedCovers=$state({}), brokenCovers=$state({}), priceCovers=$state({});
 const requestedCovers=new Set();
 let modal=$state(''),listName=$state(''),exportList=$state(''),collectionCategory=$state(''),covers=$state(true),onlineCovers=$state(false);
 let clearCategory=$state('game');
 let backupPassword=$state(''),confirmBackupPassword=$state('');
 const exportLists=$derived.by(()=>{
  if(!collectionCategory)return db.lists;
  const ids=new Set(db.items.filter(item=>item.type===collectionCategory).map(item=>item.id));
  return db.lists.filter(list=>list.items.some(id=>ids.has(id)));
 });
 let busy=$state(''),note=$state(''),bad=$state(false),secret=$state({});
 let timer, request=0, loaded=0;
 const section=$derived(nav.find(([id])=>id===page));
 const visibleNav=$derived(nav.filter(([id])=>!db.settings.hiddenTabs?.includes(id)));
 const items=$derived(db.items.filter(item=>item.type===page));
 const shops=$derived([...new Set(['Steam','Epic Games','GOG','Xbox','itch.io',...items.flatMap(x=>[...x.copies.map(c=>c.source),...(x.installedSources||[])])])].filter(Boolean));
 const shown=$derived(items.filter(x=>[x.title,...(x.authors||[]),x.isbn].filter(Boolean).some(value=>value.toLowerCase().includes(query.trim().toLowerCase())) &&
  (!filter||(page==='game'?(filter==='favorites'?x.favorite:x.installedSources?.some(source=>!shop||source===shop)):x.status===filter)) &&
  (!shop||page!=='game'||x.copies.some(c=>c.source===shop&&!c.missing)||x.installedSources?.includes(shop)) &&
  (!listId||db.lists.find(l=>l.id===listId)?.items.includes(x.id))));
 const date=stamp=>stamp?new Date(stamp).toLocaleString('es-MX',{dateStyle:'short',timeStyle:'short'}):'Sin actividad';
 const svg=name=>icons[name]||icons.spark;
 const artStyle=index=>'background-image:url('+art+');background-position:'+((index%4)*100/3)+'% '+(index>=4?100:0)+'%';
 const money=(value,unit='USD')=>new Intl.NumberFormat('es-MX',{style:'currency',currency:/^[A-Z]{3}$/.test(unit)?unit:'USD',currencyDisplay:'code'}).format(Number(value));
 const posterUrl=value=>value&&/^[a-f0-9]{32}-\d+-\d+\.jpg$/i.test(value)?'vitrio://app/covers/'+value:value;
 const posterSrc=item=>{
  const personal=item.poster&&(!db.settings.offline||item.poster.startsWith('data:'))?item.poster:'';
  return [personal,...(item.copies||[]).filter(copy=>!copy.missing).map(copy=>copy.cover),learnedCovers[item.id],!db.settings.offline&&item.gameInfo?.poster]
   .map(posterUrl).find(value=>value&&!brokenCovers[value]);
 };
 const coverHue=title=>Array.from(title.toLowerCase()).reduce((n,ch)=>(n*31+ch.codePointAt(0))%360,0);
 async function loadCover(item){
  if(item.type!=='game'||db.capture||posterSrc(item)||requestedCovers.has(item.id))return;
  requestedCovers.add(item.id);
  try{const file=await call('game-cover',item.id);if(file)learnedCovers[item.id]=file;}catch{/* La carátula de título sigue visible. */}
 }
 function rejectCover(item,image){
  brokenCovers[image]=true;
  void loadCover(item);
 }
 function observeCover(node,item){
  const observer=new IntersectionObserver((entries)=>{
   if(entries.some(entry=>entry.isIntersecting)){observer.disconnect();void loadCover(item);}
  },{rootMargin:'160px'});
  observer.observe(node);
  return {destroy:()=>observer.disconnect()};
 }
 function pricePicture(record){
  const match=record.steamId&&db.items.find(item=>item.type==='game'&&item.steamId===record.steamId);
  return (match&&posterSrc(match))||displayPoster(posterUrl(priceCovers[record.steamId]));
 }
 function observePriceCover(node,record){
  const observer=new IntersectionObserver(async entries=>{
   if(!entries.some(entry=>entry.isIntersecting))return;
   observer.disconnect();
   const id=record.steamId, key='price:'+id;
   if(!id||requestedCovers.has(key)||pricePicture(record))return;
   requestedCovers.add(key);
   try{const file=await call('price-cover',id);if(file)priceCovers[id]=file;else requestedCovers.delete(key);}
   catch{requestedCovers.delete(key);}
  },{rootMargin:'100px'});
  observer.observe(node);
  return {destroy:()=>observer.disconnect()};
 }
 const displayPoster=image=>image&&!brokenCovers[image]&&(!db.settings.offline||image.startsWith('data:')||image.startsWith('vitrio:'))?image:'';
 async function call(name,input){
  if(!window.vitrio) throw Error('Abre Vitrio desde la aplicación de escritorio.');
  const response=await window.vitrio.call(name,input);
  if(!response.ok) throw Error(response.error);
  return response.data;
 }
 async function load(){const serial=++loaded;const next=await call('snapshot');if(serial===loaded){db=next;if(db.settings.hiddenTabs?.includes(page))navigate(visibleNav[0]?.[0]||'settings');}}
 function toast(text,error=false){clearTimeout(timer);note=text;bad=error;timer=setTimeout(()=>note='',5000);}
 async function run(label,action,quiet=false){if(busy)return;busy=label;try{await action();}catch(e){if(!quiet)toast(e.message,true);}finally{busy='';}}
 function clearSearch(){result=null;offerIndex=0;request++;}
 function resetQuery(){query='';clearSearch();searchInput?.focus();}
 function navigate(next){page=next;query='';filter='';shop='';listId='';clearSearch();document.querySelector('main')?.scrollTo(0,0);if(next==='anime'&&db.account&&!db.settings.offline)sync(false,false,'anime');}
 function openSettings(tab='appearance'){settingsSection=tab;navigate('settings');}
 function close(){edit=null;modal='';backupPassword='';confirmBackupPassword='';}
 onMount(()=>{
  load().then(async()=>{
   if(!db.capture)return;
   const sample=new Image();
   sample.src=art;
   await sample.decode();
   for(const [view,name] of [['game','videojuegos'],['anime','anime'],['manga','manga'],['movie','cine'],['series','series'],['book','libros'],['settings','configuracion'],['settings','exportacion'],['settings','catalogo']]){
    navigate(view);
    if(name==='exportacion'){settingsSection='collection';openExport();}
    await tick();await new Promise(r=>setTimeout(r,300));await call('capture',name);
    close();
   }
   await call('capture-exit');
  }).catch(e=>{console.error(e);toast(e.message,true);});
  return window.vitrio?.onLibraryChange(()=>load().catch(e=>toast(e.message,true)));
 });
 function setting(values){run('Guardando',async()=>{await call('settings-save',values);await load();if(values.currency&&result?.provider==='prices')void updateExchange(result.data);});}
 function open(value={}){
  edit={type:page,title:query.trim(),status:'pending',year:0,score:0,episodes:[],episodeCounts:{},episodeOmissions:[],manualSeasons:{},
   authors:[],pagesRead:0,totalPages:0,chaptersRead:0,volumesRead:0,...value};
  season=seriesProgress(edit).lastSeason||1;
  seasonOptions=[];seasonEpisodes={};seriesError='';seriesLoading=false;episodeChoice=0;configuringSeasons=false;
  bookEditions=null;gameMatches=null;
  if(edit.type==='series')void loadSeries();
 }
 function save(){run('Guardando',async()=>{
  const draft=$state.snapshot(edit);
  const saved=await call('item-save',draft);
  const exists=db.items.some(item=>item.id===saved.id);
  db.items=exists?db.items.map(item=>item.id===saved.id?saved:item):[saved,...db.items];
  if(saved.type==='movie'&&!exists&&page==='movie'){
   query='';filter='';listId='';clearSearch();
  }
  close();toast('Ficha guardada');await load();
  if(saved.type==='anime'&&saved.provider==='mal'&&db.account&&!db.settings.offline)setTimeout(()=>sync(false,false,saved.type),350);
 });}
 function fav(item){run('Guardando',async()=>{await call('favorite-set',{id:item.id,value:!item.favorite});await load();});}
 async function updateExchange(games){
  if(!games.some(game=>game.offers.some(offer=>offer.currency!==db.settings.currency)))return;
  try{exchange=await call('exchange-rates');}catch{/* Las ofertas siguen disponibles en su moneda original. */}
 }
 function remove(){if(edit?.id&&window.confirm('¿Quitar esta ficha de Vitrio y sus listas?'))run('Quitando',async()=>{await call('item-delete',edit.id);close();await load();});}
 function sync(force,noisy=force,type=page==='manga'?'manga':'anime'){run('Sincronizando',async()=>{try{const r=await call('mal-sync',{force,type});if(noisy)toast(r.unchanged?'Sincronización reciente.':r.count+' títulos leídos · '+r.pushed+' cambios enviados');}finally{await load();}},!noisy);}
 function remote(provider,steamId=''){
  if(query.trim().length<2)return;
  const turn=++request, term=query.trim(), type=page;
  if(type==='game'){
   run('Comparando',async()=>{
    try {
     const comparison=await call('price-comparison',{query:term,steamId});
     if(turn!==request)return;
     result={...comparison,provider:'prices'};
     void updateExchange(comparison.data);
     void selectOffer(0);
    } finally {await load();}
   });
   return;
  }
  run('Buscando',async()=>{try{
   const response=await call('search',{type,query:term,provider});
   if(turn===request)result={...response,provider:provider||(malType(type)?'mal':type==='book'?'openlibrary':'tmdb')};
  }finally{await load();}});
 }
 async function selectOffer(index){
  offerIndex=index;
  const game=result?.data[index];
  if(!game?.cheapSharkId||game.cheapSharkStatus==='loading'||game.cheapSharkStatus==='ready')return;
  const turn=request;
  game.cheapSharkStatus='loading';
  try{
   const details=await call('price-offers',game.cheapSharkId);
   if(turn!==request)return;
   game.offers=[...game.offers,...details.offers];
   game.cheapSharkStatus='ready';
   game.cheapSharkStale=details.stale?details.saved:0;
   void updateExchange([game]);
  }catch{
   if(turn===request)game.cheapSharkStatus='unavailable';
  }
 }
 function importGames(provider,watch=false){run('Importando',async()=>{
  const result=await call('game-library-import',{provider,watch});
  if(result===null)return;
  await load();
  toast(watch?'Exportación vinculada.':result.unchanged?'Archivo ya importado.':result.count+' copias leídas.');
 });}
 function refreshInstalled(){run('Actualizando instalaciones',async()=>{await call('game-installs-refresh');await load();});}
 function disconnectGameLibrary(){run('Desconectando biblioteca',async()=>{await call('game-library-stop');await load();toast('Exportación desvinculada. Tus juegos siguen en Vitrio.');});}
 function importMal(){run('Importando',async()=>{
  const count=await call('mal-xml');
  if(count===null)return;
  await load();
  toast(count+' títulos importados.');
 });}
 function eraseCategory(){run('Eliminando fichas',async()=>{
  const count=await call('category-clear',{category:clearCategory});
  close();
  await load();
  toast(count===1?'1 ficha eliminada.':count+' fichas eliminadas.');
 });}
 function exportFile(format){run('Exportando',async()=>{
  if(await call('export',{format,category:collectionCategory,listId:exportList,posters:covers,remote:onlineCovers})){close();toast('Colección guardada');}
 });}
 function restoreBackup(){run('Restaurando',async()=>{
  const restored=await call('backup-import',{category:collectionCategory});
  if(restored===null)return;
  close();await load();toast(restored.items+' títulos restaurados');
 });}
 function external(url){call('open-external',url).catch(e=>toast(e.message,true));}
 function credential(key,forget=false){run('Guardando credencial',async()=>{await call('secret-save',{name:key,value:forget?'':secret[key]});secret[key]='';await load();toast('Credenciales actualizadas');});}
 function transferKeys(){
  const exporting=modal==='keys-export';
  run(exporting?'Cifrando claves':'Importando claves',async()=>{
   if(exporting&&backupPassword!==confirmBackupPassword)throw Error('Las contraseñas no coinciden.');
   const count=await call(exporting?'api-keys-export':'api-keys-import',{password:backupPassword});
   if(count===null)return;
   close();await load();
   toast(exporting?'Archivo de claves guardado':count===1?'1 clave importada':count+' claves importadas');
  });
 }
 function connect(){run('Esperando autorización',async()=>{await call('authorize');await load();toast('Cuenta conectada. Ya puedes sincronizar.');});}
 function disconnect(){run('Desconectando',async()=>{await call('disconnect');await load();});}
 function listToggle(list){const id=edit.id;run('Guardando lista',async()=>{await call('list-save',{...list,items:list.items.includes(id)?list.items.filter(x=>x!==id):[...list.items,id]});await load();});}
 function editList(){listName=db.lists.find(l=>l.id===listId)?.name||'';modal=listId?'rename':'list';}
 function listSave(remove=false){run('Guardando lista',async()=>{const old=db.lists.find(l=>l.id===listId);if(remove){await call('list-delete',old.id);listId='';}else{const next=await call('list-save',{...(modal==='rename'?old:{}),name:listName});listId=next.id;}close();await load();});}
 function openExport(){collectionCategory='';exportList='';modal='export';}
 const savedCatalogItem=item=>db.items.find(x=>x.provider===item.provider&&x.externalId===item.externalId&&x.type===item.type);
 const seriesRef=ficha=>({id:ficha.id,provider:ficha.provider,externalId:ficha.externalId});
 const catalogSeries=ficha=>['tmdb','tvmaze'].includes(ficha?.provider);
 function selectSeasonOptions(options){
  seasonOptions=options;
  seasonEpisodes=Object.fromEntries(options.filter(entry=>entry.episodes).map(entry=>[entry.number,entry.episodes]));
  if(!options.some(option=>option.number===season))season=options[0]?.number||1;
  if(options.length)void selectSeason(season);
 }
 async function loadSeries(){
  const ficha=edit;
  if(!catalogSeries(ficha)){
   selectSeasonOptions(Object.entries(ficha.manualSeasons).map(([number,count])=>({
    number:Number(number),episodes:Array.from({length:count},(_,index)=>({number:index+1})),
   })));
   return;
  }
  seriesLoading=true;seriesError='';
  try{const response=await call('seasons',seriesRef(ficha));if(edit===ficha)selectSeasonOptions(response.data);}
  catch(error){if(edit===ficha)seriesError=error.message;}
  finally{if(edit===ficha&&!seasonOptions.length)seriesLoading=false;}
 }
 async function verifiedEpisodes(ficha,number){
  if(seasonEpisodes[number])return seasonEpisodes[number];
  const response=await call('episodes',{...seriesRef(ficha),season:number});
  const rows=[...new Map(response.data.filter(ep=>Number.isInteger(ep.number)&&ep.number>0).map(ep=>[ep.number,ep])).values()].sort((a,b)=>a.number-b.number);
  if(edit===ficha)seasonEpisodes[number]=rows;
  return rows;
 }
 async function selectSeason(number){
  const ficha=edit;
  season=number;episodeChoice=0;seriesError='';seriesLoading=true;
  try{await verifiedEpisodes(ficha,number);}
  catch(error){if(edit===ficha&&season===number)seriesError=error.message;}
  finally{if(edit===ficha&&season===number)seriesLoading=false;}
 }
 function markSeries(only){
  if(!episodes?.some(ep=>ep.number===episodeChoice))return;
  if(only){try{toggleEpisode(edit,season,episodeChoice);}catch(error){toast(error.message,true);}return;}
  run('Marcando episodios',async()=>{
   const ficha=edit, current=season, chosen=episodeChoice;
   const rows=[];
   for(const option of seasonOptions.filter(option=>option.number<=current)){
    const list=await verifiedEpisodes(ficha,option.number);
    if(edit!==ficha)return;
    if(!list.length||(option.number<current&&Number.isInteger(option.count)&&option.count>list.length))
     throw Error('Faltan episodios de la temporada '+option.number+'. Puedes marcar solo el episodio elegido.');
    rows.push({number:option.number,episodes:list});
   }
   markThrough(ficha,rows,current,chosen);
  });
 }
 function configureSeasons(){
  manualDraft={...edit.manualSeasons};
  manualCount=Object.keys(manualDraft).length||1;
  configuringSeasons=!configuringSeasons;
 }
 function saveSeasons(){
  if(!Number.isInteger(manualCount)||manualCount<1||manualCount>150)return;
  const rows=Array.from({length:manualCount},(_,i)=>[i+1,manualDraft[i+1]]);
  if(rows.some(([,count])=>!Number.isInteger(count)||count<1||count>5000)){toast('Indica cuántos episodios tiene cada temporada.',true);return;}
  edit.manualSeasons=Object.fromEntries(rows);
  configuringSeasons=false;void loadSeries();
 }
 function readEditions(){run('Buscando ediciones',async()=>{const ficha=edit;const response=await call('book-editions',ficha.workId);if(edit===ficha)bookEditions=response.data;});}
 function chooseEdition(edition){
  const existing=savedCatalogItem({...edition,type:'book',provider:'openlibrary'});
  if(existing){open(existing);return;}
  Object.assign(edit,{...edition,poster:edition.poster||edit.poster,totalPages:edition.totalPages||0});bookEditions=null;
 }
 function readGameDetails(){run('Buscando en IGDB',async()=>{const ficha=edit;const response=await call('game-details',ficha.id);if(edit===ficha)gameMatches=response.data;});}
</script>

<svelte:window onkeydown={event=>{if(event.key==='Escape')close();}}/>
<div class="shell" data-theme={db.settings.theme} data-accent={db.settings.accent} data-frame={db.settings.frame} data-surface={db.settings.surface}>
 <header class="topbar">
  <button class="brand" onclick={()=>navigate(visibleNav[0]?.[0]||'settings')}><span class="mark"><i></i><i></i><i></i></span><span>Vitrio</span></button>
  <nav aria-label="Apartados">
   {#each visibleNav as [id,label]}<button class:active={page===id} aria-current={page===id?'page':undefined} onclick={()=>navigate(id)}><span class="icon">{@html svg(id)}</span>{label}</button>{/each}
  </nav>
  <button class="settings-link" class:active={page==='settings'} aria-current={page==='settings'?'page':undefined} onclick={()=>openSettings()}><span class="icon">{@html svg('settings')}</span><span>Configuración</span></button>
 </header>
 <main>
  {#if section}
   <div class="workspace">
    <section class="page-head">
     <div><h1>{section[1]}</h1><p>{section[2]}</p></div>
     <div class="actions">
      {#if db.capture}<span class="badge">Colección de ejemplo</span>{:else if db.settings.offline}<span class="badge">Modo local</span>{/if}
      {#if !malType(page)}<button class="secondary" onclick={()=>page==='game'?openSettings('libraries'):open()}><span class="icon">{@html svg(page==='game'?'link':'plus')}</span>{page==='game'?'Bibliotecas':'Agregar título'}</button>{/if}
      {#if malType(page)}<button class="secondary" onclick={()=>db.account?sync(true):openSettings('libraries')}>{db.account?'Sincronizar':'MyAnimeList'}</button>{/if}
     </div>
    </section>
    <form class="search" onsubmit={e=>{e.preventDefault();remote();}}><div class="search-field"><span class="icon">{@html svg('search')}</span><input aria-label={page==='book'?'Buscar por título, autor o ISBN':'Buscar por título'} placeholder={page==='game'?'Buscar un juego en tu biblioteca…':page==='book'?'Buscar por título, autor o ISBN…':'Buscar por título…'} bind:this={searchInput} bind:value={query} oninput={clearSearch}>
     {#if query.length}<button class="search-clear" type="button" aria-label="Limpiar búsqueda" title="Limpiar búsqueda" onclick={resetQuery}>×</button>{/if}
    </div>
     <button class="secondary" type="submit" disabled={query.trim().length<2||!!busy}><span class="icon">{@html svg(page==='game'?'tag':'search')}</span>{page==='game'?'Comparar precios':malType(page)?'Buscar en MyAnimeList':page==='book'?'Buscar en Open Library':'Buscar en catálogo'}</button></form>
    {#if malType(page)&&!db.configured.malClient}<p class="muted">Para buscar en MyAnimeList, guarda tu Client ID en <button class="text" onclick={()=>openSettings('apis')}>Configuración → APIs</button>.</p>{/if}
    <div class="filters">
     <button class:selected={!filter} onclick={()=>filter=''}>Todos</button>
     {#if page==='game'}
      <button class:selected={filter==='favorites'} onclick={()=>filter='favorites'}><span class="icon">{@html svg('star')}</span>Favoritos</button>
      <button class:selected={filter==='installed'} onclick={()=>{filter='installed';refreshInstalled();}}>Instalados</button>
      <select class="store-filter" aria-label="Tienda" bind:value={shop}><option value="">Todas las tiendas</option>{#each shops as name}<option value={name}>{name}</option>{/each}</select>
     {:else}{#each stateOptions(page) as [id,label]}<button class:selected={filter===id} onclick={()=>filter=id}>{label}</button>{/each}{/if}
     {#if listType(page)}<select aria-label="Filtrar por lista" bind:value={listId}><option value="">Todas las listas</option>{#each db.lists as list}<option value={list.id}>{list.name}</option>{/each}</select><button onclick={()=>{listName='';modal='list';}}>+ Nueva lista</button>{#if listId}<button onclick={editList}>Editar lista</button>{/if}{/if}
    </div>
    {#if page==='game'&&filter==='installed'}<button class="text" disabled={!!busy} onclick={refreshInstalled}>Actualizar instalaciones</button>{/if}
    {#if ['movie','series'].includes(page)&&query.trim().length>1}<div class="actions"><button class="text" onclick={()=>remote(page==='movie'?'omdb':'tvmaze')}>Buscar en {page==='movie'?'OMDb':'TVmaze'}</button><button class="text" onclick={()=>open()}>Crear ficha manual</button></div>{/if}
    {#if malType(page)&&db.queued?.[page]}<p class="muted">{db.queued[page]} cambios pendientes de sincronizar</p>{/if}
    {#if malType(page)&&db.conflicts.some(conflict=>conflict.id.startsWith(page+':mal:'))}
     <section class="panel"><h2>Conflictos de sincronización</h2>{#each db.conflicts.filter(conflict=>conflict.id.startsWith(page+':mal:')) as conflict}<div class="row"><strong>{db.items.find(x=>x.id===conflict.id)?.title}</strong>{#each [['local','Conservar Vitrio'],['remote','Usar MyAnimeList']] as [choice,label]}<button class="small" onclick={()=>run('Resolviendo',async()=>{await call('conflict-resolve',{id:conflict.id,choice});await load();})}>{label}</button>{/each}</div>{/each}</section>
    {/if}
    {#if result}
     <section class="panel result"><div class="split"><div><h2>{result.provider==='prices'?'Comparación de precios':'Resultados de '+providers[result.provider]}</h2>{#if result.stale}<small>Resultado guardado · {date(result.saved)}</small>{/if}</div><button class="text" onclick={clearSearch}>Cerrar</button></div>
     {#if result.provider==='prices'}
      <div class="actions price-sources">
       {#each result.sources as source}
        <small>{source.name}{source.status==='unavailable'?' · No disponible':source.status==='cached'?' · Datos guardados':''}</small>
       {/each}
      </div>
      {#if result.data.length}
       {@const game=result.data[offerIndex]}
       <div class="price-candidates" role="group" aria-label="Elegir edición">
        {#each result.data as record,index (record.id)}
         {@const owned=record.steamId&&db.items.find(item=>item.type==='game'&&item.steamId===record.steamId)}
         {@const edition=[owned?.gameInfo?.edition,record.year||owned?.year||owned?.gameInfo?.date?.slice(0,4),record.steamId&&'Steam '+record.steamId].filter(Boolean).join(' · ')}
         <button class:selected={index===offerIndex} aria-pressed={index===offerIndex} onclick={()=>selectOffer(index)} use:observePriceCover={record}>
          {@render thumb(pricePicture(record),'game',record.name)}
          <span><strong>{record.name}</strong>{#if edition}<small>{edition}</small>{/if}</span>
         </button>
        {/each}
       </div>
       <div class="split price-head"><h3>{game.name}</h3><select aria-label="Moneda de precios" value={db.settings.currency} onchange={e=>setting({currency:e.currentTarget.value})}>{#each currencies as [code,label]}<option value={code}>{code} · {label}</option>{/each}</select></div>
       <p class="muted">Confirma la región, edición y total en la tienda.{exchange?.data.date?' Conversión de referencia del '+exchange.data.date+'.':''}</p>
       {#if game.cheapSharkStatus==='loading'}<p role="status">Consultando ofertas de CheapShark…</p>
       {:else if game.cheapSharkStatus==='unavailable'}<p>CheapShark no pudo cargar las ofertas de esta edición. <button class="text" onclick={()=>selectOffer(offerIndex)}>Reintentar</button></p>
       {:else if game.cheapSharkStale}<p>Ofertas guardadas de CheapShark · {date(game.cheapSharkStale)}</p>{/if}
       {#each game.offers as offer}
        {@const converted=convertOffer(offer.price,offer.currency,db.settings.currency,exchange?.data.rates)}
        <div class="row"><div><strong>{offer.store_name||offer.store}</strong><small>{offer.drm||'Activación por confirmar'} · {offer.region||'Región por confirmar'}{offer.checked_at?' · '+date(Date.parse(offer.checked_at)):''}</small></div>
         <div class="price-value"><strong>{converted!==null?'≈ '+money(converted,db.settings.currency):money(offer.price,offer.currency)}</strong>{#if converted!==null}<small>{money(offer.price,offer.currency)} original</small>{/if}
          {#if offer.url}<button class="text" onclick={()=>external(offer.url)}>{offer.provider==='SuperDuperBundle'?'Precios de SuperDuperBundle':'Ver oferta en CheapShark'} ↗</button>{:else}<small>{offer.provider}</small>{/if}
         </div></div>
       {:else}{#if game.cheapSharkStatus!=='loading'}<p>Sin ofertas disponibles para esta edición.</p>{/if}{/each}
      {:else}<p>Sin coincidencias en el comparador.</p>{/if}
      <div class="actions"><button class="small" onclick={()=>external('https://store.steampowered.com/search/?term='+encodeURIComponent(query))}>Buscar en Steam ↗</button><button class="small" onclick={()=>external('https://www.gog.com/en/games?query='+encodeURIComponent(query))}>Buscar en GOG ↗</button></div>
     {:else}
      {#each result.data as item}
       {@const saved=savedCatalogItem(item)}
       <div class="row">
        <div class="catalog-match">
         {@render thumb(displayPoster(item.poster),page,item.title)}
         <div><strong>{item.title}</strong><small>{[item.authors?.join(', '),item.year||'Año sin registrar'].filter(Boolean).join(' · ')}</small></div>
        </div>
        <button class="small" disabled={!!saved&&!malType(page)&&page!=='book'} onclick={()=>open(saved||item)}>{saved?(malType(page)||page==='book'?'Editar progreso':'En tu biblioteca'):'Agregar'}</button>
       </div>
      {:else}<p>Sin coincidencias.</p>{/each}
     {/if}
     </section>
    {/if}
    <div class="split library-title"><div><h2>{filter==='installed'?'Instalados':filter==='favorites'?'Favoritos':'Mi biblioteca'}</h2><p>{shown.length} {shown.length===1?'título':'títulos'}{filter==='installed'?' · Según Steam y la exportación local vinculada':''}</p></div></div>
    {#if shown.length}
     <div class="grid">{#each shown as item (item.id)}<article class="card" class:favorite-card={item.favorite}>
      <button class="card-body" aria-label={'Abrir '+item.title} onclick={()=>open(item)}>
       <div class="cover" class:demo={item.demo!==null} class:cover-title={page==='game'&&item.demo===null} style={item.demo!==null?artStyle(item.demo):''} style:--cover-hue={coverHue(item.title)} use:observeCover={item}>
        {#if item.demo===null}
         {#if page==='game'}<div class="generated-cover" aria-hidden="true"><span>{@html svg('game')}</span><strong>{item.title}</strong></div>
         {:else}<span>{@html svg(page)}</span>{/if}
        {/if}
        {#if posterSrc(item)}
         {@const image=posterSrc(item)}
         <img src={image} alt="" loading="lazy" decoding="async"
          onload={event=>{if(event.currentTarget.naturalWidth<32||event.currentTarget.naturalHeight<32)rejectCover(item,image);}}
          onerror={()=>rejectCover(item,image)}>
        {/if}
        {#if page==='game'&&item.installedSources?.length}<small class="installed-badge">Instalado</small>{/if}
       </div>
       <div class="card-text"><h3>{item.title}</h3><p>{page==='game'?[...new Set(item.copies.filter(c=>!c.missing).map(c=>c.source))].join(' · ')||'Sin copia activa':(page==='manga'||page==='book'?reading:states)[item.status]}{item.year?' · '+item.year:''}</p></div>
      </button>
      {#if page==='game'}<button class="star" class:marked={item.favorite} aria-label={(item.favorite?'Quitar favorito ':'Marcar favorito ')+item.title} aria-pressed={item.favorite} onclick={()=>fav(item)}>{@html svg('star')}</button>{/if}
     </article>{/each}</div>
    {:else}
     <div class="empty"><span class="empty-icon">{@html svg(query?'search':page)}</span><h3>{query?'Sin coincidencias en tu biblioteca':'Aún no hay títulos aquí'}</h3><p>{malType(page)?'Busca en MyAnimeList para agregar un título.':query?(page==='game'?'Compara precios para buscarlo fuera de tu colección.':'Busca en un catálogo o crea una ficha manual.'):(page==='game'?'Importa un archivo de Playnite para ver tus juegos.':'Agrega una ficha para empezar.')}</p></div>
    {/if}
   </div>
  {:else}
   {@render settingsPage()}
  {/if}
 </main>
 {@render dialogs()}
 {#if note||busy}<div class="toast" class:bad role="status"><span class="icon">{@html svg(busy?'refresh':bad?'status':'check')}</span>{note||busy+'…'}</div>{/if}
</div>
{#snippet thumb(image,type,title)}
 <span class="catalog-thumb" class:game-thumb={type==='game'} style:--cover-hue={coverHue(title)}>
  {#if image}<img src={image} alt="" loading="lazy" decoding="async" onerror={()=>brokenCovers[image]=true} onload={event=>{if(event.currentTarget.naturalWidth<32||event.currentTarget.naturalHeight<32)brokenCovers[image]=true;}}>
  {:else}<span class="icon" aria-hidden="true">{@html svg(type)}</span>{#if type==='game'}<small aria-hidden="true">{title}</small>{/if}{/if}
 </span>
{/snippet}
{#snippet settingsPage()}
 <div class="workspace settings-page">
  <div class="intro split"><h1>Configuración</h1><small>Vitrio {db.version||''}</small></div>
  <div class="settings-tabs" role="group" aria-label="Secciones de configuración">
   {#each settingsTabs as [id,label,symbol]}<button class:selected={settingsSection===id} aria-pressed={settingsSection===id} onclick={()=>settingsSection=id}><span class="icon">{@html svg(symbol)}</span>{label}</button>{/each}
  </div>
  <div class="settings-grid">
   {#if settingsSection==='appearance'}
   <section class="panel">
    <div class="panel-head"><span class="tile">{@html svg('palette')}</span><div><h2>Apariencia</h2><p>Elige cómo se ve tu biblioteca.</p></div></div>
    <div class="row"><strong>Tema</strong><div class="segment">{#each [['dark','Oscuro'],['light','Claro'],['system','Sistema']] as [id,label]}<button class:selected={db.settings.theme===id} onclick={()=>setting({theme:id})}>{label}</button>{/each}</div></div>
    <div class="row"><strong>Color de acento</strong><div class="swatches">{#each colors as [id,label,color]}<button style:--sample={color} class:selected={db.settings.accent===id} title={label} aria-label={label} onclick={()=>setting({accent:id})}><i></i></button>{/each}</div></div>
    <div class="row"><strong>Color de fondo</strong><select aria-label="Color de fondo" value={db.settings.surface} onchange={e=>setting({surface:e.currentTarget.value})}><option value="forest">Bosque</option><option value="graphite">Grafito</option><option value="navy">Medianoche</option><option value="stone">Piedra</option><option value="smoke">Humo</option></select></div>
    <div class="row"><strong>Marco de favoritos</strong><select aria-label="Marco de favoritos" value={db.settings.frame} onchange={e=>setting({frame:e.currentTarget.value})}><option value="glow">Resplandor</option><option value="line">Línea</option><option value="double">Doble línea</option><option value="dashed">Punteado</option><option value="none">Sin marco</option></select></div>
    <div class="frame favorite-card"><span class="tile">{@html svg('star')}</span><div><strong>Vista previa</strong><small>Juegos favoritos</small></div></div>
   </section>
   <section class="panel">
    <div class="panel-head"><span class="tile">{@html svg('settings')}</span><div><h2>Pestañas visibles</h2><p>Elige los apartados que aparecen en la barra superior.</p></div></div>
    {#each nav as [id,label]}
     <label class="row tab-choice"><strong>{label}</strong><input type="checkbox" checked={!db.settings.hiddenTabs?.includes(id)} disabled={!!busy}
      onchange={e=>setting({hiddenTabs:e.currentTarget.checked?(db.settings.hiddenTabs||[]).filter(tab=>tab!==id):[...(db.settings.hiddenTabs||[]),id]})}></label>
    {/each}
    {#if db.settings.hiddenTabs?.length}<button class="text" disabled={!!busy} onclick={()=>setting({hiddenTabs:[]})}>Mostrar todas</button>{/if}
   </section>
   {:else if settingsSection==='libraries'}
   <section class="panel">
    <div class="panel-head"><span class="tile">{@html svg('link')}</span><div><h2>Bibliotecas</h2><p>Importa tus listas y tus juegos.</p></div></div>
    {#each [['heronite','Heronite'],['playnite','Playnite']] as [provider,label]}
     <div class="row"><div><strong>{label}</strong><small>{db.gameLibrarySource===provider?'Exportación local vinculada':db[provider]?'Última importación '+date(db[provider].importedAt):'Sin importar'}</small></div>
      <div class="actions">
       <button class="small" disabled={!!busy} onclick={()=>importGames(provider)}>Importar JSON</button>
       {#if db.gameLibrarySource===provider}<button class="text" disabled={!!busy} onclick={disconnectGameLibrary}>Desvincular</button>
       {:else}<button class="text" disabled={!!busy} onclick={()=>importGames(provider,true)}>Vincular JSON local</button>{/if}
      </div>
     </div>
    {/each}
    <p class="muted">En Heronite, usa Library Exporter para exportar toda la biblioteca en JSON. Vincula el archivo de este equipo para actualizar Instalados al volver a exportar en la misma ruta.</p>
    <div class="row"><div><strong>MyAnimeList</strong><small>{db.account?.name||'Cuenta sin conectar'}</small></div>{#if db.account}<button class="small" onclick={()=>sync(true)}>Sincronizar</button>{:else}<button class="small" disabled={!db.configured.malClient||db.settings.offline||!!busy} onclick={connect}>Conectar</button>{/if}</div>
    <div class="actions"><button class="text" onclick={importMal}>Importar XML de anime o manga</button>{#if db.account}<button class="text" onclick={()=>sync(true,true,'manga')}>Sincronizar manga</button><button class="text" onclick={disconnect}>Desconectar</button>{/if}</div>
   </section>
   {:else if settingsSection==='prices'}
    <section class="panel">
     <div class="panel-head"><span class="tile">{@html svg('tag')}</span><div><h2>Precios</h2><p>Moneda preferida para comparar ofertas.</p></div></div>
     <div class="row"><strong>Moneda</strong><select aria-label="Moneda preferida" value={db.settings.currency} onchange={e=>setting({currency:e.currentTarget.value})}>{#each currencies as [code,label]}<option value={code}>{code} · {label}</option>{/each}</select></div>
     <p class="muted">Las conversiones son aproximadas. El importe original sigue visible y la tienda determina el total.</p>
    </section>
   {:else if settingsSection==='apis'}
   <section class="panel">
    <div class="panel-head"><span class="tile">{@html svg('key')}</span><div><h2>APIs y credenciales</h2><p>{db.configured.secure?'Se guardan cifradas en este equipo.':'Cuando el sistema no pueda cifrarlas, se conservan en memoria.'}</p></div></div>
    {#each keys as [key,label,placeholder,url]}
     <div class="key-row"><label for={key}>{label}<small>{db.configured[key]?'Configurada':'Por configurar'}</small></label><input id={key} type="password" autocomplete="off" {placeholder} bind:value={secret[key]}><button class="small" disabled={!secret[key]?.trim()||!!busy} onclick={()=>credential(key)}>Guardar</button>{#if db.configured[key]}<button class="text" onclick={()=>credential(key,true)}>Quitar</button>{:else}<button class="text" onclick={()=>external(url)}>Obtener</button>{/if}</div>
    {/each}
    <p class="muted">Si registraste MyAnimeList como Web, guarda el Client ID y el Client Secret. Copia esta URL de retorno en App Redirect URL <code>{db.redirect||'http://127.0.0.1:34191/callback'}</code></p><p class="muted">TVmaze y SuperDuperBundle funcionan sin clave.</p>
    <p class="muted">IGDB es opcional. Guarda las credenciales de una aplicación de tipo Confidential registrada en Twitch para completar las fichas de juegos.</p>
    <div class="row"><div><strong>Transferir claves a otro equipo</strong><small>Archivo cifrado con contraseña</small></div>
     <div class="actions"><button class="small" disabled={!!busy||!keys.some(([key])=>db.configured[key])} onclick={()=>modal='keys-export'}>Exportar claves</button>
     <button class="small" disabled={!!busy} onclick={()=>modal='keys-import'}>Importar claves</button></div>
    </div>
    <div class="row"><strong>Consultas externas</strong><button class="small" onclick={()=>setting({offline:!db.settings.offline})}>{db.settings.offline?'Desactivadas':'Activadas'}</button></div>
   </section>
   <section class="panel">
    <div class="panel-head"><span class="tile">{@html svg('status')}</span><div><h2>Estado de los servicios</h2><p>Última actividad de cada proveedor.</p></div></div>
    {#each Object.entries(providers) as [id,label]}<div class="service"><span>{label}</span><small>{db.api[id]?.pausedUntil>Date.now()?'En pausa hasta '+date(db.api[id].pausedUntil):date(db.api[id]?.last)}</small></div>{/each}
    <button class="text" onclick={()=>modal='credits'}>Fuentes y atribuciones</button>
   </section>
   {:else}
    <section class="panel">
     <div class="panel-head"><span class="tile">{@html svg('export')}</span><div><h2>Exportación y respaldo</h2><p>Guarda tu colección en JSON o consúltala en HTML.</p></div></div>
     <div class="actions"><button class="primary" onclick={openExport}>Exportar colección</button><button class="secondary" onclick={()=>{collectionCategory='';modal='restore';}}>Restaurar JSON</button></div>
    </section>
    <section class="panel">
     <div class="panel-head"><span class="tile">{@html svg('status')}</span><div><h2>Eliminar datos de una sección</h2><p>Borra las fichas de la categoría elegida de tu biblioteca local.</p></div></div>
     <div class="row">
      <label>Categoría <select aria-label="Categoría a eliminar" bind:value={clearCategory}>{#each nav as [id,label]}<option value={id}>{label}</option>{/each}</select></label>
      <button class="secondary danger" disabled={!!busy} onclick={()=>modal='clear-category'}>Eliminar datos…</button>
     </div>
    </section>
   {/if}
  </div>
 </div>
{/snippet}

{#snippet dialogs()}
 {#if edit||modal}
  <div class="overlay" role="presentation">
   <div class="dialog" role="dialog" aria-modal="true" aria-labelledby="dialog-heading">
    <div class="split"><h2 id="dialog-heading">{edit?(edit.id?'Editar ficha':'Agregar a mi biblioteca'):modal==='export'?'Exportar colección':modal==='restore'?'Restaurar respaldo':modal==='clear-category'?'Eliminar '+nav.find(([id])=>id===clearCategory)?.[1]:modal==='keys-export'?'Exportar claves de API':modal==='keys-import'?'Importar claves de API':modal==='credits'?'Fuentes y atribuciones':modal==='rename'?'Editar lista':'Nueva lista'}</h2><button class="close" aria-label="Cerrar" onclick={close}>×</button></div>
    {#if edit}
     <form onsubmit={e=>{e.preventDefault();save();}}>
      <label>Título<input required maxlength="300" bind:value={edit.title} readonly={['playnite','heronite'].includes(edit.provider)}></label>
      <div class="input-group"><label>Año<input type="number" min="0" max="3000" bind:value={edit.year}></label><label>Estado<select bind:value={edit.status}>{#each stateOptions(edit.type) as [id,label]}<option value={id}>{label}</option>{/each}</select></label><label>Calificación<input type="number" min="0" max="10" bind:value={edit.score}></label></div>
      {#if edit.description}<p class="muted description">{edit.description}</p>{/if}
      {#if edit.type==='anime'}<label>Episodios vistos {edit.total?'de '+edit.total:''}<input type="number" min="0" max={edit.total||50000} bind:value={edit.watched}></label>{/if}
      {#if edit.type==='manga'}
       <div class="actions">
        <label>Capítulos leídos {edit.totalChapters?'de '+edit.totalChapters:''}<input type="number" min="0" max={Math.max(edit.totalChapters||0,edit.chaptersRead||0)||100000} bind:value={edit.chaptersRead}></label>
        <label>Volúmenes leídos {edit.totalVolumes?'de '+edit.totalVolumes:''}<input type="number" min="0" max={Math.max(edit.totalVolumes||0,edit.volumesRead||0)||100000} bind:value={edit.volumesRead}></label>
       </div>
      {/if}
      {#if edit.type==='book'}
       <label>Autoría<input maxlength="400" value={edit.authors.join(', ')} onchange={e=>edit.authors=e.currentTarget.value.split(',').map(author=>author.trim()).filter(Boolean)}></label>
       <div class="input-group"><label>ISBN<input maxlength="20" bind:value={edit.isbn}></label><label>Editorial<input maxlength="160" bind:value={edit.publisher}></label><label>Idioma<input maxlength="50" bind:value={edit.language}></label></div>
       {#if edit.workId&&!edit.id}
        <button class="small" type="button" disabled={!!busy} onclick={readEditions}>Buscar ediciones</button>
        {#if bookEditions}<div class="picker-list">{#each bookEditions as edition (edition.externalId)}
         <div class="row"><div class="catalog-match">{@render thumb(displayPoster(edition.poster),'book',edition.title)}
          <div><strong>{edition.title}</strong><small>{[edition.publisher,edition.year,edition.language,edition.isbn].filter(Boolean).join(' · ')}</small></div></div>
          <button class="small" type="button" onclick={()=>chooseEdition(edition)}>Elegir</button></div>
        {:else}<p>Sin ediciones disponibles. Puedes completar la ficha a mano.</p>{/each}</div>{/if}
       {/if}
       <div class="actions"><label>Páginas leídas<input type="number" min="0" max={edit.totalPages||100000} bind:value={edit.pagesRead}></label><label>Total de páginas<input type="number" min="0" max="100000" bind:value={edit.totalPages}></label>
        {#if edit.totalPages}<label>Avance<output>{Math.round((edit.pagesRead||0)/edit.totalPages*100)} %</output></label>{/if}
       </div>
      {/if}
      {#if edit.type==='series'}
       {#if !catalogSeries(edit)}
        <button class="small" type="button" aria-expanded={configuringSeasons} onclick={configureSeasons}>Configurar temporadas</button>
        {#if configuringSeasons}
         <label>Número de temporadas<input type="number" min="1" max="150" bind:value={manualCount}></label>
         {#if Number.isInteger(manualCount)&&manualCount>=1&&manualCount<=150}
          <div class="manual-season-fields">
           {#each Array.from({length:manualCount},(_,i)=>i+1) as number}<label>Episodios de la temporada {number}<input type="number" min="1" max="5000" bind:value={manualDraft[number]}></label>{/each}
          </div>
          <button class="small" type="button" onclick={saveSeasons}>Aplicar temporadas</button>
         {/if}
        {/if}
       {/if}
       {#if seriesError}<p class="muted" role="status">{seriesError} {#if catalogSeries(edit)}<button class="text" type="button" onclick={loadSeries}>Reintentar</button>{/if}</p>{/if}
       {#if seasonOptions.length}
        <div class="actions">
         <label>Temporada<select aria-label="Temporada" value={season} disabled={!!busy} onchange={e=>selectSeason(Number(e.currentTarget.value))}>
          {#each seasonOptions as option (option.number)}<option value={option.number}>Temporada {option.number}</option>{/each}
         </select></label>
         <label>Episodio<select aria-label="Episodio" bind:value={episodeChoice} disabled={seriesLoading||!episodes?.length||!!busy}>
          <option value={0}>Seleccionar</option>
          {#each episodes||[] as ep (ep.number)}<option value={ep.number}>{ep.number}{ep.title?' · '+ep.title:''}{isWatched(edit,season,ep.number)?' · Visto':''}</option>{/each}
         </select></label>
        </div>
        {#if seriesLoading}<p class="muted" role="status">Cargando episodios…</p>
        {:else if episodes&&!episodes.length}<p class="muted">Esta temporada aún tiene episodios sin publicar o sin registrar.</p>{/if}
        <div class="actions episode-actions">
         <button class="small" type="button" disabled={!episodeChoice||seriesLoading||!!busy} onclick={()=>markSeries(false)}>Marcar hasta aquí</button>
         <button class="small" type="button" disabled={!episodeChoice||seriesLoading||!!busy} onclick={()=>markSeries(true)}>{episodeChoice&&isWatched(edit,season,episodeChoice)?'Desmarcar solo este episodio':'Marcar solo este episodio'}</button>
        </div>
       {:else if seriesLoading}<p class="muted" role="status">Cargando temporadas…</p>
       {:else if !seriesError}<p class="muted">{catalogSeries(edit)?'El catálogo no tiene temporadas disponibles.':'Configura las temporadas para registrar episodios.'}</p>{/if}
       <div class="input-group series-progress" aria-live="polite">
        <label>Episodios vistos en la temporada {season||'seleccionada'}<output>{progress.counts[season]||0}</output></label>
        <label>Episodios vistos en toda la serie<output>{progress.total}</output></label>
        {#if progress.lastSeason&&progress.lastSeason!==season}<label>Última temporada vista · T{progress.lastSeason}<output>{progress.counts[progress.lastSeason]} episodios</output></label>{/if}
       </div>
      {/if}
      {#if edit.type==='game'}
       {@const info=edit.gameInfo}
       {@const platforms=info?.platforms?.length?info.platforms:[...new Set((edit.copies||[]).flatMap(copy=>copy.platforms))]}
       <div class="game-metadata">
        {@render thumb(posterSrc(edit),'game',edit.title)}
        <dl>
         {#if info?.name&&info.name!==edit.title}<div><dt>Título en el catálogo</dt><dd>{info.name}</dd></div>{/if}
         {#if info?.edition}<div><dt>Edición</dt><dd>{info.edition}</dd></div>{/if}
         <div><dt>Lanzamiento</dt><dd>{info?.date||edit.year||'Sin fecha registrada'}</dd></div>
         {#if platforms.length}<div><dt>Plataformas</dt><dd>{platforms.join(', ')}</dd></div>{/if}
         {#if info?.genres?.length}<div><dt>Géneros</dt><dd>{info.genres.join(', ')}</dd></div>{/if}
         {#if info?.developers?.length}<div><dt>Desarrollo</dt><dd>{info.developers.join(', ')}</dd></div>{/if}
         {#if info?.publishers?.length}<div><dt>Edición comercial</dt><dd>{info.publishers.join(', ')}</dd></div>{/if}
         {#if edit.steamId}<div><dt>Steam App ID</dt><dd>{edit.steamId}</dd></div>{/if}
        </dl>
       </div>
       {#if info?.summary&&info.summary!==edit.description}<p class="muted description">{info.summary}</p>{/if}
       {#if info}<button class="text" type="button" onclick={()=>external('https://www.igdb.com/search?type=1&q='+encodeURIComponent(info.name||edit.title))}>Fuente · IGDB ↗</button>{/if}
       {#if edit.id}
        <button class="small" type="button" disabled={!!busy} onclick={()=>db.configured.igdbClient&&db.configured.igdbSecret?readGameDetails():(close(),openSettings('apis'))}>{db.configured.igdbClient&&db.configured.igdbSecret?'Buscar en IGDB':'Configurar IGDB (opcional)'}</button>
        {#if gameMatches}<div class="picker-list">{#each gameMatches as game (game.id)}
         <div class="row"><div class="catalog-match">{@render thumb(displayPoster(game.poster),'game',game.name)}<div><strong>{game.name}</strong><small>{[game.edition,game.date,game.platforms.join(', ')].filter(Boolean).join(' · ')}</small></div></div>
          <button class="small" type="button" onclick={()=>{edit.gameInfo=game;gameMatches=null;}}>Elegir edición</button></div>
        {:else}<p>No encontramos una coincidencia en IGDB.</p>{/each}</div>{/if}
       {/if}
      {/if}
      {#if edit.copies?.length}<h3 class="copies-title">Copias en tu biblioteca</h3>{/if}
      {#if edit.copies?.length}<div class="copies">{#each edit.copies as copy}<div><strong>{copy.source}</strong><small>{copy.missing?'Ausente en la última importación':copy.installed?'Instalado en este equipo':copy.platforms.join(' · ')||'Plataforma sin registrar'}</small>
      </div>{/each}</div>{/if}
      {#if edit.type==='game'}
       <div class="actions"><button type="button" class="small" onclick={()=>{const title=edit.title,id=edit.steamId;close();clearSearch();query=title;remote(undefined,id);}}>Comparar precios de este juego</button></div>
      {/if}
      <label>Notas<textarea rows="2" maxlength="4000" bind:value={edit.notes}></textarea></label>
      <div class="actions"><button type="button" class="small" onclick={()=>run('Cargando portada',async()=>{const poster=await call('poster-pick');if(poster&&edit)edit.poster=poster;})}>Elegir portada local</button>{#if edit.poster}<button class="text" type="button" onclick={()=>edit.poster=''}>Quitar portada</button>{/if}</div>
      {#if edit.id&&db.lists.length&&listType(edit.type)}<fieldset><legend>Listas</legend>{#each db.lists as list}<label class="check"><input type="checkbox" checked={list.items.includes(edit.id)} onchange={()=>listToggle(list)}>{list.name}</label>{/each}</fieldset>{/if}
      <div class="dialog-actions">{#if edit.id}<button class="text danger" type="button" onclick={remove}>Quitar ficha</button>{/if}<button class="primary" type="submit" disabled={!edit.title.trim()||!!busy}>Guardar ficha</button></div>
     </form>
    {:else if modal==='export'}
     <p>Elige qué quieres llevar a un respaldo JSON o mostrar en un catálogo HTML.</p>
     <label>Categoría<select bind:value={collectionCategory} onchange={()=>exportList=''}><option value="">Todas las categorías</option>{#each nav as [id,label]}<option value={id}>{label}</option>{/each}</select></label>
     <fieldset><legend>Catálogo HTML</legend>
      {#if exportLists.length}<label>Lista<select bind:value={exportList}><option value="">Todas las listas</option>{#each exportLists as list}<option value={list.id}>{list.name}</option>{/each}</select></label>{/if}
      <label class="check"><input type="checkbox" bind:checked={covers}>Incluir portadas guardadas en este equipo</label>
      <label class="check"><input type="checkbox" bind:checked={onlineCovers}>Mostrar portadas en línea cuando falte una local</label>
      {#if onlineCovers}<p class="muted">Las portadas en línea necesitan internet al abrir el catálogo.</p>{/if}
     </fieldset>
     <div class="dialog-actions"><button class="secondary" disabled={!!busy} onclick={()=>exportFile('json')}>Exportar JSON</button><button class="primary" disabled={!!busy} onclick={()=>exportFile('html')}>Exportar HTML</button></div>
    {:else if modal==='restore'}
     <p>El respaldo se combina con tu biblioteca actual. Al elegir una categoría, solo se restauran sus fichas y sus listas.</p>
     <label>Categoría a restaurar<select bind:value={collectionCategory}><option value="">Lo que incluya el archivo</option>{#each nav as [id,label]}<option value={id}>{label}</option>{/each}</select></label>
     <div class="dialog-actions"><button class="primary" disabled={!!busy} onclick={restoreBackup}>Elegir archivo JSON</button></div>
    {:else if modal==='clear-category'}
     <p>Se eliminarán las fichas de {nav.find(([id])=>id===clearCategory)?.[1]}, su progreso y sus referencias en listas. Las listas que queden vacías por este cambio también se eliminarán.</p>
     {#if clearCategory==='game'}<p>Se desvinculará el JSON de videojuegos. Tu biblioteca en el launcher se conserva.</p>{/if}
     {#if malType(clearCategory)}<p>La lista en MyAnimeList se conserva. Si vuelves a sincronizar, tus títulos pueden reaparecer.</p>{/if}
     <div class="dialog-actions"><button class="secondary" onclick={close}>Cancelar</button><button class="secondary danger" disabled={!!busy} onclick={eraseCategory}>Confirmar eliminación</button></div>
    {:else if modal==='keys-export'||modal==='keys-import'}
     {@const exporting=modal==='keys-export'}
     <p>{exporting?'Crea una contraseña de al menos 12 caracteres. La necesitarás para abrir el archivo en el otro equipo.':'Introduce la contraseña del archivo. Se actualizarán las claves incluidas en el respaldo y se conservarán las demás.'}</p>
     <p>MyAnimeList requiere autorizar la cuenta por separado en el equipo nuevo.</p>
     <form onsubmit={e=>{e.preventDefault();transferKeys();}}>
      <label>Contraseña del archivo<input type="password" required minlength="12" maxlength="256" autocomplete={exporting?'new-password':'current-password'} bind:value={backupPassword}></label>
      {#if exporting}<label>Confirmar contraseña<input type="password" required minlength="12" maxlength="256" autocomplete="new-password" bind:value={confirmBackupPassword}></label>{/if}
      <div class="dialog-actions"><button class="primary" type="submit" disabled={!!busy||backupPassword.trim().length<12||(exporting&&!confirmBackupPassword)}>{exporting?'Guardar archivo cifrado':'Elegir archivo e importar'}</button></div>
     </form>
    {:else if modal==='credits'}
     <p>Vitrio usa la API de TMDB. TMDB no respalda ni certifica esta aplicación.</p>
     {#each [['TMDB','https://www.themoviedb.org'],['MyAnimeList','https://myanimelist.net'],['TVmaze · CC BY-SA','https://www.tvmaze.com/api'],['OMDb · CC BY-NC','https://www.omdbapi.com'],['SuperDuperBundle','https://superduperbundle.com/tools/api/'],['IGDB','https://www.igdb.com'],['Open Library','https://openlibrary.org']] as [label,url]}<button class="text" onclick={()=>external(url)}>{label} ↗</button>{/each}
    {:else}
     <form onsubmit={e=>{e.preventDefault();listSave();}}><label>Nombre<input maxlength="90" required bind:value={listName}></label><div class="dialog-actions">{#if modal==='rename'}<button type="button" class="text danger" onclick={()=>{if(window.confirm('¿Eliminar la lista? Tus fichas se conservan.'))listSave(true);}}>Eliminar lista</button>{/if}<button class="primary" type="submit">Guardar lista</button></div></form>
    {/if}
   </div>
  </div>
 {/if}
{/snippet}

<style>
 .series-progress output {
  color: var(--fg);
  font-size: 1.125rem;
  font-weight: 700;
 }
</style>
