const { app, BrowserWindow, ipcMain, dialog, shell, safeStorage, nativeImage, protocol, session } = require('electron');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { openStore, stripText, categoryScope, gameCopyPrefix } = require('./store.cjs');
const { createApi, MAL_REDIRECT } = require('./api.cjs');
const { catalog, catalogSelection, embeddedPoster, fromMalXml } = require('./export.cjs');
const { scheme, entry, serveRenderer } = require('./renderer.cjs');
const { createGameLibraryLink } = require('./game-library-link.cjs');
const { fromHeronite } = require('./heronite.cjs');
const { copyCovers, coverName } = require('./covers.cjs');
const { createCoverLookup } = require('./online-covers.cjs');
const { searchComparison } = require('./price-comparison.cjs');
const { findSteamInstalls, steamRoots } = require('./steam-installs.cjs');
const { API_KEYS, API_BACKUP_LIMIT, validateBackupPassword, collectApiKeys, encryptApiKeys, decryptApiKeys, applyApiKeys } = require('./api-key-backup.cjs');

const {compress,decode,validateSize,recycle}=require('./recovery.cjs');
const {record,advance}=require('./activity.cjs');
const {summary}=require('./catalog.cjs');
const capture = process.argv.includes('--capture') && !app.isPackaged;
const smoke = process.argv.includes('--check-startup');
protocol.registerSchemesAsPrivileged([{ scheme, privileges:{ standard:true, secure:true, supportFetchAPI:true } }]);
if (!capture && !smoke && !app.requestSingleInstanceLock()) {
  app.quit();
  return;
}
const sessionDirectory = smoke || capture
  ? fs.mkdtempSync(path.join(app.getPath('temp'), 'vitrio-renderer-'))
  : path.join(app.getPath('userData'), 'chromium');
fs.mkdirSync(sessionDirectory, { recursive:true });
app.setPath('sessionData',sessionDirectory);
const approvedHosts = new Set(['superduperbundle.com','store.steampowered.com','www.gog.com','myanimelist.net','www.themoviedb.org','developer.themoviedb.org','www.omdbapi.com','www.tvmaze.com','frankfurter.dev','www.cheapshark.com','github.com','dev.twitch.tv','console.cloud.google.com','www.igdb.com','openlibrary.org']);
const rendererRoot = path.join(app.getAppPath(), 'dist');
let win;
let store;
let api;
let secrets;
let gameLibrary;
let lookupCover, artwork, desktop,discord;
const dataRoots = [path.join(process.env.XDG_DATA_HOME || path.join(app.getPath('home'),'.local','share'),'heronite'),
  path.join(app.getPath('appData'),'heronite'),path.join(app.getPath('appData'),'Heronite')];
async function migrateSteam() {
  const ids = new Set();
  for (const root of await steamRoots(process.platform)) {
    if (!root) continue;
    const files = await fsp.readdir(path.join(root,'appcache','librarycache')).catch(()=>[]);
    for (const name of files) if (/^\d+$/.test(name)) ids.add(name);
  }
  for (const root of dataRoots) {
    try {
      const data = JSON.parse(await fsp.readFile(path.join(root,'local_library','library.json'),'utf8'));
      for (const key of Object.keys(data.games||{})) if (/^steam_\d+$/.test(key)) ids.add(key.slice(6));
    } catch { /* Optional local library. */ }
  }
  require('./artwork.cjs').recoverSteamIds(store,ids);
}

async function checkpoint(force=false) {
  if(smoke||capture)return;
  const directory = path.join(app.getPath('userData'),'backups');
  await fsp.mkdir(directory,{recursive:true});
  const name = 'vitrio-'+new Date().toISOString().slice(0,10)+'.json';
  const files = (await fsp.readdir(directory)).filter(file=>/^vitrio-\d{4}-\d{2}-\d{2}\.json$/.test(file)).sort();
  if (force || (!files.includes(name) && store.db.prepare('SELECT 1 FROM library LIMIT 1').get())) {
    const file=force?'manual-'+Date.now()+'.vitrio':name;
    const items=await require('./backup-worker.cjs').writeBackup({
      source:path.join(app.getPath('userData'),'library.sqlite'),file:path.join(directory,file),compressed:force
    });
    store.put('config','lastBackup',{at:Date.now(),file,items});
    if(!force)for (const file of files.slice(0,Math.max(0,files.length-(store.settings().retention||7)+1))) await fsp.unlink(path.join(directory,file));
  }
}
let linkedInstalls = new Set();
let steamInstalls = new Set();
let steamScan;
let gameImportGeneration = 0;
let closing = false;
let transferringKeys = false;
const coversRoot = path.join(app.getPath('userData'), 'covers');

function playniteDefaultFile() {
  if (process.platform !== 'win32' || !process.env.LOCALAPPDATA) return undefined;
  return path.join(process.env.LOCALAPPDATA, 'VitrioBridge', 'playnite-export.json');
}

function credentials(dir) {
  const file = path.join(dir,'credentials.bin');
  const persistent = !capture && !smoke && safeStorage.isEncryptionAvailable() && safeStorage.getSelectedStorageBackend?.() !== 'basic_text';
  let values = {};
  if (persistent && fs.existsSync(file)) {
    try { values = JSON.parse(safeStorage.decryptString(fs.readFileSync(file))); } catch { /* Volver a autorizar. */ }
  }
  function setMany(changes) {
    const next = { ...values };
    for (const [name,value] of Object.entries(changes)) {
      if (value) next[name] = value;
      else delete next[name];
    }
    if (persistent) {
      const temp = file + '.' + randomUUID() + '.tmp';
      try {
        fs.writeFileSync(temp, safeStorage.encryptString(JSON.stringify(next)), { mode:0o600 });
        fs.renameSync(temp, file);
      } finally {
        fs.rmSync(temp,{force:true});
      }
    }
    values = next;
  }
  return {persistent,get:(name)=>values[name],set:(name,value)=>setMany({[name]:value}),setMany};
}

function openExternal(value) {
  const url = new URL(value);
  if (url.protocol !== 'https:' || !approvedHosts.has(url.hostname) || url.username || url.password) throw Error('Enlace externo no permitido.');
  return shell.openExternal(url.href);
}

