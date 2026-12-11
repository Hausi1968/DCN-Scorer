// Electron-Hauptprozess: Hauptfenster für die Eingabe, optional ein Zuschauerfenster.
import { app, BrowserWindow, ipcMain, screen } from 'electron';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createStore } from './store.js';

const dir = path.dirname(fileURLToPath(import.meta.url));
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
ipcMain.on('store:load', (e, key) => { e.returnValue = store.load(key); });
ipcMain.on('store:save', (e, key, value) => {
  try { store.save(key, value); e.returnValue = true; } catch (err) { e.returnValue = String(err); }
});
ipcMain.on('store:archive', (e, id, record) => {
  try { store.archive(id, record); e.returnValue = true; } catch (err) { e.returnValue = String(err); }
});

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
  createMainWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
