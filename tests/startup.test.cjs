const { test } = require('node:test');
const assert = require('node:assert/strict');
const { mkdtemp, rm, mkdir, writeFile } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { entry, serveRenderer } = require('../backend/renderer.cjs');
const { createGameLibraryLink } = require('../backend/game-library-link.cjs');
const { openStore } = require('../backend/store.cjs');

test('El protocolo local entrega la página y sus módulos con el tipo correcto', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'vitrio-ui-'));
  try {
    await writeFile(path.join(root, 'index.html'), '<main>Vitrio</main>');
    await mkdir(path.join(root, 'assets'));
    await writeFile(path.join(root, 'assets', 'index-A1.js'), 'export {};');
    assert.equal(await (await serveRenderer(root, new Request(entry))).text(), '<main>Vitrio</main>');
    const module = await serveRenderer(root, new Request('vitrio://app/assets/index-A1.js'));
    assert.match(module.headers.get('content-type'), /^text\/javascript/);
    for (const url of ['vitrio://app/assets/..%2f..%2fcredentials.bin', 'vitrio://app/package.json',
      'vitrio://other/index.html', 'vitrio://app/assets/missing.js']) {
      assert.equal((await serveRenderer(root, new Request(url))).status, 404);
    }
  } finally {
    await rm(root, { recursive:true, force:true });
  }
});

test('Desconectar cancela una lectura pendiente y conserva lo ya importado', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'vitrio-link-'));
  const store = openStore(':memory:');
  let allowRead;
  let readStarted;
  const read = new Promise((resolve) => { readStarted = resolve; });
  let calls = 0;
  const link = createGameLibraryLink(store, async (_, isCurrent) => {
    calls++;
    readStarted();
    await new Promise((resolve) => { allowRead = resolve; });
    if (isCurrent()) store.saveItem({ title:'Lectura pendiente', type:'game' });
  });
  try {
    store.saveItem({ title:'Ya importado', type:'game' });
    link.connect(path.join(root, 'playnite-export.json'));
    const task = link.refresh();
    await read;
    link.disconnect();
    allowRead();
    await task;
    assert.equal(link.currentFile(), undefined);
    assert.equal(link.refresh(), undefined);
    assert.equal(calls, 1);
    assert.deepEqual(store.all('library').map((item) => item.title), ['Ya importado']);
  } finally {
    link.stop();
    store.db.close();
    await rm(root, { recursive:true, force:true });
  }
});

test('El vínculo vuelve a leer cuando llega otra exportación durante una importación', async () => {
  const root = await mkdtemp(path.join(tmpdir(),'vitrio-link-'));
  const store = openStore(':memory:');
  let finishFirst;
  let started;
  const began = new Promise((resolve) => { started = resolve; });
  let calls = 0;
  const link = createGameLibraryLink(store,async () => {
    if (++calls === 1) {
      started();
      await new Promise((resolve) => { finishFirst = resolve; });
    }
  });
  try {
    link.connect(path.join(root,'playnite-export.json'));
    const importing = link.refresh();
    await began;
    assert.equal(link.refresh(),importing);
    finishFirst();
    await importing;
    assert.equal(calls,2);
  } finally {
    link.stop();
    store.db.close();
    await rm(root,{recursive:true,force:true});
  }
});
