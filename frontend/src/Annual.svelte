<script>
 import {annualImage} from './annual-image.mjs';
 let ready=$state(false),saved=$state(false);
 async function exportImage(){
  try{
    saved=await call('annual-export',{year,image:annualImage(year,summary,records)});
  }catch(e){error=e.message;}
 }
 let {items,call,goal,setting}=$props();
 let year=$state(new Date().getFullYear()),events=$state.raw([]),error=$state('');
 const records=$derived(new Map(items.map(x=>[x.id,x])));
 const summary=$derived.by(()=>{
   const months=Array(12).fill(0),totals=new Map(),days=new Set();
   let minutes=0;
   for(const e of events){
     if(!records.has(e.id))continue;
     const date=new Date(e.at);
     months[date.getMonth()]++;
     days.add(date.toDateString());
     minutes+=e.minutes;
     totals.set(e.id,(totals.get(e.id)||0)+1);
   }
   const top=[...totals].sort((a,b)=>b[1]-a[1]).slice(0,3);
   return {months,minutes,top,days:days.size,count:totals.size};
 });
 $effect(()=>{
  ready=false;saved=false;
  if(!Number.isInteger(year)||year<1900||year>9999)return;
  let active=true;
  call('activity',{from:+new Date(year,0,1),to:+new Date(year+1,0,1)}).then(data=>{
   if(active){events=data;error='';ready=true;}
  }).catch(e=>error=e.message);
  return ()=>active=false;
 });
</script>
<section class="panel">
 <div class="split"><h2>Tu año en Vitrio</h2><input aria-label="Año de actividad" type="number" min="1900" max="9999" bind:value={year}></div>
 <div class="actions"><button class="small" disabled={!ready} onclick={exportImage}>Exportar resumen PNG</button>{#if saved}<small role="status">Imagen guardada</small>{/if}</div>
 {#if error}<p>{error}</p>{/if}
 <p>{summary.days} días con actividad · {summary.count} obras · {Math.floor(summary.minutes/60)} h {summary.minutes%60} min de juego</p>
 <div class="bars">
 {#each summary.months as n,i}
  <div><small>{n}</small><i style:height={Math.max(2,90*n/Math.max(1,...summary.months))+'px'}></i><small>{['Ene','Feb','Mar','Abr','May','Jun','Jul','Ago','Sep','Oct','Nov','Dic'][i]}</small></div>
 {/each}
 </div>
 <div class="row"><label>Meta de obras con actividad<input type="number" min="1" max="10000" value={goal} onchange={e=>setting({goal:Number(e.currentTarget.value)})}></label><progress max={goal} value={summary.count}></progress><span>{summary.count} / {goal}</span></div>
 {#each summary.top as [id,n]}<div class="row"><strong>{records.get(id)?.title}</strong><small>{n} registros</small></div>{/each}
</section>
