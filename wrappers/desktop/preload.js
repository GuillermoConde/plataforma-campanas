/** Puente mínimo y seguro entre la PWA y el envoltorio de escritorio. */
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('escritorio', {
  version: () => ipcRenderer.invoke('version'),
  alActualizacion: (cb) => ipcRenderer.on('actualizacion-lista', (_e, info) => cb(info)),
  instalarActualizacion: () => ipcRenderer.send('instalar-actualizacion')
});