let backupError='';
const validPaths=new Set();
async function scanLinks(){
  const links=store.db.prepare("SELECT data FROM config WHERE id GLOB 'launch:*'").all().map(row=>JSON.parse(row.data)).filter(link=>link.file);
  const paths=new Set();
  for(let i=0;i<links.length;i+=12)await Promise.all(links.slice(i,i+12).map(async link=>{
    if((await fsp.stat(link.file).catch(()=>null))?.isFile())paths.add(link.file);
  }));
  if(installsChanged(validPaths,paths)){validPaths.clear();paths.forEach(file=>validPaths.add(file));libraryChanged();}
}
function snapshot({type,page}={}) {
  const paged=type&&Number.isSafeInteger(page)&&store.db.prepare('SELECT 1 FROM cards WHERE type=? LIMIT 1 OFFSET 300').get(type)
    ?store.catalog.browse(type,page):null;
  const paths = new Map(store.db.prepare("SELECT id,data FROM config WHERE id GLOB 'launch:*'").all()
    .map(row=>[row.id.slice(7),JSON.parse(row.data)]));
  const cachedArt = new Map(store.db.prepare("SELECT id,data FROM config WHERE id GLOB 'online-cover:game:*'").all()
    .map(row=>[row.id.slice('online-cover:'.length),coverName(JSON.parse(row.data).file)]));
  const account=api.account();
  const pending = store.all('pending').filter((entry) => entry.account === account?.id);
  return {
    backupError,interrupted:store.db.prepare("SELECT data FROM config WHERE id GLOB 'session:*'").all().map(r=>JSON.parse(r.data)).filter(s=>!desktop.sessions.has(s.id)),
    pagination:paged?{total:paged.total,position:paged.position,franchises:paged.franchises,shops:paged.shops}:null,
    items:(paged?.items??store.catalog.cards(type)).map((item) => {
      const link = paths.get(item.id);
      if (link?.type===item.type) item.linkedFile = link.kind ? link.kind+' · '+link.target : path.basename(link.file);
      if (item.type !== 'game') return item;
      item.cachedArt = cachedArt.get(item.id);
      item.running = desktop.sessions.has(item.id);
      item.started=desktop.sessions.get(item.id);
      const steam = steamInstalls.has(item.steamId);
      const copies = item.copies.map((copy) => ({
        ...copy, installed:!copy.missing && (copy.source === 'Steam' && item.steamId ? steam : linkedInstalls.has(copy.id)),
      }));
      const installedSources = copies.filter((copy) => copy.installed).map((copy) => copy.source);
      if (link?.file && item.linkedFile && validPaths.has(link.file)) installedSources.push('Local');
      if (steam && !installedSources.includes('Steam')) installedSources.push('Steam');
      return { ...item, copies, installedSources };
    }), lists:store.all('lists'), settings:store.settings(),
    account, configured:api.credentials(), redirect:MAL_REDIRECT,
    api:api.status(), playnite:store.get('config','lastPlaynite'), lastSync:store.get('config','malSync'),lastManga:store.get('config','malSync:manga'),
    heronite:store.get('config','lastHeronite'), gameLibrarySource:gameLibrary.source(), capture, linux:process.platform==='linux', windows:process.platform==='win32', version:app.getVersion(),
    conflicts:pending.filter((entry) => entry.conflict),
    queued:Object.fromEntries(['anime','manga'].map((type) => [type,pending.filter((entry) => entry.id.startsWith(type + ':mal:')).length])),
  };
}
async function atomicWrite(filename, value) {
  const temp = filename + '.' + randomUUID() + '.tmp';
  try { await fsp.writeFile(temp, value, { mode:0o600 }); await fsp.rename(temp, filename); }
  finally { await fsp.rm(temp, { force:true }); }
}
async function readFile(filename,limit=48) {
  if ((await fsp.stat(filename)).size > limit * 1024 * 1024) throw Error('El archivo supera el límite de '+limit+' MB.');
  return fsp.readFile(filename);
}
function portablePoster(image) {
  const { width, height } = image.getSize();
  if (width < 32 || height < 32) return '';
  const scale = Math.min(1,240/width,360/height);
  const resized = scale === 1 ? image : image.resize({ width:Math.max(1,Math.round(width*scale)),height:Math.max(1,Math.round(height*scale)) });
  return 'data:image/jpeg;base64,' + resized.toJPEG(77).toString('base64');
}
async function catalogPosters(entries) {
  const covers = new Map();
  let budget = 32 * 1024 * 1024;
  for (const item of entries) {
    const local = item.customPoster?.startsWith('data:') ? portablePoster(nativeImage.createFromDataURL(item.customPoster)) : embeddedPoster(item.poster) ? portablePoster(nativeImage.createFromDataURL(item.poster)) : '';
    let poster = local;
    if (!poster && item.type === 'game') {
      const cached = store.get('config','online-cover:' + item.id)?.file;
      const filenames = [...item.copies.filter((copy) => !copy.missing).map((copy) => copy.cover),cached];
      for (const file of new Set(filenames.map(coverName).filter(Boolean))) {
        const source = path.join(coversRoot,file);
        const stat = await fsp.lstat(source).catch(() => null);
        if (!stat?.isFile() || stat.size > 1024*1024) continue;
        const buffer = await fsp.readFile(source).catch(() => null);
        if (buffer) poster = portablePoster(nativeImage.createFromBuffer(buffer));
        if (poster) break;
      }
    }
    if (poster && poster.length <= budget) {
      budget -= poster.length;
      covers.set(item.id,poster);
    }
    if (budget < 1024) break;
  }
  return covers;
}
function libraryChanged() {
  if (win && !win.webContents.isDestroyed()) win.webContents.send('vitrio:library-changed');
}
function installsChanged(previous, next) {
  return previous.size !== next.size || [...next].some((id) => !previous.has(id));
}
function refreshSteamInstalls() {
  if (capture || smoke) return;
  steamScan ??= steamRoots(process.platform).then(findSteamInstalls).then((next) => {
    const changed = installsChanged(steamInstalls,next);
    steamInstalls = next;
    if (changed) libraryChanged();
  }).finally(() => { steamScan = undefined; });
  return steamScan;
}
function refreshGameInstalls() {
  return Promise.all([gameLibrary.refresh(),refreshSteamInstalls(),scanLinks()]);
}
async function importGameFile(filename, provider, isCurrent) {
  const text = (await readFile(filename)).toString('utf8').replace(/^\uFEFF/,'');
  if (!isCurrent()) return;
  const parsed = JSON.parse(text);
  artwork?.reset();
  const input = provider === 'heronite' ? fromHeronite(parsed) : parsed;
  if (provider === 'playnite' && input?.complete === true && Array.isArray(input.games) && input.games.length <= 100000) {
    await copyCovers(filename,coversRoot,input.games,isCurrent);
  }
  if (!isCurrent()) return;
  if (provider==='heronite' && store.get('config','heronite:collection')?.importedAt===Date.parse(input.generatedAt))
    require('./artwork.cjs').recoverSteamIds(store,input.games.map(game=>game.steamId).filter(Boolean));
  const result = provider === 'heronite' ? store.heroniteImport(input,text) : store.playniteImport(input,text);
  const prefix = gameCopyPrefix(provider,input.libraryId);
  const installs = new Set(input.games.filter((game) => game.installed === true)
    .map((game) => prefix + stripText(game.id,240)));
  if (!result.unchanged) libraryChanged();
  return { result, installs };
}
function setLinkedInstalls(next) {
  const changed = installsChanged(linkedInstalls,next);
  linkedInstalls = next;
  if (changed) libraryChanged();
}
async function refreshLinkedFile(file, isCurrent, provider) {
  try {
    const imported = await importGameFile(file,provider,isCurrent);
    if (imported && isCurrent()) setLinkedInstalls(imported.installs);
  } catch (error) {
    if (isCurrent() && error.code === 'ENOENT') setLinkedInstalls(new Set());
    throw error;
  }
}
async function chooseFile(name, extensions, defaultPath) {
  const result = await dialog.showOpenDialog(win,{ defaultPath, properties:['openFile'], filters:[{ name, extensions }] });
  return result.canceled ? null : result.filePaths[0];
}
function updateApiKeys(values) {
  if (applyApiKeys(secrets,values)) store.transaction(() => {
    store.remove('config','malSync');
    store.remove('config','malSync:manga');
  });
}
async function transferApiKeys(action,password) {
  validateBackupPassword(password);
  if (transferringKeys) throw Error('Ya hay una transferencia de claves en curso.');
  transferringKeys = true;
  const filename = 'vitrio-respaldo.vitrio-keys';
  const label = 'Claves cifradas de Vitrio';
  const extension = 'vitrio-keys';
  const smokeFile = path.join(sessionDirectory,filename);
  try {
    if (action === 'export') {
      const values = collectApiKeys(secrets);
      const count = Object.keys(values).length;
      if (!count) throw Error('Configura una clave de API antes de exportar.');
      const destination = smoke ? {canceled:false,filePath:smokeFile} :
        await dialog.showSaveDialog(win,{title:'Exportar claves de API',defaultPath:filename,filters:[{name:label,extensions:[extension]}]});
      if (destination.canceled || !destination.filePath) return null;
      await atomicWrite(destination.filePath,await encryptApiKeys(values,password));
      return count;
    }
    const chosen = smoke ? smokeFile : await chooseFile(label,[extension]);
    if (!chosen) return null;
    const file = await fsp.open(chosen,'r');
    let values;
    try {
      const stat = await file.stat();
      if (!stat.isFile() || stat.size > API_BACKUP_LIMIT) throw Error('El archivo de claves no es válido o supera el tamaño permitido.');
      values = await decryptApiKeys(await file.readFile('utf8'),password);
    } finally { await file.close(); }
    updateApiKeys(values);
    return Object.keys(values).length;
  } finally {
    transferringKeys = false;
  }
}
function seriesSource({id, provider, externalId}) {
  const item = id ? store.get('library',id) : { type:'series', provider, externalId:String(externalId || '') };
  if (item?.type !== 'series' || !['tmdb','tvmaze'].includes(item.provider) || !/^\d{1,15}$/.test(item.externalId)) throw Error('Serie de catálogo inválida.');
  return item;
}
const releases=require('./releases.cjs');
let checkReleases;
const episodic=item=>['anime','series'].includes(item.type);
async function finish(item){
  if(!episodic(item))throw Error('Tipo de ficha inválido.');
  return releases.complete(item,await releases.available(api,item));
}
const handlers = {
  'complete-preview':finish,
  'check-releases':type=>checkReleases(type,true),
  'score-set':({id,score})=>store.transaction(()=>{
    const item=store.get('library',id);
    if(!item||!Number.isInteger(score)||score<0||score>10)throw Error('Calificación inválida.');
    const saved=store.saveItem({...item,score});
    api.saveProgress(saved,item);
    return saved.score;
  }),
  snapshot,
  'session-edit':({id,at,minutes})=>store.transaction(()=>{
    const item=store.get('library',id);
    const session=item?.history?.find(row=>row.at===at);
    if(item?.type!=='game'||!session||!Number.isInteger(minutes)||minutes<0||minutes>100000)throw Error('Sesión inválida.');
    item.playMinutes=Math.max(0,item.playMinutes-session.minutes+minutes);
    session.minutes=minutes;
    return store.saveItem(item,false);
  }),
  'item-detail':id=>store.get('library',id),
  'catalog-page':({ids,offset})=>store.catalog.page(ids,offset).map(({id,description,gameInfo,notes})=>({id,description:description||gameInfo?.summary||notes||''})),
  'activity':({from,to})=>store.catalog.activity(from,to),
  'advance':id=>store.transaction(()=>summary(advance(store,api,id))),
  'favorite-set': ({ id, value }) => {
    const item = store.get('library',id);
    if (item?.type !== 'game' || typeof value !== 'boolean') throw Error('Juego o favorito inválido.');
    const result=store.saveItem({...item,favorite:value,favoriteOverride:value});
    return {favorite:result.favorite,favoriteOverride:result.favoriteOverride};
  },
  'mal-review':type=>api.review(type),
  'backups-open':async ()=>{
    const dir=path.join(app.getPath('userData'),'backups');
    await fsp.mkdir(dir,{recursive:true});
    return shell.openPath(dir);
  },
  'bulk-edit':async({ids,patch})=>{
    const completed=new Map();
    if(patch.status==='finished')for(const id of new Set(ids)){
      const item=store.get('library',id);
      if(item&&episodic(item))completed.set(id,await finish(item));
    }
    return store.transaction(()=>{
      for (const id of new Set(ids)) {
        const item=store.get('library',id);
        if (!item) continue;
        const changes={};
        for (const field of ['favorite','archived','franchise']) if (Object.hasOwn(patch,field)) changes[field]=patch[field];
        if (patch.tag) changes.tags=[...(item.tags||[]),patch.tag];
        if (patch.status) changes.status=patch.status;
        const done=completed.get(id);
        if(done&&item.touched!==done.touched)throw Error('La ficha cambió. Repite la selección.');
        const saved=store.saveItem(record({...(done||item),...changes},item));
        if (patch.status) api.saveProgress(saved,item);
      }
    });
  },
  'item-save': async (input) => {
    const itemId=input.provider&&input.provider!=='manual'&&input.externalId?[input.type,input.provider,input.externalId].join(':'):input.id;
    const original=itemId&&store.get('library',itemId);
    if(input.type==='movie'&&!original&&!input.status)input.status='finished';
    if(episodic(input)&&input.status==='finished'){
      if(original?.status!=='finished'||input.finishRequested){
        if(original?.newEpisodes&&!input.finishRequested)throw Error('Hay episodios nuevos. Vuelve a abrir la ficha.');
        input=await finish(input);
      }else if(!releases.supported(input)&&releases.hasNew(input,releases.localSnapshot(input))){
        input.status='watching';input.newEpisodes=true;
      }
    }
    return store.transaction(()=>{
      const previous=itemId&&store.get('library',itemId);
      if(episodic(input)&&previous?.touched!==original?.touched)throw Error('La ficha cambió. Vuelve a abrirla.');
      input.touched=Date.now();
      if(previous&&input.type==='game'&&input.targetPrice===previous.targetPrice)input.targetCurrency=previous.targetCurrency;
      else if(input.type==='game')input.targetCurrency=store.settings().currency;
      if(input.summaryOnly)throw Error('Vuelve a abrir la ficha para editarla.');
      input=record(input,previous);
      if(previous?.type==='game'){
        for(const key of ['sessions','lastPlayed','playMinutes'])input[key]=previous[key];
      }
      if (previous?.type==='game' && previous.steamId!==input.steamId) store.remove('config','online-cover:'+input.id);
      const item = store.saveItem(input);
      api.saveProgress(item, previous);
      return item;
    });
  },
  'trash-list':()=>store.db.prepare("SELECT id,data FROM config WHERE id GLOB 'trash:*'").all().map(row=>{
    const {item,at}=JSON.parse(row.data);
    return {id:row.id,title:item.title,type:item.type,at,executable:item.type==='game'&&!!JSON.parse(row.data).link};
  }).sort((a,b)=>b.at-a.at),
  'trash-recover':async({key,link})=>{
    store.transaction(()=>recycle(store).recover(key,link===true));
    await scanLinks();
  },
  'trash-empty':()=>store.db.exec("DELETE FROM config WHERE id GLOB 'trash:*'"),
  'item-delete':id=>store.transaction(()=>{
    if(store.get('config','session:'+id))throw Error('Finaliza la sesión antes de borrar la ficha.');
    recycle(store).discard(id);
  }),
  'list-save': (input) => store.saveList(input),
  'list-delete': (id) => store.remove('lists',id),
  'settings-save':input=>{
    const settings=store.saveSettings(input);
    discord.refresh(desktop.sessions);
    return settings;
  },
  'discord-status':()=>discord.status(),
  'discord-set':client=>{
    if(client==='')store.remove('config','discord');
    else if(typeof client==='string'&&/^\d{17,20}$/.test(client))store.put('config','discord',client);
    else throw Error('Escribe el ID de aplicación de Discord.');
    discord.refresh(desktop.sessions);
    return discord.status();
  },
  'secret-save': ({ name, value }) => {
    if (!API_KEYS.includes(name)) throw Error('Credencial inválida.');
    updateApiKeys({[name]:stripText(value,2000)});
    return api.credentials();
  },
  'api-keys-export': ({password} = {}) => transferApiKeys('export',password),
  'api-keys-import': ({password} = {}) => transferApiKeys('import',password),
  authorize: () => api.authorization(),
  disconnect: () => api.disconnect(),
  'mal-sync': ({force,type,repair} = {}) => api.sync(force === true,type,repair===true),
  'conflict-resolve': ({id,choice,field}) => store.transaction(()=>api.resolveConflict(id,choice,field)),
  search: ({type, query, provider}) => api.search(type,query,provider),
  seasons: (input) => api.seasons(seriesSource(input)),
  episodes: (input) => api.episodes(seriesSource(input),input.season),
  'book-editions': (workId) => api.bookEditions(workId),
  'game-details': (id) => {
    const item = store.get('library',id);
    if (item?.type !== 'game') throw Error('Juego inválido.');
    return api.gameDetails(item.title);
  },
  'annual-export':async({year,image})=>{
    if(!Number.isInteger(year)||year<1900||year>9999||typeof image!=='string'||image.length>12000000||!image.startsWith('data:image/png;base64,'))throw Error('Resumen no válido.');
    const png=nativeImage.createFromDataURL(image);
    const {width,height}=png.getSize();
    if(width!==1200||height!==1440)throw Error('Tamaño del resumen incorrecto.');
    const result=smoke?{filePath:path.join(sessionDirectory,'annual.png')}:
      await dialog.showSaveDialog(win,{defaultPath:'Vitrio-'+year+'.png',filters:[{name:'Imagen PNG',extensions:['png']}]});
    if(result.canceled||!result.filePath)return false;
    await atomicWrite(result.filePath,png.toPNG());
    return true;
  },
  'price-history':input=>require('./prices.cjs').prices(store,input),
  'price-comparison': (input) => searchComparison(api,input),
  'price-offers': async (id) => {
    const details = await api.gameSearch.offers(id);
    return {...details,offers:details.offers.map((offer) => ({...offer,provider:'CheapShark'}))};
  },
  'game-cover': (id) => artwork.get(store.get('library',id)),
  'cover-retry': id=>artwork.get(store.get('library',id),true),
  'cover-report':async ()=>{
    const files = await fsp.readdir(coversRoot,{withFileTypes:true}).catch(()=>[]);
    let bytes=0;
    const names=new Set();
    for (const file of files) if (file.isFile() && coverName(file.name)) {
      names.add(file.name);
      bytes+=(await fsp.stat(path.join(coversRoot,file.name)).catch(()=>null))?.size||0;
    }
    const missing=[];
    let failed=0;
    for (const item of store.all('library')) {
      if (item.type!=='game'||item.customPoster||item.poster?.startsWith('data:')||item.copies.some(c=>names.has(c.cover))) continue;
      const state=store.get('config','online-cover:'+item.id);
      if (!names.has(state?.file)) missing.push(item.id);
      if (state?.retry) failed++;
    }
    return {bytes,missing,failed,files:names.size};
  },
  'price-cover': (steamId) => {
    if (typeof steamId !== 'string' || !/^\d{1,12}$/.test(steamId)) return null;
    return lookupCover({ id:'price:steam:' + steamId, type:'game', steamId });
  },
  'exchange-rates': () => api.exchangeRates(),
  'open-external': openExternal,
  'poster-pick': async () => {
    const file = await chooseFile('Imágenes',['png','jpg','jpeg','webp']);
    if (!file) return null;
    if ((await fsp.stat(file)).size > 16 * 1024 * 1024) throw Error('La portada supera el límite de 16 MB.');
    const original = nativeImage.createFromPath(file);
    if (original.isEmpty()) throw Error('La portada no es legible.');
    const size = original.getSize();
    const scale = Math.min(1, 360 / size.width, 540 / size.height);
    const image = original.resize({ width:Math.max(1,Math.round(size.width * scale)), height:Math.max(1,Math.round(size.height * scale)) });
    return image.toDataURL();
  },
  'game-library-import': async ({provider, watch} = {}) => {
    if (!['playnite','heronite'].includes(provider)) throw Error('Biblioteca de juegos inválida.');
    const generation = gameImportGeneration;
    const isCurrent = () => generation === gameImportGeneration;
    const standard = provider === 'playnite' && playniteDefaultFile() || undefined;
    const file = watch === true && standard && fs.existsSync(standard) ? standard :
      await chooseFile(provider === 'heronite' ? 'Exportación de Heronite' : 'Exportación de Playnite',['json'],standard);
    if (!file || !isCurrent()) return null;
    const imported = await importGameFile(file,provider,isCurrent);
    if (!imported || !isCurrent()) return null;
    if (watch === true) {
      gameLibrary.connect(file,provider);
      setLinkedInstalls(imported.installs);
      void gameLibrary.refresh();
    }
    return imported.result;
  },
  'game-library-stop': () => {
    gameImportGeneration++;
    gameLibrary.disconnect();
    setLinkedInstalls(new Set());
  },
  'game-installs-refresh': refreshGameInstalls,
  'category-clear': async ({category} = {}) => {
    categoryScope(category);
    if(category==='game'&&desktop.sessions.size)throw Error('Finaliza las sesiones antes de borrar.');
    await checkpoint(true);
    if (api.isSyncing(category)) throw Error('Espera a que termine la sincronización de esta sección.');
    const count = store.clearCategory(category);
    if (category === 'game') {
      gameImportGeneration++;
      gameLibrary.stop();
      setLinkedInstalls(new Set());
    }
    libraryChanged();
    return count;
  },
  'mal-xml': async () => {
    const file = await chooseFile('Exportación de MyAnimeList',['xml','gz']);
    if (!file) return null;
    const imported = fromMalXml(await readFile(file));
    store.transaction(() => imported.forEach(store.saveItem));
    return imported.length;
  },
  'backup-import': async ({category,mode='merge'} = {}) => {
    const scope = categoryScope(category);
    const file=await chooseFile('Respaldo Vitrio',['json','vitrio']);
    if(!file)return null;
    const data=await decode(await readFile(file,512));
    const preview=openStore(':memory:');
    let check,existing;
    try{
      check=preview.restore(data,scope);
      existing=preview.catalog.cards().filter(row=>store.get('library',row.id)).length;
    } finally {preview.db.close();}
    const target=scope||data.category;
    if(mode==='replace'&&!target)throw Error('Selecciona una categoría para reemplazar.');
    const confirmation=await dialog.showMessageBox(win,{type:'question',buttons:['Cancelar','Restaurar'],defaultId:0,cancelId:0,
      message:'Revisar restauración · '+(target||'Todas las categorías'),
      detail:(check.items-existing)+' nuevas · '+existing+' existentes · '+check.lists+' listas. '+
      ({merge:'Se actualizarán las fichas coincidentes.',missing:'Se conservarán las fichas existentes.',replace:'Se borrará la categoría actual y su papelera antes de importar.'})[mode]});
    if(!confirmation.response)return null;
    await checkpoint(true);
    if(desktop.sessions.size||api.isSyncing('anime')||api.isSyncing('manga'))throw Error('Termina las sesiones y la sincronización antes de restaurar.');
    const result=store.restore(data,scope,mode);
    discord.refresh(desktop.sessions);
    if(mode==='replace'&&target==='game'){gameImportGeneration++;gameLibrary.stop();setLinkedInstalls(new Set());}
    return result;
  },
  export: async ({format,category,listId,posters,remote}) => {
    if (!['json','html','vitrio'].includes(format)) throw Error('Formato inválido.');
    const scope = categoryScope(category);
    const filename = format !== 'html' ? 'vitrio-respaldo' : 'vitrio-coleccion';
    const save = await dialog.showSaveDialog(win,{ defaultPath:[filename,scope].filter(Boolean).join('-') + '.' + format, filters:[{name:format.toUpperCase(),extensions:[format]}] });
    if (save.canceled || !save.filePath) return null;
    const backup = store.backup(scope);
    if (format !== 'html') {
      if (posters) {
        const images=await catalogPosters(backup.library);
        for (const item of backup.library) {
          if (!item.customPoster && images.has(item.id)) item.customPoster=images.get(item.id);
        }
      }
      const bytes=validateSize(backup);
      await atomicWrite(save.filePath,format==='vitrio'?await compress(bytes):bytes);
    }
    else {
      const {entries} = catalogSelection(backup,listId);
      const images = posters === true ? await catalogPosters(entries) : new Map();
      await atomicWrite(save.filePath,catalog(backup,{listId,posters:images,remote:remote === true}));
    }
    return true;
  },
};

