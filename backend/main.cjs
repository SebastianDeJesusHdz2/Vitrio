const { app, BrowserWindow, ipcMain, dialog, shell, safeStorage, nativeImage } = require('electron');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { pathToFileURL } = require('node:url');
const { openStore, stripText } = require('./store.cjs');
const { createApi, MAL_REDIRECT } = require('./api.cjs');
const { catalog, fromMalXml } = require('./export.cjs');

const capture = process.argv.includes('--capture') && !app.isPackaged;
if (!capture && !app.requestSingleInstanceLock()) app.quit();
const approvedHosts = new Set(['superduperbundle.com','store.steampowered.com','www.gog.com','myanimelist.net','www.themoviedb.org','developer.themoviedb.org','www.omdbapi.com','www.tvmaze.com','github.com']);
const ownerFile = path.join(__dirname, '../dist/index.html');
let win;
let watcher;
let watchTimer;
let store;
let api;
let secrets;

function credentials(dir) {
  const file = path.join(dir,'credentials.bin');
  const persistent = !capture && safeStorage.isEncryptionAvailable() && safeStorage.getSelectedStorageBackend?.() !== 'basic_text';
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
    watchedFile:!!store.get('config','watch'), capture,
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
async function importPlaynite(filename) {
  const text = (await readFile(filename)).toString('utf8').replace(/^\uFEFF/, '');
  const result = store.playniteImport(JSON.parse(text), text);
  if (!result.unchanged) win?.webContents.send('vitrio:library-changed');
  return result;
}
async function checkPlaynite() {
  const config = store.get('config', 'watch');
  if (!config?.file) return;
  try { await importPlaynite(config.file); }
  catch { /* El selector manual muestra errores y conserva la copia útil. */ }
}
function watchPlaynite() {
  watcher?.close();
  clearTimeout(watchTimer);
  const config = store.get('config','watch');
  if (!config?.file) return;
  try {
    watcher = fs.watch(path.dirname(config.file), (_, name) => {
      if (name && String(name) !== path.basename(config.file)) return;
      clearTimeout(watchTimer);
      watchTimer = setTimeout(checkPlaynite, 250);
    });
    watcher.on('error',() => watcher?.close());
  } catch { /* La ubicación puede estar desconectada. */ }
}

async function chooseFile(name, extensions) {
  const result = await dialog.showOpenDialog(win,{ properties:['openFile'], filters:[{ name, extensions }] });
  return result.canceled ? null : result.filePaths[0];
}
const handlers = {
  snapshot,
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
    if (!['tmdb','omdb','malClient'].includes(name)) throw Error('Credencial inválida.');
    const previous = secrets.get(name);
    const next = stripText(value, 2000);
    if (name === 'malClient' && next !== previous) api.disconnect();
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
  prices: ({query,steamId}) => api.prices(query,steamId),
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
  'playnite-import': async (input = {}) => {
    const file = await chooseFile('Exportación de Playnite',['json']);
    if (!file) return null;
    const result = await importPlaynite(file);
    if (input.watch) { store.put('config','watch',{file}); watchPlaynite(); }
    return result;
  },
  'playnite-stop': () => { store.remove('config','watch'); watchPlaynite(); },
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

async function createWindow() {
  win = new BrowserWindow({
    width:1440,height:960,minWidth:780,minHeight:620,title:'Vitrio',backgroundColor:'#101512',
    autoHideMenuBar:true,show:false,
    webPreferences:{preload:path.join(__dirname,'preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true},
  });
  win.webContents.setWindowOpenHandler(() => ({ action:'deny' }));
  win.webContents.on('will-navigate',(event) => event.preventDefault());
  win.once('ready-to-show',() => win.show());
  win.on('focus',checkPlaynite);
  win.on('closed',() => { win = null; });
  await win.loadFile(ownerFile);
}

app.whenReady().then(async () => {
  const dir = app.getPath('userData');
  store = openStore(capture ? ':memory:' : path.join(dir,'library.sqlite'));
  secrets = credentials(dir);
  api = createApi(store,secrets,openExternal);
  if (capture) require('./demo.cjs').seed(store);
  const ownerUrl = pathToFileURL(ownerFile).href;
  for (const [method,handler] of Object.entries(handlers)) {
    ipcMain.handle('vitrio:' + method,async (event,input) => {
      if (event.sender !== win?.webContents || (event.senderFrame?.url !== ownerUrl && !event.senderFrame?.url?.startsWith(ownerUrl + '#'))) throw Error('Origen de solicitud inválido.');
      try { return { ok:true,data:await handler(input) }; }
      catch (error) {
        const message = error instanceof SyntaxError ? 'El archivo o la respuesta no tiene un formato válido.' : String(error?.message || 'Ocurrió un error.');
        return { ok:false,error:message };
      }
    });
  }
  await checkPlaynite();
  watchPlaynite();
  await createWindow();
}).catch((error) => {
  if (capture) console.error(error);
  else dialog.showErrorBox('Vitrio',String(error?.message || error));
  app.exit(1);
});
app.on('second-instance',() => { if (win?.isMinimized()) win.restore(); win?.focus(); });
app.on('window-all-closed',() => app.quit());
app.on('before-quit',() => { watcher?.close(); clearTimeout(watchTimer); });
