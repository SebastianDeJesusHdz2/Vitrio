const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { findSteamInstalls } = require('../backend/steam-installs.cjs');

test('Steam comprueba los juegos instalados en bibliotecas adicionales', async (t) => {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(),'vitrio-steam-'));
  t.after(() => fs.rm(folder,{recursive:true,force:true}));
  const primary = path.join(folder,'Steam');
  const secondary = path.join(folder,'Another library');
  await fs.mkdir(path.join(primary,'steamapps'),{recursive:true});
  await fs.mkdir(path.join(secondary,'steamapps','common','Game folder'),{recursive:true});
  const escaped = secondary.replace(/\\/g,'\\\\');
  await fs.writeFile(path.join(primary,'steamapps','libraryfolders.vdf'),
    '"libraryfolders" { "1" { "path" "' + escaped + '" "apps" { "42" "100" } } }');
  const manifest = path.join(secondary,'steamapps','appmanifest_42.acf');
  await fs.writeFile(manifest,'"AppState" { "appID" "42" "StateFlags" "4" "installdir" "Game folder" }');

  assert.deepEqual(await findSteamInstalls([primary]),new Set(['42']));
  await fs.writeFile(manifest,'"AppState" { "appid" "42" "stateflags" "2" "installdir" "Game folder" }');
  assert.deepEqual(await findSteamInstalls([primary]),new Set());
});