if (capture) {
  handlers.capture = async (name) => {
    if (!['videojuegos','configuracion','anime','manga','cine','series','libros','exportacion','catalogo'].includes(name)) throw Error('Vista inválida.');
    const directory = path.resolve(__dirname,'../docs/imagenes');
    await fsp.mkdir(directory,{recursive:true});
    const picture = name === 'catalogo' ? await captureCatalog() : await win.webContents.capturePage();
    await atomicWrite(path.join(directory,name + '.png'),picture.toPNG());
    return true;
  };
  handlers['capture-exit'] = () => app.quit();
}

async function captureCatalog() {
  const backup = store.backup();
  const atlas = nativeImage.createFromPath(path.resolve(__dirname,'../frontend/src/demo-art.png'));
  const width = Math.floor(atlas.getSize().width/4);
  const height = Math.floor(atlas.getSize().height/2);
  const posters = new Map(backup.library.filter((item)=>item.demo!==null).map((item)=>[item.id,portablePoster(atlas.crop({
    x:(item.demo%4)*width,y:Math.floor(item.demo/4)*height,width,height,
  }))]));
  const file = path.join(sessionDirectory,'vitrio-catalog-demo.html');
  await atomicWrite(file,catalog(backup,{posters}));
  const preview = new BrowserWindow({width:1440,height:960,show:false,
    webPreferences:{contextIsolation:true,nodeIntegration:false,sandbox:true}});
  try {
    await preview.loadFile(file);
    const verified = await preview.webContents.executeJavaScript(`(async () => {
      await Promise.all([...document.images].slice(0,12).map(image => image.decode()));
      const search = document.getElementById('query');
      search.value = 'estacion boreal';
      search.dispatchEvent(new Event('input'));
      const matches = document.getElementById('total').textContent === '1 título';
      search.value = '';
      search.dispatchEvent(new Event('input'));
      return matches;
    })()`);
    if (!verified) throw Error('No se pudo filtrar el catálogo HTML de ejemplo.');
    return await preview.webContents.capturePage();
  } finally { preview.destroy(); }
}

