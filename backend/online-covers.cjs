const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { client } = require('./game-search.cjs');

const maxBytes = 4 * 1024 * 1024;
const day = 24 * 3600000;
const base = 'https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/';
const pause = (ms) => new Promise((resume) => setTimeout(resume,ms));

async function readImage(response) {
  const reader = response.body?.getReader();
  if (!reader) return null;
  const chunks = [];
  let count = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      count += value.length;
      if (count > maxBytes) return null;
      chunks.push(Buffer.from(value));
    }
    return Buffer.concat(chunks);
  } finally { await reader.cancel(); }
}

function createCoverLookup({ store, directory, findSteamId, toThumbnail, fetcher = globalThis.fetch }) {
  const pending = new Map();
  let tail = Promise.resolve();
  let next = 0;
  function filename(steamId) {
    return createHash('sha256').update('vitrio-steam:' + steamId).digest('hex').slice(0,32) + '-0-0.jpg';
  }
  const exists = (name) => fs.access(path.join(directory,name)).then(() => true, () => false);
  async function search(item) {
    const stateKey = 'online-cover:' + item.id;
    const state = store.get('config',stateKey);
    if (state?.file && await exists(state.file)) return state.file;
    if (store.settings().offline || state?.retry > Date.now()) return null;
    const steamId = item.steamId || await findSteamId(item.title);
    if (!/^\d{1,12}$/.test(steamId)) {
      store.put('config',stateKey,{retry:Date.now()+day});
      return null;
    }
    const name = filename(steamId);
    if (await exists(name)) {
      store.put('config',stateKey,{file:name});
      return name;
    }
    for (const resource of ['library_600x900.jpg','header.jpg']) {
      const today = new Date().toISOString().slice(0,10);
      const budget = store.get('config','online-covers-budget') || {};
      const count = budget.day === today ? budget.count : 0;
      if (count >= 120 || budget.pauseUntil > Date.now() || store.settings().offline) return null;
      await pause(Math.max(0,next-Date.now()));
      next = Date.now()+900;
      const used = {day:today,count:count+1};
      store.put('config','online-covers-budget',used);
      const response = await fetcher(base+steamId+'/'+resource,{headers:client,signal:AbortSignal.timeout(8000),redirect:'error'});
      if (response.status === 429 || response.status === 503) {
        const header = response.headers.get('Retry-After') || '';
        const delay = /^\d+$/.test(header) ? Number(header)*1000 : Date.parse(header)-Date.now();
        store.put('config','online-covers-budget',{...used,pauseUntil:Date.now()+Math.max(120000,delay||0)});
        await response.body?.cancel();
        return null;
      }
      if (!response.ok || !/^image\/jpeg\b/i.test(response.headers.get('content-type') || '') ||
          Number(response.headers.get('content-length')) > maxBytes) {
        await response.body?.cancel();
        continue;
      }
      const bytes = await readImage(response);
      const image = bytes && toThumbnail(bytes);
      if (!image) continue;
      await fs.mkdir(directory,{recursive:true});
      await fs.writeFile(path.join(directory,name),image);
      store.put('config',stateKey,{file:name});
      return name;
    }
    store.put('config',stateKey,{retry:Date.now()+day});
    return null;
  }

  return function lookup(item) {
    if (!item || item.type !== 'game') return Promise.resolve(null);
    if (pending.has(item.id)) return pending.get(item.id);
    if (pending.size >= 32) return Promise.resolve(null);
    const task = tail.then(() => search(item)).catch(() => null).finally(() => pending.delete(item.id));
    pending.set(item.id,task);
    tail = task;
    return task;
  };
}

module.exports = { createCoverLookup, readImage };
