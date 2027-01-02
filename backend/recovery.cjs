const {gzip,gunzip}=require('node:zlib');
const {promisify}=require('node:util');
const limit=512*1024*1024;
const compress=promisify(gzip),expand=promisify(gunzip);

function validateSize(value) {
  if(value.library.length>100000 || value.lists.length>5000)
    throw Error('La colección excede el máximo de 100 000 fichas o 5 000 listas. Exporta por categorías.');
  const buffer=Buffer.from(JSON.stringify(value));
  if(buffer.length>limit)throw Error('El respaldo supera 512 MiB. Exporta por categorías o sin imágenes.');
  return buffer;
}
async function decode(buffer) {
  if(buffer[0]===31 && buffer[1]===139) buffer=await expand(buffer,{maxOutputLength:limit});
  return JSON.parse(buffer.toString('utf8').replace(/^\uFEFF/,''));
}
function recycle(store) {
  function discard(id){
    const item=store.get('library',id);
    if(!item)return;
    const lists=store.all('lists').filter(list=>list.items.includes(id));
    const key='trash:'+id;
    if(store.get('config',key))throw Error('Ya hay una versión en la papelera. Revísala antes de borrar otra.');
    store.put('config',key,{item,at:Date.now(),lists:lists.map(l=>l.id),
      positions:lists.map(l=>l.items.indexOf(id)),pending:store.get('pending',id),
      parts:store.get('config','parts:'+id),link:store.get('config','launch:'+id),art:store.get('config','online-cover:'+id)});
    store.remove('library',id);
    store.remove('pending',id);
    for(const prefix of ['launch:','parts:','online-cover:'])store.remove('config',prefix+id);
    for(const list of lists) store.saveList({...list,items:list.items.filter(member=>member!==id)});
  }
  function recover(key,link=true){
    if(typeof key!=='string'||!key.startsWith('trash:'))throw Error('Registro inválido.');
    const data=store.get('config',key);
    if(!data || store.get('library',data.item.id))throw Error('La ficha ya existe o la copia no está disponible.');
    const {item}=data;
    store.saveItem(item,false);
    if(data.pending)store.put('pending',item.id,data.pending);
    if(data.link && link)store.put('config','launch:'+item.id,data.link);
    if(data.parts)store.put('config','parts:'+item.id,data.parts);
    if(data.art)store.put('config','online-cover:'+item.id,data.art);
    data.lists.forEach((id,i)=>{
      const list=store.get('lists',id);
      if(list){
        list.items.splice(data.positions?.[i]??list.items.length,0,item.id);
        store.saveList(list);
      }
    });
    store.remove('config',key);
  }
  return {discard,recover};
}

module.exports={validateSize,decode,compress,recycle,limit};
