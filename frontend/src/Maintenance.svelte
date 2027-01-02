<script>
 import {onMount} from 'svelte';
 let {call,run,load,db,changePanel,open}=$props();
 let info=$state(null),keep=$state(''),drop=$state('');
 const byId=$derived(new Map(db.items.map(x=>[x.id,x])));
 function refresh(task='maintenance'){
  run('Analizando biblioteca',async()=>{
    if(task==='backup-now'){await call(task);await load();task='maintenance';}
    info=await call(task);
  });
 }
 onMount(()=>refresh());
 function merge(){
  if(!confirm('¿Conservar el progreso de la primera ficha e incorporar notas, etiquetas, listas y actividad de la segunda? La segunda irá a la papelera.'))return;
  run('Combinando',async()=>{
    await call('merge-items',{keep,drop});
    keep=drop='';await load();info=await call('maintenance');
  });
 }
</script>
<section class="panel">
 <div class="split"><h2>Estado de la biblioteca</h2><button class="small" onclick={()=>refresh()}>Analizar</button></div>
 {#if info}
  <div class="row">SQLite <strong>{info.integrity}</strong></div>
  <div class="row">Portadas locales · {info.files}<strong>{(info.bytes/1048576).toFixed(1)} MiB</strong></div>
  <div class="row">Caché de consultas <strong>{info.cache}</strong></div>
  <div class="row">Última copia verificada <strong>{info.backup?new Date(info.backup.at).toLocaleString('es-MX'):'Sin registro'}</strong></div>
  <div class="actions">
   <button class="primary" onclick={()=>refresh('backup-now')}>Crear copia verificada</button>
   <button class="small" onclick={()=>call('backups-open')}>Abrir respaldos</button>
   <button class="small" onclick={()=>changePanel('covers')}>Reparar portadas</button>
   <button class="small" onclick={()=>{if(confirm('¿Eliminar la caché de consultas y las imágenes sin referencias?'))refresh('cache-clean');}}>Limpiar caché y {info.orphans.length} imágenes</button>
  </div>
  <h3>Archivos no encontrados · {info.missing.length}</h3>
  {#each info.missing as item}
   <div class="row">{item.title}<button class="text" onclick={()=>open(byId.get(item.id))}>Revisar vínculo</button></div>
  {/each}
  <h3>Posibles duplicados · {info.duplicates.length} grupos</h3>
  <small>La primera ficha conserva su progreso. Solo puedes absorber fichas manuales sin archivos vinculados ni copias externas.</small>
  {#each info.duplicates.slice(0,50) as group}
   <fieldset>
   {#each group as id}
    {@const item=byId.get(id)}
    {#if item}<div class="row"><button class="text" onclick={()=>open(item)}>{item.title} · {item.year||'—'} · {item.provider}</button>
    <button class="small" onclick={()=>{keep=id;drop='';}}>{keep===id?'Seleccionada':'Conservar'}</button>
    {#if keep!==id&&group.includes(keep)&&item.provider==='manual'}<button class="small" onclick={()=>{drop=id;merge();}}>Combinar</button>{/if}
    </div>{/if}
   {/each}
   </fieldset>
  {/each}
 {/if}
</section>
