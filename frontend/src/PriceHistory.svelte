<script>
 import {convertOffer} from './currency.mjs';
 let {game,items,currency,rates,money,call,stale}=$props();
 let history=$state.raw([]);
 const owned=$derived(game.steamId&&items.find(x=>x.steamId===game.steamId));
 const offers=$derived(game.offers.map(o=>({currency:o.currency,price:o.price})));
 const target=$derived(owned?.targetPrice&&owned.targetCurrency===currency?owned.targetPrice:0);
 const low=$derived(Math.min(...offers.map(o=>o.currency===currency?Number(o.price):convertOffer(o.price,o.currency,currency,rates)).filter(n=>Number.isFinite(n))));
 $effect(()=>{
   let live=true;
   call('price-history',{id:game.id,offers:stale?[]:offers}).then(rows=>{if(live)history=rows;}).catch(()=>history=[]);
   return ()=>live=false;
 });
</script>
{#if target>0&&low<=target}<strong>Precio objetivo alcanzado · {money(low,currency)}</strong>{/if}
{#if history.length}
 <details class="extras">
  <summary>Historial local de ofertas · {history.length} registros</summary>
  {#each [...new Set(history.map(x=>x.currency))] as unit}
   {@const rows=history.filter(x=>x.currency===unit)}
   <p>Mínimo observado · {money(Math.min(...rows.map(x=>x.price)),unit)}</p>
   {#each rows.slice(-10).reverse() as row}
    <div class="row"><small>{row.date}</small><progress max={Math.max(1,...rows.map(x=>x.price))} value={row.price}></progress><span>{money(row.price,unit)}</span></div>
   {/each}
  {/each}
 </details>
{/if}
