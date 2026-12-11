// Schmale Brücke zwischen Oberfläche und Hauptprozess.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('dcn', {
  toggleSpectator: (on) => ipcRenderer.send('spectator:toggle', Boolean(on)),
  updateSpectator: (state) => ipcRenderer.send('spectator:update', state),
  onSpectatorState: (cb) => ipcRenderer.on('spectator:state', (_e, state) => cb(state)),
  onSpectatorClosed: (cb) => ipcRenderer.on('spectator:closed', () => cb()),
  readXlsx: (bytes) => ipcRenderer.invoke('roster:readXlsx', bytes),
  // Synchron, damit der Stand auf der Platte ist, bevor die nächste Eingabe angenommen wird.
  storage: {
    load: (key) => ipcRenderer.sendSync('store:load', key),
    save: (key, value) => ipcRenderer.sendSync('store:save', key, value),
    archive: (id, record) => ipcRenderer.sendSync('store:archive', id, record),
  },
});
