const fs=require('node:fs/promises');
const path=require('node:path');
const {coverName}=require('./covers.cjs');

function maintenance({store,root,sessions,backup}){
  const rows=prefix=>store.db.prepare('SELECT id,data FROM config WHERE id GLOB ?').all(prefix+':*')
    .map(({id,data})=>[id.slice(prefix.length+1),JSON.parse(data)]);
  async function report(){
    const files=(await fs.readdir(root,{withFileTypes:true}).catch(()=>[])).filter(f=>f.isFile()&&coverName(f.name));
    const sizes=new Map();
    for(let i=0;i<files.length;i+=16)await Promise.all(files.slice(i,i+16).map(async f=>{
      const stat=await fs.stat(path.join(root,f.name)).catch(()=>null);
      if(stat)sizes.set(f.name,stat.size);
    }));
    const used=new Set();
    const cards=store.catalog.cards();
    const collect=item=>item.copies?.forEach(c=>used.add(c.cover));
    cards.forEach(collect);
    for(const [,data] of rows('trash')){collect(data.item);used.add(data.art?.file);}
    for(const [,data] of rows('online-cover'))used.add(data.file);
    const titles=new Map(cards.map(c=>[c.id,c.title]));
    const missing=[];
    for(const [id,link] of rows('launch')){
      if(link.file && !(await fs.stat(link.file).catch(()=>null))?.isFile())missing.push({id,title:titles.get(id)});
    }
    const duplicates=store.db.prepare('SELECT type,group_concat(id,char(10)) AS ids FROM cards GROUP BY type,fold(title) HAVING count(*)>1')
      .all().map(row=>row.ids.split('\n').filter(id=>titles.has(id)));
    return {missing,duplicates,files:sizes.size,bytes:[...sizes.values()].reduce((a,b)=>a+b,0),
      orphans:[...sizes.keys()].filter(f=>!used.has(f)),cache:store.db.prepare('SELECT COUNT(*) n FROM cache').get().n,
      integrity:store.db.prepare('PRAGMA quick_check').get().quick_check,backup:store.get('config','lastBackup')};
  }
  return {
    maintenance:report,
    'cache-clean':async()=>{
      const {orphans}=await report();
      for(const name of orphans)await fs.rm(path.join(root,name),{force:true});
      store.db.exec('DELETE FROM cache; PRAGMA optimize;');
      return report();
    },
    'backup-now':backup,
    'merge-items':({keep,drop})=>store.transaction(()=>{
      const a=store.get('library',keep),b=store.get('library',drop);
      if(!a||!b||a.type!==b.type||keep===drop||sessions.has(keep)||sessions.has(drop)||
        store.get('pending',drop)||store.get('pending',keep))throw Error('Termina las sesiones y sincroniza los cambios antes de combinar.');
      if(b.provider!=='manual'||store.get('config','launch:'+drop)||store.get('config','parts:'+drop)||b.copies.length)
        throw Error('Elige como secundaria una ficha manual sin vínculos ni copias externas.');
      const notes=[a.notes,b.notes].filter(Boolean).join('\n');
      const tags=[...new Set([...a.tags,...b.tags])];
      if(notes.length>4000||tags.length>32)throw Error('Revisa las notas o etiquetas antes de combinar.');
      const lists=store.all('lists').filter(list=>list.items.includes(drop));
      require('./recovery.cjs').recycle(store).discard(drop);
      for(const list of lists)store.saveList({...list,items:list.items.map(x=>x===drop?keep:x)});
      store.saveItem({...a,notes,tags,aliases:[...a.aliases,b.title,...b.aliases],favorite:a.favorite||b.favorite,
        customPoster:a.customPoster||b.customPoster,history:[...a.history,...b.history].sort((x,y)=>x.at-y.at),
        sessions:a.sessions+b.sessions,playMinutes:a.playMinutes+b.playMinutes});
    })
  };
}
module.exports={maintenance};
