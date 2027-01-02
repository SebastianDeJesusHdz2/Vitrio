export const normalize=value=>String(value??'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
export const searchable=item=>normalize([item.title,item.externalId,...(item.aliases||[]),item.franchise,...(item.tags||[]),...(item.authors||[]),item.isbn,item.creator,item.loan].join(' '));
const types={game:'juego juegos videojuegos',anime:'anime',manga:'manga',movie:'pelicula cine',book:'libro libros',series:'serie series'};
const states={pending:'pendiente',watching:'curso',finished:'terminado',on_hold:'pausa',dropped:'abandonado'};
export function percent(x){
  const [n,total]=x.type==='book'?[x.pagesRead,x.totalPages]:x.type==='manga'?[x.chaptersRead,x.totalChapters]:[x.watched,x.total];
  return total?Math.floor(n*100/total):x.status==='finished'?100:0;
}
const operators={'=':(a,b)=>a===b,'>':(a,b)=>a>b,'<':(a,b)=>a<b,'>=':(a,b)=>a>=b,'<=':(a,b)=>a<=b};
function term(raw,now){
  if(raw.startsWith('-')&&raw.length>1){
    const inner=term(raw.slice(1),now);
    return (x,t)=>!inner(x,t);
  }
  const [key,value]=raw.split(':').map(normalize);
  if(value){
    if(key==='tipo')return x=>[x.type,...(types[x.type]||'').split(' ')].includes(value);
    if(key==='estado')return x=>[normalize(x.status),states[x.status]].includes(value);
    if(key==='etiqueta')return x=>x.tags?.some(tag=>normalize(tag)===value);
    if(key==='tienda')return x=>x.copies?.some(c=>!c.missing&&normalize(c.source).includes(value));
    if(key==='sin'&&value==='portada')return x=>!x.customPoster&&!x.poster&&!x.cachedArt&&!x.copies?.some(c=>c.cover&&!c.missing);
    if(['favorito','instalado','deseo','prestado'].includes(key))
      return x=>!!({favorito:x.favorite,instalado:x.installedSources?.length,deseo:x.wishlist,prestado:x.loan}[key])===['si','true','1'].includes(value);
    const match=raw.split(':')[1].match(/^(>=|<=|=|<|>)?(\d+)(?:%|dias)?$/i);
    if(match&&['calificacion','ano','actividad','duracion','progreso','restan','minutos'].includes(key))
      return x=>{
        const n={calificacion:x.score,ano:x.year,actividad:x.touched?Math.floor((now-x.touched)/86400000):null,
          duracion:x.duration||null,progreso:percent(x),restan:x.totalPages?x.totalPages-x.pagesRead:null,minutos:x.playMinutes}[key];
        return n!=null&&operators[match[1]||'='](n,Number(match[2]));
      };
  }
  const words=normalize(raw).split(' ');
  return (_,text)=>words.every(w=>text.includes(w));
}
export function compile(query,now=Date.now()){
  const groups=query.trim().split('|').map(g=>g.trim().split(/\s+/).map(raw=>term(raw,now)));
  return (item,text=searchable(item))=>groups.some(group=>group.every(check=>check(item,text)));
}
export const presets=[
  ['Para jugar','tipo:juego instalado:si estado:pendiente'],
  ['Retomar','estado:curso actividad:>=30dias'],
  ['Últimas páginas','tipo:libro restan:<50 -estado:terminado'],
  ['Mis imprescindibles','calificacion:>=9'],
  ['Sin portada','sin:portada'],
  ['Lista de deseos','deseo:si'],
  ['Préstamos','prestado:si']
];
