const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { steamRoots } = require('./steam-installs.cjs');
const { coverName } = require('./covers.cjs');
const digest = value => createHash('sha256').update(value).digest('hex');
const copyKey = key => 'heronite/collection/' + digest(key);

async function readSmall(file, max = 10 * 1024 * 1024) {
  const stat = await fs.lstat(file).catch(() => null);
  if (stat?.isFile() && stat.size <= max) return fs.readFile(file).catch(() => null);
}

// Heronite 1 exports only an opaque key. Rebuild the same identity used by the importer.
async function indexStores(roots) {
  const index = new Map();
  for (const root of roots) {
    for (const runner of ['legendary','gog','nile','steam']) {
      const buffer = await readSmall(path.join(root,'store_cache',runner+'_library.json'),64*1024*1024);
      if (!buffer) continue;
      let data;
      try { data = JSON.parse(buffer.toString()); } catch { continue; }
      const games = data.library || data.games;
      if (!Array.isArray(games)) continue;
      for (const game of games) {
        if (!game?.app_name) continue;
        const urls = [game.art_square,game.art_cover].filter(url=>typeof url==='string' && url.startsWith('https://'));
        index.set(copyKey(runner+'_'+game.app_name),{root,urls});
      }
    }
  }
  return index;
}

function createArtwork({store,roots,directory,thumbnail,lookup}) {
  let catalogs, steam;
  const inFlight = new Map();
  async function search(item, retry) {
    const key = 'online-cover:'+item.id;
    const previous = store.get('config',key);
    if (!retry && coverName(previous?.file) && await fs.stat(path.join(directory,previous.file)).catch(()=>null)) return previous.file;
    if (retry) store.remove('config',key);
    async function save(buffer) {
      if (!buffer) return;
      const bytes = thumbnail(buffer);
      if (!bytes) return;
      const file = digest(bytes).slice(0,32)+'-0-0.jpg';
      await fs.mkdir(directory,{recursive:true});
      await fs.writeFile(path.join(directory,file),bytes);
      store.put('config',key,{file});
      return file;
    }
    if (/^\d{1,10}$/.test(item.steamId)) {
      steam ??= steamRoots(process.platform);
      for (const folder of await steam) {
        const base = path.join(folder,'appcache','librarycache');
        for (const file of [path.join(item.steamId,'library_600x900.jpg'),item.steamId+'_library_600x900.jpg']) {
          const name = await save(await readSmall(path.join(base,file)));
          if (name) return name;
        }
      }
    }
    if (item.copies.some(copy=>copy.id.startsWith('heronite/'))) {
      catalogs ??= indexStores(roots);
      const index = await catalogs;
      for (const copy of item.copies) {
        const entry = index.get(copy.id);
        if (!entry || copy.missing) continue;
        for (const url of entry.urls) {
          const name = await save(await readSmall(path.join(entry.root,'images-cache',digest(url))));
          if (name) return name;
        }
        for (const url of entry.urls) {
          if (store.settings().offline || !/^https:\/\/(?:cdn\d*\.epicgames\.com|images\.gog\.com|m\.media-amazon\.com)\//i.test(url)) continue;
          try {
            const response = await fetch(url,{redirect:'error',signal:AbortSignal.timeout(6500)});
            if (response.ok && /^image\//.test(response.headers.get('content-type')||'')) {
              const name = await save(await require('./online-covers.cjs').readImage(response));
              if (name) return name;
            } else await response.body?.cancel();
          } catch { /* Continue with the other store image or Steam. */ }
        }
      }
    }
    return lookup(item);
  }
  return {
    reset(){catalogs=undefined;},
    get(item,retry=false) {
      if (item?.type!=='game') return null;
      if (!inFlight.has(item.id)) inFlight.set(item.id,search(item,retry).finally(()=>inFlight.delete(item.id)));
      return inFlight.get(item.id);
    }
  };
}

function recoverSteamIds(store,ids) {
  const keys = new Map([...ids].map(id=>[copyKey('sideload_steam_'+id),id]));
  store.transaction(()=>{
    for (const item of store.all('library')) {
      if (item.type!=='game'||item.steamId) continue;
      const steamId = item.copies.map(copy=>keys.get(copy.id)).find(Boolean);
      if (steamId) store.saveItem({...item,steamId},false);
    }
  });
}

module.exports = {createArtwork,indexStores,recoverSteamIds};
