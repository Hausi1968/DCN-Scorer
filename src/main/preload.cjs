// Schmale Brücke zwischen Oberfläche und Hauptprozess.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('dcn', {
  toggleSpectator: (on) => ipcRenderer.send('spectator:toggle', Boolean(on)),
  updateSpectator: (state) => ipcRenderer.send('spectator:update', state),
  onSpectatorState: (cb) => ipcRenderer.on('spectator:state', (_e, state) => cb(state)),
  onSpectatorClosed: (cb) => ipcRenderer.on('spectator:closed', () => cb()),
});