async function createWindow(uiSession) {
  win = new BrowserWindow({
    width:1440,height:960,minWidth:780,minHeight:620,title:'Vitrio',backgroundColor:'#101512',
    autoHideMenuBar:true,show:false,
    webPreferences:{session:uiSession,preload:path.join(__dirname,'preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true},
  });
  win.webContents.setWindowOpenHandler(() => ({ action:'deny' }));
  win.webContents.on('will-navigate',(event) => event.preventDefault());
  if (!smoke) win.once('ready-to-show',() => win.show());
  win.on('focus',() => { void refreshGameInstalls(); });
  win.on('closed',() => { win = null; closing = true; });
  await win.loadURL(entry);
  if (smoke) {
    const ready = await win.webContents.executeJavaScript(
      "(async () => {" +
      " const find = () => document.querySelector('button[aria-label=\"Marcar favorito Juego de prueba\"]');" +
      " for (let i=0; i<30 && !find(); i++) await new Promise(resolve => setTimeout(resolve,100));" +
      " if (!find()) return false; find().click();" +
      " for (let i=0; i<30; i++) {" +
      "   const result = await window.vitrio.call('snapshot');" +
      "   if (result.ok && result.data.items[0]?.favorite && document.querySelector('button[aria-label=\"Quitar favorito Juego de prueba\"]')) return true;" +
      "   await new Promise(resolve => setTimeout(resolve,100));" +
      " } return false; })()"
    );
    if (!ready) throw Error('El instalador no pudo abrir la biblioteca o guardar un favorito.');
    const libraryFlows = await win.webContents.executeJavaScript(`(${async function () {
      const button = (text, scope = document) => [...scope.querySelectorAll('button')].find((element) => element.textContent.trim() === text);
      const openCard = (title) => document.querySelector(`button[aria-label="Abrir ${title}"]`);
      const fill = (input, value, event = 'input') => {
        input.value = value;
        input.dispatchEvent(new Event(event, { bubbles: true }));
      };
      async function until(check, message) {
        for (let i = 0; i < 40; i++) {
          const match = check();
          if (match) return match;
          await new Promise((resolve) => setTimeout(resolve, 75));
        }
        throw Error(message);
      }
      const search = async (query) => {
        const input = document.querySelector('.search input');
        fill(input, query);
        const submit = input.form.querySelector('button[type="submit"]');
        await until(() => !submit.disabled, 'El buscador acepta la consulta');
        input.form.requestSubmit(submit);
      };
      const imageReady = (selector) => {
        const image = document.querySelector(selector);
        if (!image) return false;
        image.loading = 'eager';
        return image.naturalWidth > 0;
      };

      await search('Juego de prueba');
      await until(() => {
        const text = document.querySelector('.result')?.textContent || '';
        return text.includes('Eneba de prueba') && text.includes('Fanatical de prueba') &&
          document.querySelectorAll('.price-candidates button').length === 2;
      }, 'Ofertas de ambos proveedores y dos ediciones');
      await until(() => imageReady('.price-candidates img'), 'Miniatura en el comparador');
      document.querySelectorAll('.price-candidates button')[1].click();
      await until(() => {
        const text = document.querySelector('.result')?.textContent;
        return text?.includes('Otra edición')&&!text.includes('Fanatical de prueba');
      },'Cambiar edición separa las ofertas');
      openCard('Juego de prueba').click();
      (await until(()=>button('Buscar en IGDB'),'Busca ficha detallada en IGDB')).click();
      (await until(()=>button('Elegir edición'),'Resultado de IGDB')).click();
      await until(()=>document.querySelector('.game-metadata')?.textContent.includes('Estudio de prueba'),'Muestra metadatos de la edición elegida');
      if (!button('▶ Jugar',document.querySelector('.dialog')) || !button('Vincular ejecutable')) throw Error('Faltan acciones de lanzamiento.');
      await until(() => !button('Guardar ficha')?.disabled,'Recupera los controles de la ficha');
      button('Guardar ficha').click();
      await until(() => !document.querySelector('.dialog')&&!document.querySelector('.toast')?.textContent.includes('Guardando'),'Guarda la ficha de juego');
      const clear = document.querySelector('.search button[aria-label="Limpiar búsqueda"]');
      if (!clear || clear.type !== 'button') throw Error('Falta el botón para limpiar la búsqueda.');
      clear.click();
      const searchInput = document.querySelector('.search input');
      await until(() => !searchInput.value && document.activeElement === searchInput && !document.querySelector('.result'),'La X limpia el campo y la comparación');

      button('Cine').click();
      await until(() => document.querySelector('h1')?.textContent === 'Cine', 'Abre Cine');
      button('Viendo', document.querySelector('.filters')).click();
      await search('Otro nombre');
      await until(() => imageReady('.result .catalog-thumb img'), 'Miniatura de Cine');
      (await until(() => button('Agregar', document.querySelector('.result') ?? document), 'Resultado de Cine')).click();
      await until(()=>document.querySelector('.sheet select[aria-label="Estado"]')?.value==='finished','Cine propone Vista');
      const score=document.querySelector('[data-score]');
      const wheel=(input,deltaY)=>input.dispatchEvent(new WheelEvent('wheel',{deltaY,bubbles:true,cancelable:true}));
      wheel(score,100);
      await until(()=>score.value==='10','Rueda de 0 a 10');
      score.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowUp',bubbles:true,cancelable:true}));
      await until(()=>score.value==='0','Tecla de 10 a 0');
      button('Guardar ficha').click();
      await until(() => openCard('Película de prueba'), 'La película debe aparecer sin cambiar de sección');
      await until(() => !document.querySelector('.toast')?.textContent.includes('Guardando'), 'Termina de guardar Cine');

      const rate=document.querySelector('[aria-label="Calificar Película de prueba"]');
      rate.click();
      (await until(()=>button('9',document.querySelector('.score-menu')),'Calificación rápida')).click();
      await until(()=>rate.textContent.includes('9'),'Nota actualizada en la tarjeta');
      openCard('Película de prueba').click();
      await until(()=>document.querySelector('[data-score]')?.value==='9','Nota persistente');
      document.querySelector('.overlay').dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}));
      await until(()=>!document.querySelector('.sheet'),'Cierre fuera de la ficha');
      button('Series').click();
      (await until(() => openCard('Serie de prueba'), 'Biblioteca de series')).click();
      const dialog = await until(() => document.querySelector('.dialog'),'Ficha de serie');
      const season = await until(() => dialog.querySelector('select[aria-label="Temporada"]'), 'Temporadas válidas');
      if ([...season.options].map(({value})=>value).join() !== '1,2') throw Error('Sólo dos temporadas disponibles');
      fill(season,'2','change');
      const episode = await until(() => {
        const select = dialog.querySelector('select[aria-label="Episodio"]');
        return select?.options.length === 5 && !select.disabled && select;
      }, 'Episodios válidos');
      fill(episode,'4','change');
      (await until(()=>!button('Marcar solo este episodio')?.disabled&&button('Marcar solo este episodio'),'Activa marcado individual')).click();
      const counts = () => [...dialog.querySelectorAll('output')].map((output) => output.value).join(',');
      await until(() => counts() === '1,1','Marca solo un episodio');
      fill(episode,'2','change');
      button('Marcar hasta aquí').click();
      await until(() => counts() === '3,7','Completa T1 y T2 hasta E2 y preserva E4');
      button('Guardar ficha').click();
      await until(() => !document.querySelector('.dialog'), 'Guarda la serie');
      openCard('Serie de prueba').click();
      await until(() => document.querySelector('.dialog select[aria-label="Temporada"]')?.value === '2', 'Vuelve a abrir en la última temporada vista');
      fill(document.querySelector('.sheet select[aria-label="Estado"]'),'finished','change');
      await until(()=>[...document.querySelectorAll('.sheet output')].some(o=>o.value==='8'),'Terminar completa ambas temporadas');
      button('Guardar ficha').click();
      await until(()=>!document.querySelector('.sheet'),'Guarda serie completa');

      button('Anime').click();
      await until(() => button('Buscar en MyAnimeList'), 'Buscador de anime');
      if (button('Agregar título')) throw Error('Anime ofrece crear fichas manuales');
      await search('Anime de prueba');
      await until(() => imageReady('.result .catalog-thumb img'), 'Miniatura de Anime');
      (await until(() => button('Agregar', document.querySelector('.result') ?? document), 'Resultado de MyAnimeList')).click();
      const watched = await until(() => [...document.querySelectorAll('.dialog label')].find((label) => label.textContent.includes('Episodios vistos'))?.querySelector('input'), 'Editor de progreso de anime');
      fill(document.querySelector('.sheet select[aria-label="Estado"]'),'finished','change');
      await until(()=>watched.value==='8','Terminar marca ocho de doce episodios previstos');
      wheel(watched,100);
      await until(()=>watched.value==='7','La rueda reduce el avance');
      fill(watched, '3');
      button('Guardar ficha').click();
      await until(() => button('Editar progreso'), 'Anime guardado desde el catálogo');
      await until(() => !document.querySelector('.toast')?.textContent.includes('Guardando'), 'Termina de guardar Anime');

      for (const [section,title] of [['Manga','Manga de prueba'],['Libros','Libro de prueba']]) {
        button(section).click();
        await until(() => document.querySelector('h1')?.textContent === section,'Abre ' + section);
        await search(title);
        (await until(() => button('Agregar',document.querySelector('.result') ?? document),'Resultado de ' + section)).click();
        (await until(() => button('Guardar ficha'),'Ficha de ' + section)).click();
        await until(() => openCard(title),'Guarda ' + section);
        await until(() => !document.querySelector('.toast')?.textContent.includes('Guardando'),'Termina de guardar ' + section);
      }
      button('Configuración').click();
      const tabCheckbox = await until(() => [...document.querySelectorAll('.tab-choice')].find((row)=>row.textContent.trim()==='Anime')?.querySelector('input'),'Pestañas visibles');
      tabCheckbox.click();
      await until(() => !button('Anime',document.querySelector('nav')),'Oculta Anime de la barra');
      button('Exportación y respaldo').click();
      (await until(() => button('Exportar colección'),'Abre exportación')).click();
      const scope = await until(() => document.querySelector('[role="dialog"] select'),'Selector de categoría al exportar');
      fill(scope,'book','change');
      if (scope.value !== 'book' || !button('Exportar JSON') || !button('Exportar HTML')) throw Error('Falta exportación por categoría.');
      document.querySelector('.dialog button[aria-label="Cerrar"]').click();
      (await until(() => button('Restaurar JSON'),'Abre restauración')).click();
      const restore = await until(() => document.querySelector('[role="dialog"] select[aria-label="Categoría a restaurar"]'),'Selector de categoría al restaurar');
      if (![...restore.options].some((option) => option.value === 'series')) throw Error('Falta restauración por categoría.');
      document.querySelector('.dialog button[aria-label="Cerrar"]').click();
      fill(document.querySelector('[aria-label="Categoría a eliminar"]'),'movie','change');
      button('Eliminar datos…').click();
      (await until(() => button('Cancelar'),'Confirma el borrado por sección')).click();
      const kept = await window.vitrio.call('snapshot');
      if (!kept.data.items.some((item) => item.type === 'movie')) throw Error('Cancelar borró las fichas.');
      button('Eliminar datos…').click();
      (await until(() => button('Confirmar eliminación'),'Elige borrar Cine')).click();
      await until(() => !document.querySelector('.dialog'),'Termina de borrar Cine');
      const cleared = await window.vitrio.call('snapshot');
      if (cleared.data.items.some((item) => item.type === 'movie') || !cleared.data.items.some((item) => item.type === 'series')) {
        throw Error('El borrado no respetó la categoría elegida.');
      }
      button('APIs').click();
      (await until(() => button('Exportar claves'),'Exportar credenciales de prueba')).click();
      const pass = 'contraseña de prueba para migrar';
      const fields = await until(() => {
        const inputs = document.querySelectorAll('.dialog input[type="password"]');
        return inputs.length === 2 && inputs;
      },'Confirmación de contraseña');
      fields.forEach(input => fill(input,pass));
      (await until(() => !button('Guardar archivo cifrado')?.disabled && button('Guardar archivo cifrado'),'Guarda archivo cifrado')).click();
      await until(() => !document.querySelector('.dialog'),'Exportó credenciales');
      const removed = await window.vitrio.call('secret-save',{name:'igdbSecret',value:''});
      if (!removed.ok || removed.data.igdbSecret) throw Error('Elimina clave ficticia para probar restauración.');
      (await until(() => !button('Importar claves')?.disabled && button('Importar claves'),'Importar credenciales')).click();
      const importPassword = await until(() => document.querySelector('.dialog input[type="password"]'),'Contraseña de importación');
      fill(importPassword,pass);
      (await until(() => !button('Elegir archivo e importar')?.disabled && button('Elegir archivo e importar'),'Importa archivo cifrado')).click();
      await until(() => !document.querySelector('.dialog'),'Importó credenciales');
      button('Resumen anual').click();
      (await until(()=>!button('Exportar resumen PNG')?.disabled&&button('Exportar resumen PNG'),'Resumen anual')).click();
      await until(()=>document.body.innerText.includes('Imagen guardada'),'Exportación de resumen');
      (await until(()=>button('Modo consola'),'Abrir modo consola')).click();
      await until(()=>document.querySelector('.console .chosen'),'Seleccionar juego');
      button('Buscar',document.querySelector('.console')).click();
      await until(()=>document.querySelector('.keys'),'Teclado virtual');
      button('Listo').click();
      button('Salir',document.querySelector('.console')).click();
      await until(()=>!document.querySelector('.console'),'Salir de consola');
      const snapshot = await window.vitrio.call('snapshot');
      return snapshot.data.configured.igdbSecret && snapshot.data.settings.hiddenTabs.includes('anime') && snapshot.data.items.some((item) => item.provider === 'mal' && item.externalId === '41' && item.watched === 3);
    }})()`);
    if (!libraryFlows) throw Error('El instalador no pudo guardar el anime de catálogo con su progreso.');
  }
}

if (smoke) setTimeout(() => app.exit(1),25000).unref();
app.whenReady().then(async () => {
  const dir = app.getPath('userData');
  const uiSession = session.fromPartition('vitrio-ui', { cache:false });
  uiSession.protocol.handle(scheme, (request) => serveRenderer(rendererRoot, request, !smoke && !capture ? coversRoot : undefined,id=>store.get('library',id)));
  store = openStore(capture || smoke ? ':memory:' : path.join(dir,'library.sqlite'));
  secrets = credentials(dir);
  api = createApi(store,secrets,openExternal);
  checkReleases=releases.scheduleReleases(store,api,libraryChanged);
  if(!smoke&&!capture){
    const scan=()=>{
      if(!closing&&store.settings().autoEpisodes!==false)
        for(const type of ['anime','series'])checkReleases(type).catch(console.error);
    };
    const start=setTimeout(scan,15000),timer=setInterval(scan,3600000);
    app.once('before-quit',()=>{clearTimeout(start);clearInterval(timer);});
  }
  discord=require('./presence.cjs').presence(store);
  desktop = require('./desktop.cjs').desktopActions({store,dialog,shell,window:()=>win,notify:libraryChanged,
    sessionChanged:sessions=>{if(!closing)discord.refresh(sessions);}
  });
  app.once('before-quit',discord.disconnect);
  const bindFile=desktop.handlers['bind-file'];
  desktop.handlers['bind-file']=async input=>{const result=await bindFile(input);await scanLinks();return result;};
  Object.assign(handlers,desktop.handlers,require('./imports.cjs').importHandlers({store,chooseFile,readFile,checkpoint}),require('./maintenance.cjs').maintenance({
    store,root:coversRoot,sessions:desktop.sessions,backup:async()=>{await checkpoint(true);backupError='';}
  }));
  app.once('before-quit',desktop.close);
  if (!capture && !smoke) {
    void scanLinks().catch(console.error);
  }
  const coverSettings = {
    store, directory:coversRoot, findSteamId:api.gameSearch.coverSteamId,
    toThumbnail: (bytes) => {
      const source = nativeImage.createFromBuffer(bytes);
      const {width,height} = source.getSize();
      if (width < 32 || height < 32) return null;
      const scale = Math.min(1,320/width,480/height);
      return (scale < 1 ? source.resize({width:Math.max(1,Math.round(width*scale)),height:Math.max(1,Math.round(height*scale))}) : source).toJPEG(85);
    },
  };
  lookupCover = !capture && !smoke ? createCoverLookup(coverSettings) : () => null;
  artwork = !capture && !smoke ? require('./artwork.cjs').createArtwork({
    store,roots:dataRoots,directory:coversRoot,thumbnail:coverSettings.toThumbnail,lookup:lookupCover
  }) : {get:()=>null,reset:()=>{}};
  gameLibrary = createGameLibraryLink(store,refreshLinkedFile);
  if (capture) require('./demo.cjs').seed(store);
  if (smoke) {
    const empty = snapshot();
    if (empty.items.length || empty.account || empty.gameLibrarySource || empty.playnite || empty.heronite ||
        ['malClient', 'malSecret', 'tmdb', 'omdb', 'igdbClient', 'igdbSecret'].some((key) => empty.configured[key])) {
      throw Error('La instalación nueva contiene datos de una biblioteca o conexión previa.');
    }
    const poster = nativeImage.createFromBitmap(Buffer.alloc(40*60*4,255),{width:40,height:60}).toDataURL();
    store.saveItem({ id:'startup-check', type:'game', title:'Juego de prueba', steamId:'42', poster });
    store.saveItem({ type:'series', provider:'tvmaze', externalId:'1', title:'Serie de prueba' });
    store.saveSettings({currency:'USD',offline:true});
    const sample = {
      anime:{ type:'anime', provider:'mal', externalId:'41', title:'Anime de prueba', total:12 },
      movie:{ type:'movie', provider:'tmdb', externalId:'42', title:'Película de prueba' },
      manga:{ type:'manga', provider:'mal', externalId:'47', title:'Manga de prueba', totalChapters:12 },
      book:{ type:'book', provider:'openlibrary', externalId:'OL12W', title:'Libro de prueba', authors:['Autor de prueba'] },
    };
    api.search = async (type) => ({ data:[{...sample[type],poster}] });
    const episodes = [1,2,3,4].map((number)=>({number,title:'Episodio '+number}));
    api.animeAired=async()=>({data:8});
    api.seasons = async () => ({ data:[{number:1,episodes},{number:2,episodes}] });
    secrets.set('igdbClient','fixture-client');
    secrets.set('igdbSecret','fixture-secret');
    api.gameDetails = async () => ({ data:[{ id:'77',name:'Juego de prueba',edition:'Deluxe',date:'2025-02-01',poster,
      genres:['Aventura'],platforms:['PC'],developers:['Estudio de prueba'],publishers:['Editorial de prueba'] }] });
    api.prices = async () => ({data:[{
      name:'Juego de prueba',steamId:42,url:'https://superduperbundle.com/game/example/',
      offers:[{store_name:'Eneba de prueba',price:12,currency:'USD'}],
    },{
      name:'Juego de prueba',steamId:43,url:'https://superduperbundle.com/game/second-edition/',
      offers:[{store_name:'Otra edición',price:20,currency:'USD'}],
    }]});
    api.gameSearch.alternatives = async () => ({data:[{name:'Juego de prueba',steamId:'42',id:'17'}]});
    api.gameSearch.offers = async () => ({offers:[{
      store_name:'Fanatical de prueba',price:15,currency:'USD',url:'https://www.cheapshark.com/redirect?dealID=example',
    }]});
  }
  for (const [method,handler] of Object.entries(handlers)) {
    ipcMain.handle('vitrio:' + method,async (event,input) => {
      if (event.sender !== win?.webContents || event.senderFrame?.url !== entry) throw Error('Origen de solicitud inválido.');
      try { return { ok:true,data:await handler(input) }; }
      catch (error) {
        const message = error instanceof SyntaxError ? 'El archivo o la respuesta no tiene un formato válido.' : String(error?.message || 'Ocurrió un error.');
        return { ok:false,error:message };
      }
    });
  }
  gameLibrary.start();
  await createWindow(uiSession);
  if (smoke) app.exit(0);
  else if(!capture){
    if(store.settings().autoBackup!==false)void checkpoint().catch(e=>{backupError=e.message;libraryChanged();});
    void migrateSteam().then(()=>refreshGameInstalls()).catch(console.error);
  }
}).catch((error) => {
  if (closing) return;
  if (capture || smoke) console.error(error);
  else dialog.showErrorBox('Vitrio',String(error?.message || error));
  app.exit(1);
});
app.on('second-instance',() => { if (win?.isMinimized()) win.restore(); win?.show(); win?.focus(); });
app.on('window-all-closed',() => app.quit());
app.on('before-quit',() => { closing = true; gameLibrary?.stop(); });
