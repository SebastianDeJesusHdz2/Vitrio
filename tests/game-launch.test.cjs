const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { openStore } = require('../backend/store.cjs');
const { createGameLauncher, hasSteamInstall } = require('../backend/game-launch.cjs');

test('Steam launches a verified local install in an additional library instead of using Playnite', async (t) => {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(),'vitrio-steam-'));
  const store = openStore(':memory:');
  t.after(async () => { store.db.close(); await fs.rm(folder,{recursive:true,force:true}); });
  const primary = path.join(folder,'Steam');
  const secondary = path.join(folder,'Another library');
  await fs.mkdir(path.join(primary,'steamapps'),{recursive:true});
  await fs.mkdir(path.join(secondary,'steamapps','common','Game folder'),{recursive:true});
  const escaped = secondary.replace(/\\/g,'\\\\');
  await fs.writeFile(path.join(primary,'steamapps','libraryfolders.vdf'),
    '"libraryfolders" { "1" { "path" "' + escaped + '" "apps" { "42" "100" } } }');
  const manifest = path.join(secondary,'steamapps','appmanifest_42.acf');
  await fs.writeFile(manifest,'"AppState" { "appID" "42" "StateFlags" "4" "installdir" "Game folder" }');

  const game = store.saveItem({type:'game',title:'Game fixture',steamId:'42'});
  let opened;
  const launch = createGameLauncher({store,roots:()=>[primary],openSteam:async (url) => { opened=url; }});
  assert.equal(await hasSteamInstall('42',[primary]),true);
  assert.equal((await launch.status(game.id)).method,'steam');
  assert.equal(await launch.play(game.id),'steam');
  assert.equal(opened,'steam://run/42');
  await fs.writeFile(manifest,'"AppState" { "appid" "42" "stateflags" "2" "installdir" "Game folder" }');
  assert.equal((await launch.status(game.id)).method,null);
  await assert.rejects(launch.play(game.id),/instalación local/);
});

test('An executable must be picked explicitly, is revalidated and stays out of backups', async (t) => {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(),'vitrio-launch-'));
  const store = openStore(':memory:');
  t.after(async () => { store.db.close(); await fs.rm(folder,{recursive:true,force:true}); });
  const file = path.join(folder,'game.exe');
  await fs.writeFile(file,'Fixture',{mode:0o700});
  const game = store.saveItem({type:'game',title:'Local fixture'});
  let chosen;
  let started;
  const launch = createGameLauncher({store,chooseExecutable:async () => chosen,start:async (value) => { started=value; }});
  assert.equal(await launch.select(game.id),null);
  chosen=folder;
  await assert.rejects(launch.select(game.id),/archivo|ejecución/i);
  chosen=file;
  assert.deepEqual(await launch.select(game.id),{method:'executable',name:'game.exe',missing:false});
  assert.equal(await launch.play(game.id),'executable');
  assert.equal(started,await fs.realpath(file));
  assert.equal(JSON.stringify(store.backup()).includes('game.exe'),false);
  await fs.unlink(file);
  assert.deepEqual(await launch.status(game.id),{method:null,name:'',missing:true});
  await assert.rejects(launch.play(game.id),/instalación local/);
  assert.deepEqual(await launch.forget(game.id),{method:null,name:'',missing:false});
});
