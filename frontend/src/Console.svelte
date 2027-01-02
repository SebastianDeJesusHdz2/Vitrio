<script>
 import {onMount,tick} from 'svelte';
 import {normalize} from './search.mjs';
 let {items,play,fav,exit,posterSrc,busy,now}= $props();
 let tab=$state(0),pos=$state(0),query=$state(''),typing=$state(false),key=$state(0),grid=$state();
 const tabs=['Todos','Instalados','Favoritos','Recientes','En ejecución'];
 const keys=[...'ABCDEFGHIJKLMNÑOPQRSTUVWXYZ0123456789','Espacio','Borrar','Listo'];
 const rows=$derived.by(()=>{
  const q=normalize(query);
  return items.filter(x=>!x.archived&&normalize(x.title).includes(q)&&
    [true,x.installedSources?.length,x.favorite,x.lastPlayed,x.running][tab])
    .sort((a,b)=>tab===3?b.lastPlayed-a.lastPlayed:a.title.localeCompare(b.title,'es',{numeric:true}));
 });
 const index=$derived(Math.min(pos,Math.max(0,rows.length-1)));
 const current=$derived(rows[index]);
 const offset=$derived(Math.floor(index/30)*30);
 function filter(i){tab=(i+tabs.length)%tabs.length;pos=0;}
 function type(i){
   const c=keys[i];
   if(c==='Listo')typing=false;
   else if(c==='Borrar')query=query.slice(0,-1);
   else if(query.length<60)query+=c==='Espacio'?' ':c;
   pos=0;
 }
 function move(id){
   if(typing){
    if(id===1||id===9)return typing=false;
    if(id===0)return type(key);
    if(id===2)return type(keys.length-2);
    key=Math.max(0,Math.min(keys.length-1,key+({12:-8,13:8,14:-1,15:1}[id]||0)));
    return;
   }
   if(id===1||id===9)return exit();
   if(id===2)return typing=true;
   if(id===4||id===5)return filter(tab+(id===4?-1:1));
   if(!current)return;
   if(id===0&&!busy)return play(current);
   if(id===3&&!busy)return fav(current);
   const columns=getComputedStyle(grid).gridTemplateColumns.split(' ').length;
   const step={12:-columns,13:columns,14:-1,15:1,6:-30,7:30}[id]||0;
   pos=Math.max(0,Math.min(rows.length-1,index+step));
   tick().then(()=>grid?.querySelector('.chosen')?.scrollIntoView({block:'nearest'}));
 }
 onMount(()=>{
  const handle=e=>{
    const id={ArrowUp:12,ArrowDown:13,ArrowLeft:14,ArrowRight:15,Enter:0,Escape:1,PageUp:6,PageDown:7,KeyF:3,KeyX:2,KeyQ:4,KeyE:5,F11:9}[e.code];
    if(id===undefined||e.ctrlKey||e.altKey)return;
    e.preventDefault();e.stopImmediatePropagation();
    if(!e.repeat||id>=12)move(id);
  };
  window.addEventListener('keydown',handle,true);
  let prev=-1,next=0;
  const timer=setInterval(()=>{
    if(!document.hasFocus())return;
    const pad=Array.from(navigator.getGamepads?.()||[]).find(p=>p?.mapping==='standard');
    if(!pad)return;
    const [x,y]=pad.axes;
    const id=[0,1,2,3,4,5,6,7,9,12,13,14,15].find(i=>pad.buttons[i]?.pressed)??(x<-.6?14:x>.6?15:y<-.6?12:y>.6?13:-1);
    if(id===-1){prev=-1;return;}
    if(prev===id&&(id<12||performance.now()<next))return;
    next=performance.now()+(prev===id?145:360);prev=id;move(id);
  },50);
  return ()=>{clearInterval(timer);window.removeEventListener('keydown',handle,true);};
 });
</script>
<div class="console">
 <div class="strip">
  {#each tabs as name,i}<button class:active={tab===i} onclick={()=>filter(i)}>{name}</button>{/each}
  <button onclick={()=>typing=!typing}>Buscar {query}</button>
  {#if query}<button onclick={()=>query=''}>Limpiar</button>{/if}
  <button onclick={exit}>Salir</button>
 </div>
 {#if typing}
  <div class="keys">
    {#each keys as letter,i}<button class:active={i===key} onclick={()=>type(i)}>{letter}</button>{/each}
  </div>
 {:else}
  <div class="stage">
   {#if current}
    <div><small>VITRIO　 /　 {index+1} de {rows.length}</small>
     <h1>{current.favorite?'★ ':''}{current.title}</h1>
     <p>{current.installedSources?.join(' · ')||'Biblioteca'}　·　{current.playMinutes||0} min</p>
    </div>
    <button class="primary" disabled={!!busy} onclick={()=>play(current)}>{current.running?'Finalizar · '+Math.max(0,Math.floor((now-current.started)/60000))+' min':'Jugar'}</button>
    <button onclick={()=>fav(current)}>{current.favorite?'Quitar favorito':'Añadir favorito'}</button>
   {:else}<h2>Sin juegos aquí. Cambia de filtro o de búsqueda.</h2>{/if}
  </div>
  <div class="games" bind:this={grid}>
   {#each rows.slice(offset,offset+30) as row,i (row.id)}
    <button class:chosen={offset+i===index} onclick={()=>pos=offset+i}>
     {#if posterSrc(row)}<img alt="" src={posterSrc(row)}>{:else}<span>{row.title}</span>{/if}
     <strong>{row.title}</strong>
    </button>
   {/each}
  </div>
 {/if}
 <footer>
  <span>A / Intro　Jugar</span><span>Y / F　Favorito</span><span>X　{typing?'Borrar':'Buscar'}</span><span>LB · RB / Q · E　Filtro</span><span>B / Esc　Volver</span>
  {#if rows.length>30&&!typing}<button disabled={!offset} onclick={()=>move(6)}>Anterior</button><button disabled={offset+30>=rows.length} onclick={()=>move(7)}>Siguiente</button>{/if}
 </footer>
</div>
<style>
 .console{height:100%;background:radial-gradient(ellipse at top left,var(--accent-weak),transparent 65%),var(--bg);display:flex;flex-direction:column;padding:3vh 4vw;gap:2vh;font-size:clamp(16px,1.3vw,28px)}
 .strip,.stage,footer{display:flex;gap:1vw;align-items:center;flex-wrap:wrap}
 .strip button:last-child{margin-left:auto}
 .stage div{flex:1;min-width:0}
 h1{font-size:clamp(28px,3.5vw,70px);margin:.15em 0;white-space:nowrap;text-overflow:ellipsis;overflow:hidden}
 button{padding:.65em .9em;background:var(--panel);color:var(--fg);border:2px solid transparent;border-radius:12px}
 button.active,button.primary{background:var(--accent);color:var(--base)}
 .games{display:grid;grid-template-columns:repeat(auto-fill,minmax(max(140px,13vw),1fr));gap:1vw;overflow:auto;flex:1;align-content:start;padding:10px}
 .games button{padding:.35em;overflow:hidden}
 button.chosen{border-color:var(--accent);box-shadow:0 0 0 4px var(--accent-weak)}
 img,.games span{display:grid;place-content:center;width:100%;aspect-ratio:3/4;object-fit:cover;border-radius:8px;background:var(--accent-weak)}
 strong{display:block;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;margin:8px 0;font-size:.85em}
 .keys{display:grid;grid-template-columns:repeat(8,1fr);gap:.5em;overflow:auto}
 footer{margin-top:auto;color:var(--muted);font-size:.85em}
</style>
