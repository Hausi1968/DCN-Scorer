// Schmale Brücke zwischen Oberfläche und Hauptprozess.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('dcn', {
  toggleSpectator: (on) => ipcRenderer.send('spectator:toggle', Boolean(on)),
  updateSpectator: (state) => ipcRenderer.send('spectator:update', state),
  onSpectatorState: (cb) => ipcRenderer.on('spectator:state', (_e, state) => cb(state)),
  onSpectatorClosed: (cb) => ipcRenderer.on('spectator:closed', () => cb()),
  remote: {
    enable: (on, port) => ipcRenderer.invoke('remote:enable', on, port),
    info: () => ipcRenderer.invoke('remote:info'),
    newPin: (port) => ipcRenderer.invoke('remote:newPin', port),
    update: (state) => ipcRenderer.send('remote:state', state),
    onCommand: (cb) => ipcRenderer.on('remote:cmd', (_e, cmd) => cb(cmd)),
  },
  upload: {
    enqueue: (payload) => ipcRenderer.invoke('upload:enqueue', payload),
    status: () => ipcRenderer.invoke('upload:status'),
    flush: () => ipcRenderer.invoke('upload:flush'),
    test: (cfg) => ipcRenderer.invoke('upload:test', cfg),
    onStatus: (cb) => ipcRenderer.on('upload:status', (_e, st) => cb(st)),
  },
  version: ipcRenderer.sendSync('app:version'),
  readXlsx: (bytes) => ipcRenderer.invoke('roster:readXlsx', bytes),
  // Synchron, damit der Stand auf der Platte ist, bevor die nächste Eingabe angenommen wird.
  storage: {
    load: (key) => ipcRenderer.sendSync('store:load', key),
    save: (key, value) => ipcRenderer.sendSync('store:save', key, value),
    archive: (id, record) => ipcRenderer.sendSync('store:archive', id, record),
  },
});
