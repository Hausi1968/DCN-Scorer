// Electron-Hauptprozess: Hauptfenster für die Eingabe, optional ein Zuschauerfenster.
import { app, BrowserWindow, ipcMain, screen, net } from 'electron';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createStore } from './store.js';
import { createRemoteServer, newPin, probe, nudgeLocalNetwork } from './remote.js';
import { createUploader } from './uploader.js';

const dir = path.dirname(fileURLToPath(import.meta.url));
const icon = path.join(dir, '..', '..', 'assets', 'icon.png');
const preload = path.join(dir, 'preload.cjs');
const page = (name) => path.join(dir, '..', 'renderer', name);

let mainWindow = null;
let spectatorWindow = null;
let lastState = null;

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 900,
    minHeight: 600,
    backgroundColor: '#F3F3F3',
    title: 'DCN-Scorer',
    icon,
    autoHideMenuBar: true,
    webPreferences: { preload, contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  mainWindow.loadFile(page('index.html'));
  mainWindow.on('closed', () => {
    mainWindow = null;
    if (spectatorWindow) spectatorWindow.close();
  });
}

function openSpectator() {
  if (spectatorWindow) return;
  // Wenn ein zweiter Bildschirm da ist, dort im Vollbild öffnen.
  const displays = screen.getAllDisplays();
  const primary = screen.getPrimaryDisplay();
  const external = displays.find((d) => d.id !== primary.id);
  const target = external ?? primary;
  spectatorWindow = new BrowserWindow({
    x: target.bounds.x + 40,
    y: target.bounds.y + 40,
    width: 1280,
    height: 720,
    fullscreen: Boolean(external),
    backgroundColor: '#F3F3F3',
    title: 'DCN-Scorer – Zuschauer',
    icon,
    autoHideMenuBar: true,
    webPreferences: { preload, contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  spectatorWindow.loadFile(page('spectator.html'));
  spectatorWindow.webContents.on('did-finish-load', () => {
    if (lastState) spectatorWindow?.webContents.send('spectator:state', lastState);
  });
  spectatorWindow.on('closed', () => {
    spectatorWindow = null;
    mainWindow?.webContents.send('spectator:closed');
  });
}

// Speicher: jede Änderung wird sofort und stromausfallsicher auf die Festplatte geschrieben.
let store = null;
/** Versionsnummer: im Installer fest eingebaut; beim Start aus dem Quellcode (npm start) aus der Zahl der Git-Commits,
 *  damit Mac, Windows und Linux beim gleichen Stand dieselbe Nummer zeigen. */
function appVersion() {
  const base = app.getVersion();
  if (app.isPackaged) return base;
  try {
    const n = execFileSync('git', ['rev-list', '--count', 'HEAD'], { cwd: app.getAppPath(), encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    return /^\d+$/.test(n) ? base.replace(/\d+$/, n) : base;
  } catch { return base; }
}
const version = appVersion();
ipcMain.on('app:version', (e) => { e.returnValue = version; });
ipcMain.on('store:load', (e, key) => { e.returnValue = store.load(key); });
ipcMain.on('store:save', (e, key, value) => {
  try { store.save(key, value); e.returnValue = true; } catch (err) { e.returnValue = String(err); }
});
ipcMain.on('store:archive', (e, id, record) => {
  try { store.archive(id, record); e.returnValue = true; } catch (err) { e.returnValue = String(err); }
});

// Fernbedienung (Handy/PC im WLAN). Wird über die Einstellungen ein- und ausgeschaltet.
let remote = null;
let remoteError = null;
function remotePin() {
  let cfg = store.load('remote');
  if (!cfg?.pin) { cfg = { pin: newPin() }; store.save('remote', cfg); }
  return cfg.pin;
}
async function setRemote(on, port) {
  remoteError = null;
  if (remote) { await remote.stop(); remote = null; }
  if (!on) return null;
  const srv = createRemoteServer({
    staticDir: path.join(dir, '..', 'remote'),
    assetsDir: path.join(dir, '..', '..', 'assets'),
    port,
    pin: remotePin(),
    onCommand: (cmd) => mainWindow?.webContents.send('remote:cmd', cmd),
  });
  try {
    await srv.start();
    remote = srv;
  } catch (e) {
    remoteError = e.code === 'EADDRINUSE' ? `Port ${port} ist schon belegt.` : String(e.message || e);
  }
  if (!remote) return null;
  nudgeLocalNetwork();
  const info = remote.info();
  info.reachable = await Promise.all(info.urls.map((u) => probe(`${u}/`)));
  return info;
}
ipcMain.handle('remote:enable', async (_e, on, port) => ({ info: await setRemote(Boolean(on), Number(port) || 4801), error: remoteError }));
ipcMain.handle('remote:info', async () => {
  if (!remote) return { info: null, error: remoteError };
  const info = remote.info();
  info.reachable = await Promise.all(info.urls.map((u) => probe(`${u}/`)));
  return { info, error: remoteError };
});
ipcMain.handle('remote:newPin', async (_e, port) => {
  store.save('remote', { pin: newPin() });
  return { info: remote ? await setRemote(true, Number(port) || 4801) : null, error: remoteError };
});
ipcMain.on('remote:state', (_e, state) => remote?.broadcast(state));

// Übermittlung an die Homepage (mit Warteschlange, falls kein Internet da ist).
let uploader = null;
ipcMain.handle('upload:enqueue', (_e, payload) => uploader.enqueue(payload));
ipcMain.handle('upload:status', () => uploader.status());
ipcMain.handle('upload:flush', () => uploader.flush());
ipcMain.handle('upload:test', (_e, cfg) => uploader.test(cfg));

// Excel-Datei (xlsx) einlesen: liefert die Zeilen aller Tabellenblätter.
ipcMain.handle('roster:readXlsx', async (_e, bytes) => {
  // Erst hier laden: fehlt der Baustein (npm install vergessen), startet das Programm trotzdem.
  let readXlsxFile;
  try {
    ({ default: readXlsxFile } = await import('read-excel-file/node'));
  } catch {
    throw new Error('Excel-Baustein fehlt. Bitte im Programmordner einmal „npm install“ ausführen.');
  }
  const sheets = await readXlsxFile(Buffer.from(bytes));
  return sheets.map((s) => ({ sheet: s.sheet, rows: s.data }));
});

ipcMain.on('spectator:toggle', (_e, on) => {
  if (on) openSpectator();
  else spectatorWindow?.close();
});

ipcMain.on('spectator:update', (_e, state) => {
  lastState = state;
  spectatorWindow?.webContents.send('spectator:state', state);
});

app.whenReady().then(() => {
  store = createStore(path.join(app.getPath('userData'), 'daten'));
  uploader = createUploader({
    store,
    getConfig: () => store.load('settings')?.homepage,
    fetchFn: (url, init) => net.fetch(url, init),
    onStatus: (st) => mainWindow?.webContents.send('upload:status', st),
  });
  setTimeout(() => uploader.flush(), 5000); // Liegengebliebenes nach dem Start nachschicken
  createMainWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
  });
});

app.on('window-all-closed', () => {
  uploader?.stop();
  if (process.platform !== 'darwin') app.quit();
});
