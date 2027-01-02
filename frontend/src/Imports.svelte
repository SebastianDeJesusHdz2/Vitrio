<script>
 import {onDestroy,onMount} from 'svelte';
 let {call,run,load,busy,offline,linux}=$props();
 const services={
  anilist:['AniList','Usuario público','Importa el progreso de anime y manga. Se respeta tu preferencia de contenido adulto.'],
  steam:['Steam Web API','SteamID64','Importa juegos y minutos jugados.','Clave de Steam Web API'],
  trakt:['Trakt','Usuario público','Importa películas y episodios vistos.','Client ID de Trakt'],
  jellyfin:['Jellyfin','ID de usuario (opcional)','Usa HTTPS o localhost. La clave se envía al servidor indicado.','Clave de Jellyfin'],
  heroic:['Heroic Games Launcher','','Selecciona el JSON de juegos instalados. Se admiten listas, mapas y la clave installed.'],
  lutris:['Lutris','','Selecciona pga.db para leer los juegos instalados.'],
  hardcover:['Hardcover','','CSV con título (title), autor (author), ISBN, páginas (pages), estado (status) y puntuación (rating sobre 5).'],
  hltb:['HowLongToBeat','','CSV con título (title) y duración en horas (main_story) o minutos (minutes).']
 };
 let source=$state('anilist'),user=$state(''),token=$state(''),url=$state(''),preview=$state(null),links=$state(false),notice=$state('');
 const info=$derived(services[source]);
 function clear(){preview=null;token='';user='';notice='';url='';links=false;void call('import-cancel').catch(()=>{});}
 onDestroy(clear);
 let discord=$state(null),client=$state('');
 function status(){run('Consultando',async()=>discord=await call('discord-status'));}
 onMount(status);
 function share(value){
  run('Guardando preferencias',async()=>{
   discord=await call('discord-set',value);
   client='';
  });
 }
 function review(){
  run('Revisando colección',async()=>{
   notice='';preview=null;
   try{preview=await call('import-preview',{source,user:user.trim(),url:url.trim(),token:token.trim()});}
   finally{token='';}
  });
 }
 function apply(){
  const id=preview.id;
  run('Guardando biblioteca',async()=>{
   preview=null;
   const count=await call('import-apply',{id,links});
   notice=count+' fichas incorporadas.';await load();
  });
 }
</script>
<section class="panel">
 <h2>Importar desde otro servicio</h2>
 <label>Fuente<select disabled={!!busy} bind:value={source} onchange={clear}>
  {#each Object.entries(services) as [id,fields]}<option value={id}>{fields[0]}</option>{/each}
 </select></label>
 <p>{info[2]}</p>
 {#if info[1]}
  {#if source==='jellyfin'}<label>Servidor<input type="url" placeholder="https://servidor.example" bind:value={url} disabled={!!preview}/></label>{/if}
  <label>{info[1]}<input autocomplete="off" bind:value={user} disabled={!!preview||!!busy}/></label>
  {#if info[3]&&!preview}<label>{info[3]}<input type="password" autocomplete="off" bind:value={token} disabled={!!busy}/></label>
   <small>Esta credencial solo se utiliza durante la consulta.</small>{/if}
  {#if offline}<p>La consulta requiere desactivar el modo local.</p>{/if}
 {/if}
 {#if preview}
  <p>{preview.count} fichas nuevas · {preview.skipped} coincidencias omitidas</p>
  {#each preview.sample as title}<small>{title}</small>{/each}
  {#if linux&&preview.launchers}<label class="check"><input type="checkbox" bind:checked={links}>Vincular identificadores del lanzador ({preview.launchers})</label>{/if}
  <div class="actions"><button class="primary" disabled={!preview.count||!!busy} onclick={apply}>Importar nuevas</button>
  <button class="small" onclick={clear}>Cancelar</button></div>
 {:else}
  <button class="secondary" disabled={!!busy||!!(offline&&info[1])} onclick={review}>{info[1]?'Consultar y revisar':'Elegir archivo y revisar'}</button>
 {/if}
 {#if notice}<p role="status">{notice}</p>{/if}
 <small>Se conservan las fichas existentes. La importación es puntual y no modifica la cuenta de origen.</small>
</section>
<section class="panel">
 <h2>Discord Rich Presence</h2>
 <p>Al activar esta opción, Discord mostrará el título y el inicio de tu sesión de juego. Necesitas Discord de escritorio y un ID de aplicación propio. La opción solo se guarda en este equipo.</p>
 {#if discord?.enabled}
  <strong>{offline?'En pausa por modo local':discord.state}</strong>
  <div class="actions"><button class="small" onclick={status}>Actualizar estado</button><button class="secondary" onclick={()=>share('')}>Dejar de compartir</button></div>
 {:else}
  <label>ID de aplicación de Discord<input inputmode="numeric" maxlength="20" bind:value={client}></label>
  <button class="secondary" disabled={!/^\d{17,20}$/.test(client)||offline} onclick={()=>share(client)}>Compartir sesiones de juego</button>
 {/if}
</section>
