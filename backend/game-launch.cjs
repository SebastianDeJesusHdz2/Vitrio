const fs = require('node:fs/promises');
const { constants } = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFile, spawn } = require('node:child_process');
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

async function hasSteamInstall(appId, roots) {
  if (!validAppId(appId)) return false;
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
  for (const root of folders) {
    const library = path.join(root,'steamapps');
    const manifest = (await readKeyValues(path.join(library,'appmanifest_' + appId + '.acf')))?.appstate;
    const folder = manifest?.installdir;
    if (manifest?.appid !== appId || !(Number(manifest.stateflags) & 4) || !folder ||
        folder === '.' || folder === '..' || /[/\\]/.test(folder) || path.isAbsolute(folder)) continue;
    if (await fs.stat(path.join(library,'common',folder)).then((stat) => stat.isDirectory()).catch(() => false)) return true;
  }
  return false;
}

async function executablePath(file, platform) {
  if (typeof file !== 'string' || !path.isAbsolute(file)) return '';
  try {
    const resolved = await fs.realpath(file);
    if (!(await fs.stat(resolved)).isFile()) return '';
    if (platform === 'win32') return path.extname(resolved).toLowerCase() === '.exe' ? resolved : '';
    await fs.access(resolved,constants.X_OK);
    return resolved;
  } catch { return ''; }
}

function launchExecutable(file) {
  return new Promise((resolve,reject) => {
    const child = spawn(file,[],{cwd:path.dirname(file),detached:true,stdio:'ignore',shell:false});
    child.once('error',reject);
    child.once('spawn',() => { child.unref(); resolve(); });
  });
}

function createGameLauncher({store,chooseExecutable,openSteam,start=launchExecutable,platform=process.platform,
  roots=()=>steamRoots(platform)}) {
  const configKey = (id) => 'launch:' + id;
  function game(id) {
    const item = typeof id === 'string' && store.get('library',id);
    if (item?.type !== 'game') throw Error('Juego inválido.');
    return item;
  }
  async function target(id) {
    const item = game(id);
    const saved = store.get('config',configKey(id))?.file;
    const file = await executablePath(saved,platform);
    if (file) return { method:'executable',file };
    if (validAppId(item.steamId) && await hasSteamInstall(item.steamId,await roots())) return { method:'steam', appId:item.steamId };
    return { method:null, missing:!!saved };
  }
  async function status(id) {
    const launch = await target(id);
    return { method:launch.method, name:launch.file ? path.basename(launch.file) : '', missing:launch.missing === true };
  }
  async function select(id) {
    game(id);
    const chosen = await chooseExecutable();
    if (!chosen) return null;
    const file = await executablePath(chosen,platform);
    if (!file) throw Error(platform === 'win32' ? 'Selecciona un archivo .exe válido.' : 'Selecciona un archivo con permiso de ejecución.');
    game(id);
    store.put('config',configKey(id),{file});
    return { method:'executable',name:path.basename(file),missing:false };
  }
  async function play(id) {
    const launch = await target(id);
    if (!launch.method) throw Error('El juego necesita una instalación local o un ejecutable configurado.');
    try {
      if (launch.method === 'steam') await openSteam('steam://run/' + launch.appId);
      else await start(launch.file);
    } catch {
      throw Error(launch.method === 'steam' ? 'No se pudo abrir Steam. Comprueba que el cliente esté instalado.' : 'No se pudo abrir el ejecutable seleccionado.');
    }
    return launch.method;
  }
  async function forget(id) {
    game(id);
    store.remove('config',configKey(id));
    return status(id);
  }
  return {status,select,play,forget};
}

module.exports = {createGameLauncher,hasSteamInstall};
