const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');

const exec = promisify(execFile);
const validAppId = (value) => typeof value === 'string' && /^[1-9]\d{0,9}$/.test(value);

// Steam's local manifests use text KeyValues with quoted keys and values.
function parseKeyValues(source) {
  const root = Object.create(null);
  const levels = [root];
  let key;
  for (const match of source.matchAll(/\/\/[^\r\n]*|"((?:[^"\\]|\\.)*)"|[{}]/g)) {
    const value = match[1]?.replace(/\\(["\\])/g,'$1');
    const current = levels.at(-1);
    if (value !== undefined) {
      if (key === undefined) key = value.toLowerCase();
      else {
        current[key] = value;
        key = undefined;
      }
    } else if (match[0] === '{' && key !== undefined && levels.length < 32) {
      current[key] = Object.create(null);
      levels.push(current[key]);
      key = undefined;
    } else if (match[0] === '}' && levels.length > 1 && key === undefined) {
      levels.pop();
    } else if (match[0] !== '{' && match[0] !== '}') {
      continue;
    } else return null;
  }
  return levels.length === 1 && key === undefined ? root : null;
}

async function readKeyValues(file) {
  try {
    const stat = await fs.stat(file);
    if (stat.isFile() && stat.size <= 8 * 1024 * 1024) return parseKeyValues(await fs.readFile(file,'utf8'));
  } catch { /* Unavailable Steam library. */ }
  return null;
}

async function steamRoots(platform) {
  if (platform === 'win32') {
    const registry = path.join(process.env.SystemRoot || 'C:\\Windows','System32','reg.exe');
    const registered = await exec(registry,['query','HKCU\\Software\\Valve\\Steam','/v','SteamPath'],
      { timeout:3000,windowsHide:true }).then(({stdout}) => stdout.match(/SteamPath\s+REG_\w+\s+([^\r\n]+)/i)?.[1]?.trim()).catch(() => '');
    return [registered,...[process.env['ProgramFiles(x86)'],process.env.ProgramFiles].filter(Boolean).map((folder) => path.join(folder,'Steam'))];
  }
  const home = os.homedir();
  return [
    path.join(process.env.XDG_DATA_HOME || path.join(home,'.local','share'),'Steam'),
    path.join(home,'.steam','steam'),
    path.join(home,'.var','app','com.valvesoftware.Steam','.local','share','Steam'),
    path.join(home,'snap','steam','common','.local','share','Steam'),
  ];
}

async function findSteamInstalls(roots) {
  const folders = new Set(roots.filter((folder) => folder && path.isAbsolute(folder)));
  for (const root of [...folders]) {
    const current = await readKeyValues(path.join(root,'steamapps','libraryfolders.vdf'));
    const legacy = current ?? await readKeyValues(path.join(root,'config','libraryfolders.vdf'));
    for (const [index, record] of Object.entries(legacy?.libraryfolders || {})) {
      if (!/^\d+$/.test(index)) continue;
      const folder = typeof record === 'string' ? record : record?.mounted === '0' ? '' : record?.path;
      if (folder && path.isAbsolute(folder)) folders.add(folder);
    }
  }
  const installed = new Set();
  for (const root of folders) {
    const library = path.join(root,'steamapps');
    const files = await fs.readdir(library).catch(() => []);
    const ids = files.map((file) => /^appmanifest_(\d+)\.acf$/.exec(file)?.[1]).filter(validAppId);
    for (let index = 0; index < ids.length; index += 16) {
      await Promise.all(ids.slice(index,index + 16).map(async (appId) => {
        const manifest = (await readKeyValues(path.join(library,'appmanifest_' + appId + '.acf')))?.appstate;
        const folder = manifest?.installdir;
        if (manifest?.appid !== appId || !(Number(manifest.stateflags) & 4) || !folder ||
            folder === '.' || folder === '..' || /[/\\]/.test(folder) || path.isAbsolute(folder)) return;
        if (await fs.stat(path.join(library,'common',folder)).then((stat) => stat.isDirectory()).catch(() => false)) installed.add(appId);
      }));
    }
  }
  return installed;
}

module.exports = { findSteamInstalls, steamRoots };
