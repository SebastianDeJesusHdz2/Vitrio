<script>
 import {onMount,tick} from 'svelte';
 import {icons} from './icons.js';
 import art from './demo-art.png';
 import {convertOffer} from './currency.mjs';
 import {markThrough,seriesProgress} from './series-progress.mjs';
 const nav=[['game','Videojuegos','Tu colección y precios de juegos.'],['anime','Anime','Tu lista, tus episodios y calificaciones.'],['movie','Cine','Tus películas vistas, pendientes y listas.'],['series','Series','Tu progreso por temporada.']];
 const states={pending:'Pendiente',watching:'En curso',finished:'Terminada',on_hold:'En pausa',dropped:'Abandonada'};
 const providers={mal:'MyAnimeList',tmdb:'TMDB',omdb:'OMDb',tvmaze:'TVmaze',prices:'SuperDuperBundle',cheapshark:'CheapShark',exchange:'Frankfurter'};
 const keys=[['malClient','MyAnimeList · ID de cliente','Client ID','https://myanimelist.net/apiconfig'],['malSecret','MyAnimeList · Secreto de cliente','Client Secret','https://myanimelist.net/apiconfig'],['tmdb','TMDB','Token de lectura','https://www.themoviedb.org/settings/api'],['omdb','OMDb','Clave de OMDb','https://www.omdbapi.com/apikey.aspx']];
 const colors=[['mint','Menta','#a4ebbc'],['orchid','Orquídea','#c5afff'],['amber','Ámbar','#f0c77a'],['ocean','Océano','#8acff1'],['rose','Rosa arcilla','#f0aeb1'],['slate','Azul tinta','#aabefb'],['coral','Coral','#ffa88a'],['lime','Lima','#cee78b'],['teal','Turquesa','#77e2d6'],['ruby','Rubí','#fb9fb3']];
 const settingsTabs=[['appearance','Apariencia','palette'],['libraries','Bibliotecas','link'],['prices','Precios','tag'],['apis','APIs','key'],['collection','Exportación y respaldo','export']];
 const currencies=[['MXN','Peso mexicano'],['USD','Dólar estadounidense'],['EUR','Euro']];
 let db=$state({items:[],lists:[],settings:{theme:'dark',accent:'mint',frame:'glow',currency:'MXN'},configured:{},conflicts:[],api:{}});
 let page=$state('game'),query=$state(''),filter=$state(''),listId=$state('');
 let shop=$state(''), settingsSection=$state('appearance'), exchange=$state(null);
 let result=$state(null),offerIndex=$state(0),edit=$state(null),season=$state(1),episodes=$state(null);
 const progress=$derived(seriesProgress(edit));
 let learnedCovers=$state({}), brokenCovers=$state({});
 const requestedCovers=new Set();
 let modal=$state(''),listName=$state(''),exportList=$state(''),covers=$state(false);
 let busy=$state(''),note=$state(''),bad=$state(false),secret=$state({});
 let timer, request=0, loaded=0;
 const section=$derived(nav.find(([id])=>id===page));
 const items=$derived(db.items.filter(item=>item.type===page));
 const shops=$derived([...new Set(['Steam','Epic Games','GOG','Xbox','itch.io',...items.flatMap(x=>x.copies.map(c=>c.source))])].filter(Boolean));
 const shown=$derived(items.filter(x=>x.title.toLowerCase().includes(query.trim().toLowerCase()) &&
  (!filter||(page==='game'?(filter==='favorites'?x.favorite:x.copies.some(c=>c.installed&&!c.missing&&(!shop||c.source===shop))):x.status===filter)) &&
  (!shop||page!=='game'||x.copies.some(c=>c.source===shop&&!c.missing)) &&
  (!listId||db.lists.find(l=>l.id===listId)?.items.includes(x.id))));
 const date=stamp=>stamp?new Date(stamp).toLocaleString('es-MX',{dateStyle:'short',timeStyle:'short'}):'Sin actividad';
 const svg=name=>icons[name]||icons.spark;
 const artStyle=index=>'background-image:url('+art+');background-position:'+((index%4)*100/3)+'% '+(index>=4?100:0)+'%';
 const money=(value,unit='USD')=>new Intl.NumberFormat('es-MX',{style:'currency',currency:/^[A-Z]{3}$/.test(unit)?unit:'USD',currencyDisplay:'code'}).format(Number(value));
 const posterUrl=value=>value&&/^[a-f0-9]{32}-\d+-\d+\.jpg$/i.test(value)?'vitrio://app/covers/'+value:value;
 const posterSrc=item=>{
  const personal=item.poster&&(!db.settings.offline||item.poster.startsWith('data:'))?item.poster:'';
  return [personal,...item.copies.filter(copy=>!copy.missing).map(copy=>copy.cover),learnedCovers[item.id]]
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
 const launchable=copy=>db.localPlayniteId&&copy.id.startsWith(db.localPlayniteId+'/')&&copy.installed&&!copy.missing;
 async function call(name,input){
  if(!window.vitrio) throw Error('Abre Vitrio desde la aplicación de escritorio.');
  const response=await window.vitrio.call(name,input);
  if(!response.ok) throw Error(response.error);
  return response.data;
 }
 async function load(){const serial=++loaded;const next=await call('snapshot');if(serial===loaded)db=next;}
 function toast(text,error=false){clearTimeout(timer);note=text;bad=error;timer=setTimeout(()=>note='',5000);}
 async function run(label,action,quiet=false){if(busy)return;busy=label;try{await action();}catch(e){if(!quiet)toast(e.message,true);}finally{busy='';}}
 function clearSearch(){result=null;offerIndex=0;request++;}
 function navigate(next){page=next;query='';filter='';shop='';listId='';clearSearch();document.querySelector('main')?.scrollTo(0,0);if(next==='anime'&&db.account&&!db.settings.offline)sync(false);}
 function openSettings(tab='appearance'){settingsSection=tab;navigate('settings');}
 function close(){edit=null;modal='';}
 onMount(()=>{
  load().then(async()=>{
   if(!db.capture)return;
   const sample=new Image();
   sample.src=art;
   await sample.decode();
   for(const [view,name] of [['anime','anime'],['settings','configuracion'],['game','videojuegos']]){
    navigate(view);await tick();await new Promise(r=>setTimeout(r,850));await call('capture',name);
   }
   await call('capture-exit');
  }).catch(e=>{console.error(e);toast(e.message,true);});
  return window.vitrio?.onLibraryChange(()=>load().catch(e=>toast(e.message,true)));
 });
 function setting(values){run('Guardando',async()=>{await call('settings-save',values);await load();if(values.currency&&result?.provider==='prices')void updateExchange(result.data);});}
 function open(value={}){edit={type:page,title:query.trim(),status:'pending',year:0,score:0,episodes:[],episodeCounts:{},...value};season=value.type==='series'?seriesProgress(value).lastSeason||1:1;episodes=null;}
 function save(){run('Guardando',async()=>{
  const draft=$state.snapshot(edit);
  const saved=await call('item-save',draft);
  const exists=db.items.some(item=>item.id===saved.id);
  db.items=exists?db.items.map(item=>item.id===saved.id?saved:item):[saved,...db.items];
  if(saved.type==='movie'&&!exists&&page==='movie'){
   query='';filter='';listId='';clearSearch();
  }
  close();toast('Ficha guardada');await load();
  if(saved.provider==='mal'&&db.account&&!db.settings.offline)setTimeout(()=>sync(false,false),350);
 });}
 function fav(item){run('Guardando',async()=>{await call('favorite-set',{id:item.id,value:!item.favorite});await load();});}
 async function updateExchange(games){
  if(!games.some(game=>game.offers.some(offer=>offer.currency!==db.settings.currency)))return;
  try{exchange=await call('exchange-rates');}catch{/* Las ofertas siguen disponibles en su moneda original. */}
 }
 function remove(){if(edit?.id&&window.confirm('¿Quitar esta ficha de Vitrio y sus listas?'))run('Quitando',async()=>{await call('item-delete',edit.id);close();await load();});}
 function sync(force,noisy=force){run('Sincronizando',async()=>{try{const r=await call('mal-sync',{force});if(noisy)toast(r.unchanged?'Sincronización reciente.':r.count+' títulos leídos · '+r.pushed+' cambios enviados');}finally{await load();}},!noisy);}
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
   if(turn===request)result={...response,provider:provider||(type==='anime'?'mal':'tmdb')};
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
 function importFile(kind,watch=false){run('Importando',async()=>{const r=await call(kind,{watch,auto:watch});if(r===null)return;await load();toast(watch?'Playnite conectado.':r.unchanged?'Archivo ya importado.':kind==='playnite-import'?r.count+' copias leídas.':kind==='mal-xml'?r+' títulos importados.':r.items+' títulos restaurados.');});}
 function disconnectPlaynite(){run('Desconectando Playnite',async()=>{await call('playnite-stop');await load();toast('Playnite desconectado. Tus juegos importados siguen en Vitrio.');});}
 function exportFile(format){run('Exportando',async()=>{if(await call('export',{format,listId:exportList,posters:covers})){close();toast('Colección guardada');}});}
 function external(url){call('open-external',url).catch(e=>toast(e.message,true));}
 function credential(key,forget=false){run('Guardando credencial',async()=>{await call('secret-save',{name:key,value:forget?'':secret[key]});secret[key]='';await load();toast('Credenciales actualizadas');});}
 function connect(){run('Esperando autorización',async()=>{await call('authorize');await load();toast('Cuenta conectada. Ya puedes sincronizar.');});}
 function disconnect(){run('Desconectando',async()=>{await call('disconnect');await load();});}
 function listToggle(list){const id=edit.id;run('Guardando lista',async()=>{await call('list-save',{...list,items:list.items.includes(id)?list.items.filter(x=>x!==id):[...list.items,id]});await load();});}
 function editList(){listName=db.lists.find(l=>l.id===listId)?.name||'';modal=listId?'rename':'list';}
 function listSave(remove=false){run('Guardando lista',async()=>{const old=db.lists.find(l=>l.id===listId);if(remove){await call('list-delete',old.id);listId='';}else{const next=await call('list-save',{...(modal==='rename'?old:{}),name:listName});listId=next.id;}close();await load();});}
 function openExport(){exportList='';modal='export';}
 const savedCatalogItem=item=>db.items.find(x=>x.provider===item.provider&&x.externalId===item.externalId&&x.type===item.type);
 function loadEpisodes(){if(!edit?.id)return;run('Buscando episodios',async()=>{const current=season, ficha=edit;const response=await call('episodes',{id:ficha.id,season:current});if(edit===ficha&&current===season)episodes=response.data.filter(ep=>Number.isInteger(ep.number)&&ep.number>0);});}
</script>

<svelte:window onkeydown={event=>{if(event.key==='Escape')close();}}/>
<div class="shell" data-theme={db.settings.theme} data-accent={db.settings.accent} data-frame={db.settings.frame} data-surface={db.settings.surface}>
 <header class="topbar">
  <button class="brand" onclick={()=>navigate('game')}><span class="mark"><i></i><i></i><i></i></span><span>Vitrio</span></button>
  <nav aria-label="Apartados">
   {#each nav as [id,label]}<button class:active={page===id} aria-current={page===id?'page':undefined} onclick={()=>navigate(id)}><span class="icon">{@html svg(id)}</span>{label}</button>{/each}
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
      {#if page!=='anime'}<button class="secondary" onclick={()=>page==='game'?openSettings('libraries'):open()}><span class="icon">{@html svg(page==='game'?'link':'plus')}</span>{page==='game'?'Playnite':'Agregar título'}</button>{/if}
      {#if page==='anime'}<button class="secondary" onclick={()=>db.account?sync(true):openSettings('libraries')}>{db.account?'Sincronizar':'MyAnimeList'}</button>{/if}
     </div>
    </section>
    <form class="search" onsubmit={e=>{e.preventDefault();remote();}}><label><span class="icon">{@html svg('search')}</span><input aria-label="Buscar por título" placeholder={page==='game'?'Buscar un juego en tu biblioteca…':'Buscar por título…'} bind:value={query} oninput={clearSearch}></label>
     <button class="secondary" type="submit" disabled={query.trim().length<2||!!busy}><span class="icon">{@html svg(page==='game'?'tag':'search')}</span>{page==='game'?'Comparar precios':page==='anime'?'Buscar en MyAnimeList':'Buscar en catálogo'}</button></form>
    {#if page==='anime'&&!db.configured.malClient}<p class="muted">Para buscar en MyAnimeList, guarda tu Client ID en <button class="text" onclick={()=>openSettings('apis')}>Configuración → APIs</button>.</p>{/if}
    <div class="filters">
     <button class:selected={!filter} onclick={()=>filter=''}>Todos</button>
     {#if page==='game'}
      <button class:selected={filter==='favorites'} onclick={()=>filter='favorites'}><span class="icon">{@html svg('star')}</span>Favoritos</button>
      <button class:selected={filter==='installed'} onclick={()=>filter='installed'}>Instalados</button>
      <select class="store-filter" aria-label="Tienda" bind:value={shop}><option value="">Todas las tiendas</option>{#each shops as name}<option value={name}>{name}</option>{/each}</select>
     {:else}{#each Object.entries(states).slice(0,page==='anime'?5:3) as [id,label]}<button class:selected={filter===id} onclick={()=>filter=id}>{label}</button>{/each}{/if}
     {#if ['movie','series'].includes(page)}<select aria-label="Filtrar por lista" bind:value={listId}><option value="">Todas las listas</option>{#each db.lists as list}<option value={list.id}>{list.name}</option>{/each}</select><button onclick={()=>{listName='';modal='list';}}>+ Nueva lista</button>{#if listId}<button onclick={editList}>Editar lista</button>{/if}{/if}
    </div>
    {#if ['movie','series'].includes(page)&&query.trim().length>1}<div class="actions"><button class="text" onclick={()=>remote(page==='movie'?'omdb':'tvmaze')}>Buscar en {page==='movie'?'OMDb':'TVmaze'}</button><button class="text" onclick={()=>open()}>Crear ficha manual</button></div>{/if}
    {#if page==='anime'&&db.queued}<p class="muted">{db.queued} cambios pendientes de sincronizar</p>{/if}
    {#if page==='anime'&&db.conflicts.length}
     <section class="panel"><h2>Conflictos de sincronización</h2>{#each db.conflicts as conflict}<div class="row"><strong>{db.items.find(x=>x.id===conflict.id)?.title}</strong>{#each [['local','Conservar Vitrio'],['remote','Usar MyAnimeList']] as [choice,label]}<button class="small" onclick={()=>run('Resolviendo',async()=>{await call('conflict-resolve',{id:conflict.id,choice});await load();})}>{label}</button>{/each}</div>{/each}</section>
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
       {#if result.data.length>1}<select aria-label="Elegir juego" value={offerIndex} onchange={e=>selectOffer(Number(e.currentTarget.value))}>{#each result.data as record,index}<option value={index}>{record.name}</option>{/each}</select>{/if}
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
       <div class="row"><div><strong>{item.title}</strong><small>{item.year||'Año sin registrar'}</small></div><button class="small" disabled={!!saved&&page!=='anime'} onclick={()=>open(saved||item)}>{saved?(page==='anime'?'Editar progreso':'En tu biblioteca'):'Agregar'}</button></div>
      {:else}<p>Sin coincidencias.</p>{/each}
     {/if}
     </section>
    {/if}
    <div class="split library-title"><div><h2>{filter==='installed'?'Instalados':filter==='favorites'?'Favoritos':'Mi biblioteca'}</h2><p>{shown.length} {shown.length===1?'título':'títulos'}{filter==='installed'?' · Según la última exportación de Playnite':''}</p></div>{#if page==='game'&&db.playnite}<small>Importación {date(db.playnite.importedAt)}</small>{/if}</div>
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
        {#if page==='game'&&item.copies.some(copy=>copy.installed&&!copy.missing)}<small class="installed-badge">Instalado</small>{/if}
       </div>
       <div class="card-text"><h3>{item.title}</h3><p>{page==='game'?[...new Set(item.copies.filter(c=>!c.missing).map(c=>c.source))].join(' · ')||'Sin copia activa':states[item.status]}{item.year?' · '+item.year:''}</p></div>
      </button>
      {#if page==='game'}<button class="star" class:marked={item.favorite} aria-label={(item.favorite?'Quitar favorito ':'Marcar favorito ')+item.title} aria-pressed={item.favorite} onclick={()=>fav(item)}>{@html svg('star')}</button>{/if}
     </article>{/each}</div>
    {:else}
     <div class="empty"><span class="empty-icon">{@html svg(query?'search':page)}</span><h3>{query?'Sin coincidencias en tu biblioteca':'Aún no hay títulos aquí'}</h3><p>{page==='anime'?'Busca un anime en MyAnimeList para agregarlo.':query?(page==='game'?'Compara precios para buscarlo fuera de tu colección.':'Busca en un catálogo o crea una ficha manual.'):(page==='game'?'Importa un archivo de Playnite para ver tus juegos.':'Agrega una ficha para empezar.')}</p></div>
    {/if}
   </div>
  {:else}
   {@render settingsPage()}
  {/if}
 </main>
 {@render dialogs()}
 {#if note||busy}<div class="toast" class:bad role="status"><span class="icon">{@html svg(busy?'refresh':bad?'status':'check')}</span>{note||busy+'…'}</div>{/if}
</div>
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
    <div class="row"><strong>Color de fondo</strong><select aria-label="Color de fondo" value={db.settings.surface} onchange={e=>setting({surface:e.currentTarget.value})}><option value="forest">Bosque</option><option value="graphite">Grafito</option><option value="navy">Medianoche</option></select></div>
    <div class="row"><strong>Marco de favoritos</strong><select aria-label="Marco de favoritos" value={db.settings.frame} onchange={e=>setting({frame:e.currentTarget.value})}><option value="glow">Resplandor</option><option value="line">Línea</option><option value="double">Doble línea</option><option value="dashed">Punteado</option><option value="none">Sin marco</option></select></div>
    <div class="frame favorite-card"><span class="tile">{@html svg('star')}</span><div><strong>Vista previa</strong><small>Juegos favoritos</small></div></div>
   </section>
   {:else if settingsSection==='libraries'}
   <section class="panel">
    <div class="panel-head"><span class="tile">{@html svg('link')}</span><div><h2>Bibliotecas</h2><p>Importa tus listas y tus juegos.</p></div></div>
    <div class="row"><div><strong>Playnite</strong><small>{db.watchedFile?'Conectado':'Desconectado'}{db.playnite?' · '+date(db.playnite.importedAt):''}</small></div>
     {#if db.watchedFile}<button class="small" disabled={!!busy} onclick={disconnectPlaynite}>Desconectar Playnite</button>
     {:else}<button class="small" disabled={!!busy} onclick={()=>importFile('playnite-import',true)}>Conectar Playnite</button>{/if}
    </div>
    <div class="actions"><button class="text" disabled={!!busy} onclick={()=>importFile('playnite-import')}>Importar archivo</button></div>
    <p class="muted">El puente lee archivos locales. Se puede dejar conectado y conserva las portadas para verlas sin internet.</p>
    <div class="row"><div><strong>MyAnimeList</strong><small>{db.account?.name||'Cuenta sin conectar'}</small></div>{#if db.account}<button class="small" onclick={()=>sync(true)}>Sincronizar</button>{:else}<button class="small" disabled={!db.configured.malClient||db.settings.offline||!!busy} onclick={connect}>Conectar</button>{/if}</div>
    <div class="actions"><button class="text" onclick={()=>importFile('mal-xml')}>Importar XML</button>{#if db.account}<button class="text" onclick={disconnect}>Desconectar</button>{/if}</div>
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
     <div class="actions"><button class="primary" onclick={openExport}>Exportar colección</button><button class="secondary" onclick={()=>importFile('backup-import')}>Restaurar JSON</button></div>
    </section>
   {/if}
  </div>
 </div>
{/snippet}

{#snippet dialogs()}
 {#if edit||modal}
  <div class="overlay" role="presentation">
   <div class="dialog" role="dialog" aria-modal="true" aria-label={edit?'Ficha':modal==='export'?'Exportar colección':'Vitrio'}>
    <div class="split"><h2>{edit?(edit.id?'Editar ficha':'Agregar a mi biblioteca'):modal==='export'?'Exportar colección':modal==='credits'?'Fuentes y atribuciones':modal==='rename'?'Editar lista':'Nueva lista'}</h2><button class="close" aria-label="Cerrar" onclick={close}>×</button></div>
    {#if edit}
     <form onsubmit={e=>{e.preventDefault();save();}}>
      <label>Título<input required maxlength="300" bind:value={edit.title} readonly={edit.provider==='playnite'}></label>
      <div class="input-group"><label>Año<input type="number" min="0" max="3000" bind:value={edit.year}></label><label>Estado<select bind:value={edit.status}>{#each Object.entries(states).slice(0,edit.type==='anime'?5:3) as [id,label]}<option value={id}>{label}</option>{/each}</select></label><label>Calificación<input type="number" min="0" max="10" bind:value={edit.score}></label></div>
      {#if edit.description}<p class="muted description">{edit.description}</p>{/if}
      {#if edit.type==='anime'}<label>Episodios vistos {edit.total?'de '+edit.total:''}<input type="number" min="0" max={edit.total||50000} bind:value={edit.watched}></label>{/if}
      {#if edit.type==='series'}
       <div class="actions"><label>Temporada<input type="number" min="1" max="150" bind:value={season} oninput={()=>episodes=null}></label><label>Último episodio visto<input type="number" min="0" max="50000" value={edit.episodeCounts[season]||0} onchange={e=>markThrough(edit,season,e.currentTarget.valueAsNumber)}></label>{#if edit.id&&['tmdb','tvmaze'].includes(edit.provider)}<button class="small" type="button" disabled={!season||season<1||season>150||!!busy} onclick={loadEpisodes}>Ver episodios</button>{/if}</div>
       <div class="input-group series-progress" aria-live="polite">
        <label>Episodios vistos en la temporada {season||'seleccionada'}<output>{progress.counts[season]||0}</output></label>
        <label>Episodios vistos en toda la serie<output>{progress.total}</output></label>
        {#if progress.lastSeason&&progress.lastSeason!==season}<label>Última temporada vista · T{progress.lastSeason}<output>{progress.counts[progress.lastSeason]} episodios</output></label>{/if}
       </div>
       {#if episodes}<div class="episodes">{#each episodes as ep}
        {@const watched=ep.number<=(edit.episodeCounts[season]||0)||edit.episodes.includes(season+'.'+ep.number)}
        <div class="row"><div><strong>{ep.number}. {ep.title}</strong>{#if watched}<small>Visto</small>{/if}</div><button class="small" type="button" aria-label={'Marcar hasta el episodio '+ep.number} onclick={()=>markThrough(edit,season,ep.number)}>Marcar hasta aquí</button></div>
       {:else}<p>Sin episodios disponibles.</p>{/each}</div>{/if}
      {/if}
      {#if edit.copies?.length}<div class="copies">{#each edit.copies as copy}<div><strong>{copy.source}</strong><small>{copy.missing?'Ausente en la última importación':copy.installed?'Instalado según Playnite':copy.platforms.join(' · ')||'Plataforma sin registrar'}</small>
       {#if launchable(copy)}<button type="button" class="small" onclick={()=>run('Abriendo Playnite',()=>call('playnite-launch',{id:edit.id,copyId:copy.id}))}>Jugar con Playnite ↗</button>{/if}
      </div>{/each}</div>{/if}
      {#if edit.type==='game'}
       <div class="actions"><button type="button" class="small" onclick={()=>{const title=edit.title,id=edit.steamId;close();clearSearch();query=title;remote(undefined,id);}}>Comparar precios de este juego</button></div>
      {/if}
      <label>Notas<textarea rows="2" maxlength="4000" bind:value={edit.notes}></textarea></label>
      <div class="actions"><button type="button" class="small" onclick={()=>run('Cargando portada',async()=>{const poster=await call('poster-pick');if(poster&&edit)edit.poster=poster;})}>Elegir portada local</button>{#if edit.poster}<button class="text" type="button" onclick={()=>edit.poster=''}>Quitar portada</button>{/if}</div>
      {#if edit.id&&db.lists.length&&['movie','series'].includes(edit.type)}<fieldset><legend>Listas</legend>{#each db.lists as list}<label class="check"><input type="checkbox" checked={list.items.includes(edit.id)} onchange={()=>listToggle(list)}>{list.name}</label>{/each}</fieldset>{/if}
      <div class="dialog-actions">{#if edit.id}<button class="text danger" type="button" onclick={remove}>Quitar ficha</button>{/if}<button class="primary" type="submit" disabled={!edit.title.trim()||!!busy}>Guardar ficha</button></div>
     </form>
    {:else if modal==='export'}
     <p>El respaldo JSON incluye tu biblioteca completa. El catálogo HTML se abre en el navegador, incluso sin internet.</p>
     <label>Contenido del HTML<select bind:value={exportList}><option value="">Toda la colección</option>{#each db.lists as list}<option value={list.id}>{list.name}</option>{/each}</select></label>
     <label class="check"><input type="checkbox" bind:checked={covers}>Incluir portadas añadidas desde este equipo</label>
     <div class="dialog-actions"><button class="secondary" onclick={()=>exportFile('json')}>Exportar JSON</button><button class="primary" onclick={()=>exportFile('html')}>Exportar HTML</button></div>
    {:else if modal==='credits'}
     <p>Vitrio usa la API de TMDB. TMDB no respalda ni certifica esta aplicación.</p>
     {#each [['TMDB','https://www.themoviedb.org'],['MyAnimeList','https://myanimelist.net'],['TVmaze · CC BY-SA','https://www.tvmaze.com/api'],['OMDb · CC BY-NC','https://www.omdbapi.com'],['SuperDuperBundle','https://superduperbundle.com/tools/api/']] as [label,url]}<button class="text" onclick={()=>external(url)}>{label} ↗</button>{/each}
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
