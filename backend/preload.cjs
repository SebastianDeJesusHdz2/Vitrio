const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('vitrio', {
  call: (method, input) => ipcRenderer.invoke('vitrio:' + method, input),
  onLibraryChange: (callback) => {
    const listener = () => callback();
    ipcRenderer.on('vitrio:library-changed', listener);
    return () => ipcRenderer.removeListener('vitrio:library-changed', listener);
  },
});
