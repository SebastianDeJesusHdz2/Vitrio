const { app, BrowserWindow, ipcMain, dialog, shell, safeStorage, nativeImage, protocol, session } = require('electron');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { spawn } = require('node:child_process');
const { openStore, stripText } = require('./store.cjs');
const { createApi, MAL_REDIRECT } = require('./api.cjs');
const { catalog, fromMalXml } = require('./export.cjs');
const { scheme, entry, serveRenderer } = require('./renderer.cjs');
const { createPlayniteLink } = require('./playnite-link.cjs');
const { copyCovers } = require('./covers.cjs');
const { createCoverLookup } = require('./online-covers.cjs');
const { searchComparison } = require('./price-comparison.cjs');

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
const approvedHosts = new Set(['superduperbundle.com','store.steampowered.com','www.gog.com','myanimelist.net','www.themoviedb.org','developer.themoviedb.org','www.omdbapi.com','www.tvmaze.com','frankfurter.dev','www.cheapshark.com','github.com']);
const rendererRoot = path.join(app.getAppPath(), 'dist');
let win;
let store;
let api;
let secrets;
let playnite;
let lookupCover;
let localPlayniteId;
let closing = false;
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
  return {
    persistent,
    get: (name) => values[name],
    set(name,value) {
      const next = { ...values };
      if (value) next[name] = value;
      else delete next[name];
      if (persistent) {
        const temp = file + '.tmp';
        fs.writeFileSync(temp, safeStorage.encryptString(JSON.stringify(next)), { mode:0o600 });
        fs.renameSync(temp, file);
      }
      values = next;
    },
  };
}

function openExternal(value) {
  const url = new URL(value);
  if (url.protocol !== 'https:' || !approvedHosts.has(url.hostname) || url.username || url.password) throw Error('Enlace externo no permitido.');
  return shell.openExternal(url.href);
}

