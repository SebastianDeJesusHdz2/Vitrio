const fs = require('node:fs');
const path = require('node:path');

function createGameLibraryLink(store, importFile) {
  let watcher;
  let timer;
  let generation = 0;
  let pending;
  let dirty = false;
  const currentFile = () => store.get('config', 'watch')?.file;
  const source = () => currentFile() && (store.get('config','watch').source || 'playnite');

  function stop() {
    generation++;
    clearTimeout(timer);
    watcher?.close();
    watcher = undefined;
    pending = undefined;
    dirty = false;
  }

  function refresh() {
    const file = currentFile();
    if (!file) return;
    if (pending) {
      dirty = true;
      return pending;
    }
    const current = generation;
    const provider = source();
    const isCurrent = () => generation === current;
    pending = Promise.resolve().then(async () => {
      while (isCurrent()) {
        dirty = false;
        try { await importFile(file,isCurrent,provider); }
        catch { /* Si el archivo deja de estar disponible, conserva la última importación. */ }
        if (!dirty) break;
      }
    })
      .finally(() => {
        if (isCurrent()) pending = undefined;
      });
    return pending;
  }

  function start() {
    stop();
    const file = currentFile();
    if (!file) return;
    try {
      const handle = fs.watch(path.dirname(file), (_, name) => {
        if (watcher !== handle || (name && String(name) !== path.basename(file))) return;
        clearTimeout(timer);
        timer = setTimeout(refresh, 250);
      });
      watcher = handle;
      watcher.on('error', () => {
        handle.close();
        if (watcher === handle) watcher = undefined;
      });
    } catch { /* También se comprueba al volver a la ventana. */ }
  }

  function connect(file, provider) {
    store.put('config', 'watch', { file, source:provider });
    start();
  }

  function disconnect() {
    store.remove('config', 'watch');
    stop();
  }

  return { currentFile, source, refresh, start, stop, connect, disconnect };
}

module.exports = { createGameLibraryLink };
