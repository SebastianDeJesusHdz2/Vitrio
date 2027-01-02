const {seriesProgress,isWatched}=require('./series-progress.mjs');
const {released}=require('./series-progress.mjs');
const hour=3600000;
function supported(x){
 return (x.type==='series'&&['tvmaze','tmdb'].includes(x.provider))||
   (x.type==='anime'&&['mal','anilist'].includes(x.provider));
}

// Contiguous runs are stored as counts. Keep gaps, including missing air dates.
function seriesSnapshot(seasons,now=Date.now()){
 const episodeCounts={},episodes=[];
 let count=0,lastWatchedSeason=0;
 for(const {number,episodes:rows} of seasons){
  if(!Number.isInteger(number)||number<1||number>150)continue;
  const seen=new Set(rows.filter(ep=>Number.isInteger(ep.number)&&ep.number>0&&released(ep,now)).map(ep=>ep.number));
  let prefix=0;
  while(seen.has(prefix+1))prefix++;
  if(prefix)episodeCounts[number]=prefix;
  for(const n of seen)if(n>prefix)episodes.push(number+'.'+n);
  count+=seen.size;
  if(seen.size)lastWatchedSeason=Math.max(number,lastWatchedSeason);
 }
 return {episodeCounts,episodeOmissions:[],episodes,lastWatchedSeason,count};
}
function localSnapshot(item){
 if(item.type==='anime')return {count:Number(item.total)||0};
 const episodeCounts={...item.manualSeasons};
 const seasons=Object.keys(episodeCounts).map(Number);
 return {episodeCounts,episodes:[],episodeOmissions:[],lastWatchedSeason:Math.max(0,...seasons),
   count:Object.values(episodeCounts).reduce((n,x)=>n+Number(x),0)};
}
function complete(item,snapshot){
 const {count,...fields}=snapshot;
 if(!count)throw Error(item.type==='anime'?'Indica cuántos episodios se han estrenado antes de terminar el anime.':'Configura las temporadas o comprueba los episodios estrenados antes de terminar la serie.');
 if(item.type==='anime')return {...item,status:'finished',newEpisodes:false,watched:count,total:Math.max(item.total||0,count),aired:count};
 return {...item,...fields,status:'finished',newEpisodes:false,aired:count};
}

function hasNew(item,snapshot){
 if(item.type==='anime')return snapshot.count>item.watched;
 if(snapshot.latest)return !isWatched(item,snapshot.latest.season,snapshot.latest.number);
 if(snapshot.count>seriesProgress(item).total)return true;
 const watched=new Set(item.episodes),omitted=new Set(item.episodeOmissions);
 const missing=(s,n)=>omitted.has(s+'.'+n)||(n>(item.episodeCounts?.[s]||0)&&!watched.has(s+'.'+n));
 for(const [s,n] of Object.entries(snapshot.episodeCounts||{}))for(let i=1;i<=n;i++)if(missing(s,i))return true;
 return snapshot.episodes?.some(x=>missing(...x.split('.').map(Number)))||false;
}
async function available(api,item,{check=false,fresh=false}={}){
 if(item.type==='anime'&&Number.isInteger(item.confirmedAired)&&item.confirmedAired>0&&item.confirmedAired<=50000)return {count:item.confirmedAired};
 if(!supported(item))return localSnapshot(item);
 if(item.type==='anime'){
   const response=await api.animeAired(item,fresh);
   if(response.stale)throw Error('No se pudo comprobar el estreno. Introduce los episodios estrenados.');
   return {count:response.data};
 }
 const result=await api.seasons(item,fresh);
 if(result.stale||!result.data.length)throw Error('El catálogo no informó temporadas. Revisa la conexión o vuelve a intentarlo.');
 const latest=result.data.find(x=>x.latest)?.latest;
 if(check&&latest)return {latest};
 const seasons=[];
 for(const row of result.data){
  if(row.airDate&&row.airDate>new Date().toLocaleDateString('sv-SE'))continue;
  const response=row.episodes?row:await api.episodes(item,row.number,fresh);
  const episodes=row.episodes||response.data;
  if(response.stale||(!episodes.length&&row.count>0))throw Error('Faltan datos de la temporada '+row.number+'.');
  seasons.push({number:row.number,episodes});
 }
 return seriesSnapshot(seasons);
}

function scheduleReleases(store,api,notify){
 const pending=new Map();
 async function scan(type,force=false){
  if(!['anime','series'].includes(type))throw Error('Categoría inválida.');
  if(store.settings().offline)return {offline:true,changed:0};
  const cards=store.db.prepare(`SELECT c.data,coalesce(q.data->>'next',0) AS due FROM cards c
    LEFT JOIN config q ON q.id='air-check:'||c.id
    WHERE type=? AND archived=0 AND status='finished' AND (? OR coalesce(q.data->>'next',0)<=?)
    ORDER BY due,c.id`).all(type,Number(force),Date.now())
    .map(row=>JSON.parse(row.data)).filter(supported);
  let changed=0,failed=0,checked=0;
  for(const card of cards){
   if(store.settings().offline||(!force&&store.settings().autoEpisodes===false))break;
   const key='air-check:'+card.id;
   try{
    const snapshot=await available(api,card,{check:true,fresh:force});
    store.transaction(()=>{
      const item=store.get('library',card.id);
      if(!item||item.archived||item.status!=='finished'||item.touched!==card.touched)return;
      if(hasNew(item,snapshot)){
       const data=item.type==='anime'?{aired:snapshot.count,total:Math.max(snapshot.count,item.total||0)}:{};
       const saved=store.saveItem({...item,...data,status:'watching',newEpisodes:true},false);
       api.saveProgress(saved,item);
       changed++;
      }
      store.put('config',key,{next:Date.now()+6*hour});
    });
    checked++;
   }catch{failed++;store.put('config',key,{next:Date.now()+hour});}
   if(failed>=5)break;
  }
  if(changed)notify();
  return {checked,changed,failed};
 }
 return (type,force)=>{
   if(!pending.has(type))pending.set(type,scan(type,force).finally(()=>pending.delete(type)));
   return pending.get(type);
 };
}
module.exports={supported,available,localSnapshot,seriesSnapshot,complete,hasNew,scheduleReleases};