function snapshot() {
  return {
    items:store.all('library'), lists:store.all('lists'), settings:store.settings(),
    account:api.account(), configured:api.credentials(), redirect:MAL_REDIRECT,
    api:api.status(), playnite:store.get('config','lastPlaynite'), lastSync:store.get('config','malSync'),
    watchedFile:!!playnite.currentFile(), capture, version:app.getVersion(), localPlayniteId,
    conflicts:store.all('pending').filter((entry) => entry.conflict && entry.account === api.account()?.id),
    queued:store.all('pending').filter((entry) => entry.account === api.account()?.id).length,
  };
}
async function atomicWrite(filename, value) {
  const temp = filename + '.' + randomUUID() + '.tmp';
  try { await fsp.writeFile(temp, value, { mode:0o600 }); await fsp.rename(temp, filename); }
  finally { await fsp.rm(temp, { force:true }); }
}
async function readFile(filename) {
  if ((await fsp.stat(filename)).size > 48 * 1024 * 1024) throw Error('El archivo supera el límite de 48 MB.');
  return fsp.readFile(filename);
}
async function importPlaynite(filename, isCurrent = () => true) {
  const text = (await readFile(filename)).toString('utf8').replace(/^\uFEFF/, '');
  if (!isCurrent()) return;
  const input = JSON.parse(text);
  if (input.complete === true && Array.isArray(input.games) && input.games.length <= 100000) {
    await copyCovers(filename,coversRoot,input.games,isCurrent);
  }
  if (!isCurrent()) return;
  const result = store.playniteImport(input, text);
  if (!result.unchanged) win?.webContents.send('vitrio:library-changed');
  return result;
}
async function chooseFile(name, extensions, defaultPath) {
  const result = await dialog.showOpenDialog(win,{ defaultPath, properties:['openFile'], filters:[{ name, extensions }] });
  return result.canceled ? null : result.filePaths[0];
}
const handlers = {
  snapshot,
  'favorite-set': ({ id, value }) => {
    const item = store.get('library',id);
    if (item?.type !== 'game' || typeof value !== 'boolean') throw Error('Juego o favorito inválido.');
    return store.saveItem({...item,favorite:value,favoriteOverride:value});
  },
  'item-save': (input) => store.transaction(() => {
    const previous = input.id && store.get('library',input.id);
    const item = store.saveItem(input);
    api.saveProgress(item, previous);
    return item;
  }),
  'item-delete': (id) => store.transaction(() => {
    store.remove('library', id);
    store.remove('pending', id);
    for (const list of store.all('lists')) {
      if (list.items.includes(id)) store.saveList({ ...list, items:list.items.filter((itemId) => itemId !== id) });
    }
  }),
  'list-save': (input) => store.saveList(input),
  'list-delete': (id) => store.remove('lists',id),
  'settings-save': (input) => store.saveSettings(input),
  'secret-save': ({ name, value }) => {
    if (!['tmdb','omdb','malClient','malSecret'].includes(name)) throw Error('Credencial inválida.');
    const previous = secrets.get(name);
    const next = stripText(value, 2000);
    if (['malClient','malSecret'].includes(name) && next !== (previous || '')) api.disconnect();
    secrets.set(name,next);
    return api.credentials();
  },
  authorize: () => api.authorization(),
  disconnect: () => api.disconnect(),
  'mal-sync': ({force} = {}) => api.sync(force === true),
  'conflict-resolve': ({id,choice}) => api.resolveConflict(id,choice),
  search: ({type, query, provider}) => api.search(type,query,provider),
  episodes: ({id, season}) => {
    const item = store.get('library',id);
    if (!item || item.type !== 'series') throw Error('Serie inválida.');
    return api.episodes(item,season);
  },
  'price-comparison': (input) => searchComparison(api,input),
  'price-offers': async (id) => {
    const details = await api.gameSearch.offers(id);
    return {...details,offers:details.offers.map((offer) => ({...offer,provider:'CheapShark'}))};
  },
  'game-cover': (id) => lookupCover(store.get('library',id)),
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
  'playnite-import': async ({ watch, auto } = {}) => {
    const standard = playniteDefaultFile();
    const file = auto && standard && fs.existsSync(standard) ? standard :
      await chooseFile('Exportación de Playnite',['json'],standard);
    if (!file) return null;
    const result = await importPlaynite(file);
    if (watch) playnite.connect(file);
    return result;
  },
  'playnite-stop': () => playnite.disconnect(),
  'playnite-launch': async ({ id, copyId }) => {
    const item = store.get('library',id);
    const copy = item?.copies.find((candidate) => candidate.id === copyId && candidate.installed && !candidate.missing);
    const prefix = localPlayniteId + '/';
    if (!localPlayniteId || !copy?.id.startsWith(prefix)) throw Error('Esta copia no figura como instalada en el Playnite de este equipo.');
    const gameId = copy.id.slice(prefix.length);
    if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(gameId)) throw Error('El identificador de Playnite no es válido.');
    const desktop = path.join(process.env.LOCALAPPDATA,'Playnite','Playnite.DesktopApp.exe');
    if (!fs.existsSync(desktop)) {
      await shell.openExternal('playnite://playnite/start/' + gameId);
      return;
    }
    await new Promise((resolve,reject) => {
      const child = spawn(desktop,['--start',gameId],{detached:true,stdio:'ignore',windowsHide:true});
      child.once('error',reject);
      child.once('spawn',() => { child.unref(); resolve(); });
    });
  },
  'mal-xml': async () => {
    const file = await chooseFile('Exportación de MyAnimeList',['xml','gz']);
    if (!file) return null;
    const imported = fromMalXml(await readFile(file));
    store.transaction(() => imported.forEach(store.saveItem));
    return imported.length;
  },
  'backup-import': async () => {
    const file = await chooseFile('Respaldo Vitrio',['json']);
    if (!file) return null;
    return store.restore(JSON.parse((await readFile(file)).toString('utf8').replace(/^\uFEFF/,'')));
  },
  export: async ({format,listId,posters}) => {
    if (!['json','html'].includes(format)) throw Error('Formato inválido.');
    const save = await dialog.showSaveDialog(win,{ defaultPath:format === 'json' ? 'vitrio-respaldo.json' : 'vitrio-coleccion.html', filters:[{name:format.toUpperCase(),extensions:[format]}] });
    if (save.canceled || !save.filePath) return null;
    const backup = store.backup();
    await atomicWrite(save.filePath, format === 'json' ? JSON.stringify(backup,null,2) : catalog(backup,listId,posters === true));
    return true;
  },
};

