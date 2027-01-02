<script>
 import {compile,presets} from './search.mjs';
 let {items,rules,save,open}= $props();
 let name=$state(''),query=$state(''),pin=$state(true),sort=$state('title'),limit=$state(40);
 const test=$derived(compile(query));
 const results=$derived(items.filter(x=>test(x)).sort((a,b)=>sort==='title'?a.title.localeCompare(b.title,'es',{numeric:true}):b[sort]-a[sort]));
 function select(rule){
   ({name,query,pin,sort}=rule);limit=40;
 }
</script>
<div class="workspace dashboard">
 <h1>Colecciones inteligentes</h1>
 <div class="actions">{#each presets as [title,q]}
   <button class="small" onclick={()=>select({name:title,query:q,pin:true,sort:'title'})}>{title}</button>
 {/each}</div>
 {#if rules.length}<h2>Mis colecciones</h2>
 <div class="actions">{#each rules as r}<button class="secondary" onclick={()=>select(r)}>{r.name}</button>{/each}</div>{/if}
 <section class="panel">
  <div class="input-group">
   <label>Nombre<input placeholder="Para el fin de semana" maxlength="80" bind:value={name}></label>
   <label>Orden<select bind:value={sort}><option value="title">Título</option><option value="year">Año</option><option value="score">Puntuación</option><option value="touched">Actividad</option></select></label>
  </div>
  <label>Reglas<input maxlength="500" placeholder="tipo:cine estado:pendiente duracion:<120" bind:value={query} oninput={()=>limit=40}></label>
  <small>Combina condiciones con espacios, separa alternativas con | y excluye con − (guion). Prueba etiqueta:rpg, año:≥2020 (usa &gt;=), favorito:si, progreso:&gt;80% o tienda:steam.</small>
  <label class="check"><input type="checkbox" bind:checked={pin}> Mostrar en Inicio</label>
  <div class="actions">
   <button class="primary" disabled={!query.trim()||!name.trim()} onclick={()=>save([...rules.filter(r=>r.name!==name.trim()),{name:name.trim(),query,pin,sort}])}>{rules.some(r=>r.name===name.trim())?'Actualizar':'Guardar'}</button>
   {#if rules.some(r=>r.name===name)}<button class="small danger" onclick={()=>save(rules.filter(r=>r.name!==name))}>Quitar colección</button>{/if}
  </div>
 </section>
 <h2>{results.length} resultados</h2>
 {#each results.slice(0,limit) as item}
 <div class="row"><button class="text" onclick={()=>open(item)}>{item.title}</button><small>{item.year||'—'} · {item.score||'—'} / 10</small></div>
 {/each}
 {#if limit<results.length}<button class="secondary" onclick={()=>limit+=40}>Ver más</button>{/if}
</div>
