const fs = require('node:fs/promises');
const path = require('node:path');
const {spawn} = require('node:child_process');

function desktopActions({store,dialog,shell,window,notify,sessionChanged=()=>{}}) {
  const sessions = new Map();
  function game(id) {
    const item = store.get('library',id);
    if (item?.type !== 'game') throw Error('Juego no disponible.');
    return item;
  }
  function begin(id,start){
    store.put('config','session:'+id,{id,start});
    sessions.set(id,start);
    sessionChanged(sessions);
  }
  function finish(id,override) {
    const start = sessions.get(id)??store.get('config','session:'+id)?.start;
    if (!start) return;
    sessions.delete(id);
    sessionChanged(sessions);
    store.remove('config','session:'+id);
    const item = store.get('library',id);
    if (!item) return;
    const minutes = override??Math.max(0,Math.round((Date.now()-start)/60000));
    store.saveItem({...item,playMinutes:(item.playMinutes||0)+minutes,lastPlayed:start,
      sessions:(item.sessions||0)+1,touched:Date.now(),
      history:[...(item.history||[]),{at:start,minutes}]},false);
    notify();
  }
  return {
    sessions,
    close:()=>[...sessions.keys()].forEach(finish),
    handlers:{
      'session-recover':({id,minutes})=>{
        if(sessions.has(id))throw Error('La sesión sigue activa.');
        if(minutes===null)return store.remove('config','session:'+id);
        if(!Number.isInteger(minutes)||minutes<0||minutes>100000)throw Error('Duración inválida.');
        finish(id,minutes);
      },
      'bind-launcher':({id,kind,target})=>{
        game(id);
        const value=String(target||'').trim();
        const formats={
          flatpak:/^[a-zA-Z][\w-]*(?:\.[a-zA-Z][\w-]*){2,}$/,
          lutris:/^\d{1,10}$/,
          heroic:/^(?:legendary|gog|nile)\/[a-zA-Z0-9._-]{1,180}$/
        };
        if (process.platform!=='linux' || !Object.hasOwn(formats,kind) || !formats[kind].test(value) || value.includes('..'))
          throw Error('Verifica el identificador del lanzador.');
        store.put('config','launch:'+id,{kind,target:value,type:'game'});
        return kind+' · '+value;
      },
      'bind-file':async ({id,remove,part})=>{
        const item = store.get('library',id);
        if (!item) throw Error('Guarda la ficha primero.');
        if(part!==undefined){
          if(!['anime','series','manga'].includes(item.type)||!/^\d{1,3}\.\d{1,6}$/.test(part))throw Error('Episodio o volumen inválido.');
          if(remove){
            const links=store.get('config','parts:'+id)||{};
            delete links[part];
            store.put('config','parts:'+id,links);
            return;
          }
        }else if (remove) return store.remove('config','launch:'+id);
        const executable = item.type==='game';
        const result = await dialog.showOpenDialog(window(),{
          title:executable?'Elegir ejecutable del juego':'Elegir archivo multimedia',
          properties:['openFile'], filters:executable ? [] : [{name:'Multimedia',extensions:['mp4','mkv','webm','avi','m4v','mov','pdf','epub','cbz','cbr','mp3','flac','m4b']}]
        });
        if (result.canceled) return;
        const file = result.filePaths[0];
        if (executable) {
          if (process.platform==='win32' && !/\.exe$/i.test(file)) throw Error('Selecciona un archivo EXE.');
          await fs.access(file,fs.constants.X_OK).catch(()=>{throw Error('El archivo necesita permiso de ejecución.');});
        } else if (!/\.(mp4|mkv|webm|avi|m4v|mov|pdf|epub|cbz|cbr|mp3|flac|m4b)$/i.test(file)) throw Error('Formato de archivo incompatible.');
        if(part!==undefined){
          store.put('config','parts:'+id,{...store.get('config','parts:'+id),[part]:file});
        }else store.put('config','launch:'+id,{file,type:item.type});
        return path.basename(file);
      },
      'media-parts':id=>Object.fromEntries(Object.entries(store.get('config','parts:'+id)||{}).map(([key,file])=>[key,path.basename(file)])),
      'open-part':async({id,part})=>{
        const file=store.get('config','parts:'+id)?.[part];
        if(typeof file!=='string'||!['anime','series','manga'].includes(store.get('library',id)?.type))throw Error('Archivo no disponible.');
        const error=await shell.openPath(file);
        if(error)throw Error(error);
      },
      'open-media':async id=>{
        const link = store.get('config','launch:'+id);
        if (!link || link.type==='game' || link.type!==store.get('library',id)?.type) throw Error('Vincula un archivo.');
        const error = await shell.openPath(link.file);
        if (error) throw Error(error);
      },
      'play-game':async ({id,steam})=>{
        const item = game(id);
        if (sessions.has(id)) return finish(id);
        if(store.get('config','session:'+id))throw Error('Revisa la sesión interrumpida en Inicio.');
        const link = store.get('config','launch:'+id);
        if (steam==='playnite') {
          const guid=item.copies.filter(copy=>!copy.missing&&!copy.id.startsWith('heronite/'))
            .map(copy=>copy.id.split('/').pop()).find(id=>/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id));
          if (!guid) throw Error('Identificador de Playnite no disponible.');
          await shell.openExternal('playnite://playnite/start/'+guid);
          begin(id,Date.now());
        } else if (steam || link?.type!=='game') {
          if (!/^[1-9]\d{0,9}$/.test(item.steamId)) throw Error('Elige un ejecutable para jugar.');
          await shell.openExternal('steam://rungameid/'+item.steamId);
          begin(id,Date.now());
        } else if (link.kind==='lutris'||link.kind==='heroic') {
          const prefix=link.kind==='lutris'?'lutris:rungameid/':'heroic://launch/';
          await shell.openExternal(prefix+link.target);
          begin(id,Date.now());
        } else {
          const flatpak=link.kind==='flatpak';
          const file=flatpak?'/usr/bin/flatpak':link.file;
          const env = {...process.env};
          for (const name of ['APPIMAGE','APPDIR','OWD','LD_LIBRARY_PATH','ELECTRON_RUN_AS_NODE']) delete env[name];
          const child = spawn(file,flatpak?['run',link.target]:[],{cwd:path.dirname(file),stdio:'ignore',detached:true,env});
          await new Promise((resolve,reject)=>{
            child.once('error',()=>reject(Error('No se pudo iniciar el juego. Revisa la ruta y los permisos.')));
            child.once('spawn',resolve);
          });
          const start = Date.now();
          begin(id,start);
          child.once('exit',()=>{if(sessions.get(id)===start) finish(id);});
          child.unref();
        }
      },
      'full-screen':()=>window().setFullScreen(!window().isFullScreen()),
    }
  };
}
module.exports = {desktopActions};