if (capture) {
  handlers.capture = async (name) => {
    if (!['videojuegos','configuracion','anime'].includes(name)) throw Error('Vista inválida.');
    const directory = path.resolve(__dirname,'../docs/imagenes');
    await fsp.mkdir(directory,{recursive:true});
    const picture = await win.webContents.capturePage();
    await atomicWrite(path.join(directory,name + '.png'),picture.toPNG());
    return true;
  };
  handlers['capture-exit'] = () => app.quit();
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
  win.on('focus',playnite.refresh);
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
    const mixedPrices = await win.webContents.executeJavaScript(
      "(async () => {" +
      " const input = document.querySelector('input[aria-label=\"Buscar por título\"]');" +
      " if (!input) return false; input.value = 'Juego de prueba';" +
      " input.dispatchEvent(new Event('input',{bubbles:true}));" +
      " input.form.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));" +
      " for(let i=0;i<30;i++) {" +
      "  const text = document.querySelector('.result')?.textContent || '';" +
      "  if(text.includes('Eneba de prueba') && text.includes('Fanatical de prueba')) return true;" +
      "  await new Promise(resolve => setTimeout(resolve,100));" +
      " } return false; })()"
    );
    if (!mixedPrices) throw Error('El instalador no pudo mostrar las ofertas de ambas fuentes juntas.');
  }
}

if (smoke) setTimeout(() => app.exit(1),25000).unref();
app.whenReady().then(async () => {
  const dir = app.getPath('userData');
  const uiSession = session.fromPartition('vitrio-ui', { cache:false });
  uiSession.protocol.handle(scheme, (request) => serveRenderer(rendererRoot, request, !smoke && !capture ? coversRoot : undefined));
  store = openStore(capture || smoke ? ':memory:' : path.join(dir,'library.sqlite'));
  secrets = credentials(dir);
  api = createApi(store,secrets,openExternal);
  lookupCover = !capture && !smoke ? createCoverLookup({
    store, directory:coversRoot, findSteamId:api.gameSearch.coverSteamId,
    toThumbnail: (bytes) => {
      const source = nativeImage.createFromBuffer(bytes);
      const {width,height} = source.getSize();
      if (width < 32 || height < 32) return null;
      const scale = Math.min(1,320/width,480/height);
      return (scale < 1 ? source.resize({width:Math.max(1,Math.round(width*scale)),height:Math.max(1,Math.round(height*scale))}) : source).toJPEG(85);
    },
  }) : () => null;
  playnite = createPlayniteLink(store,importPlaynite);
  const playniteFile = !capture && !smoke && playniteDefaultFile();
  if (playniteFile) {
    const id = (await fsp.readFile(path.join(path.dirname(playniteFile),'library-id.txt'),'utf8').catch(() => '')).trim();
    if (/^[a-f0-9-]{36}$/i.test(id)) localPlayniteId = id;
  }
  if (capture) require('./demo.cjs').seed(store);
  if (smoke) {
    store.saveItem({ id:'startup-check', type:'game', title:'Juego de prueba' });
    store.saveSettings({currency:'USD',offline:true});
    api.prices = async () => ({data:[{
      name:'Juego de prueba',steamId:42,url:'https://superduperbundle.com/game/example/',
      offers:[{store_name:'Eneba de prueba',price:12,currency:'USD'}],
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
  playnite.start();
  await createWindow(uiSession);
  if (smoke) app.exit(0);
  else void playnite.refresh();
}).catch((error) => {
  if (closing) return;
  if (capture || smoke) console.error(error);
  else dialog.showErrorBox('Vitrio',String(error?.message || error));
  app.exit(1);
});
app.on('second-instance',() => { if (win?.isMinimized()) win.restore(); win?.show(); win?.focus(); });
app.on('window-all-closed',() => app.quit());
app.on('before-quit',() => { closing = true; playnite?.stop(); });
