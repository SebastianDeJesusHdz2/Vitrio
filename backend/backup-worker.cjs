const {Worker,isMainThread,workerData,parentPort}=require('node:worker_threads');
const {DatabaseSync}=require('node:sqlite');
const {validateSize,compress,decode}=require('./recovery.cjs');
const fs=require('node:fs/promises');
const {randomUUID}=require('node:crypto');

async function create({source,file,compressed}){
  const db=new DatabaseSync(source,{readOnly:true});
  let backup;
  try{
    db.exec('BEGIN');
    const all=table=>db.prepare('SELECT data FROM '+table).all().map(row=>JSON.parse(row.data));
    const library=all('library');
    const ids=new Set(library.map(item=>item.id));
    for(const item of library)for(const copy of item.copies||[])delete copy.installed;
    backup={schema:1,createdAt:new Date().toISOString(),library,lists:all('lists'),
      settings:JSON.parse(db.prepare("SELECT data FROM config WHERE id='settings'").get()?.data||'{}'),
      pending:all('pending').filter(entry=>entry.account&&ids.has(entry.id))};
  }finally{db.close();}
  const data=validateSize(backup);
  const temp=file+'.'+randomUUID()+'.tmp';
  try {
    await fs.writeFile(temp,compressed?await compress(data):data,{mode:0o600});
    const check=await decode(await fs.readFile(temp));
    if(!validateSize(check).equals(data))throw Error('La copia escrita no coincide con los datos de la biblioteca.');
    await fs.rename(temp,file);
    return backup.library.length;
  } finally {await fs.rm(temp,{force:true});}
}

function writeBackup(options){
  return new Promise((resolve,reject)=>{
    const worker=new Worker(__filename,{workerData:options});
    worker.once('message',resolve);
    worker.once('error',reject);
    worker.once('exit',code=>reject(Error('No se pudo finalizar la copia ('+code+').')));
  });
}
if(!isMainThread&&workerData?.source)create(workerData).then(count=>parentPort.postMessage(count));
module.exports={writeBackup};
