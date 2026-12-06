const fs = require('node:fs');
const path = require('node:path');

function createPlayniteLink(store, importFile) {
  let watcher;
  let timer;
  let generation = 0;
  let pending;
  const currentFile = () => store.get('config', 'watch')?.file;

  function stop() {
    generation++;
    clearTimeout(timer);
    watcher?.close();
    watcher = undefined;
    pending = undefined;
  }

  function refresh() {
    const file = currentFile();
    if (!file || pending) return pending;
    const current = generation;
    pending = Promise.resolve().then(() => importFile(file, () => generation === current))
      .catch(() => { /* Si el archivo deja de estar disponible, conserva la última importación. */ })
      .finally(() => {
        if (generation === current) pending = undefined;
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

  function connect(file) {
    store.put('config', 'watch', { file });
    start();
  }

  function disconnect() {
    store.remove('config', 'watch');
    stop();
  }

  return { currentFile, refresh, start, stop, connect, disconnect };
}

module.exports = { createPlayniteLink };
