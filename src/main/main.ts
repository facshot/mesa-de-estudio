import { app, BrowserWindow, dialog, ipcMain, IpcMainInvokeEvent, Menu, net, protocol, session, shell } from 'electron';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { IPC } from '../shared/api';
import { makeHistoryFile, parseHistory } from '../core/persistence';
import { MAX_IMPORT_BYTES, Storage } from './storage';

const SCHEME = 'app';
const HOST = 'bundle';
const ORIGIN = `${SCHEME}://${HOST}`;

// Pruebas automáticas: permite aislar la carpeta de datos.
if (process.env.MESA_USER_DATA) app.setPath('userData', path.resolve(process.env.MESA_USER_DATA));

// Identificador estable (coincide con build.appId): en Windows agrupa la barra de tareas y las notificaciones.
app.setAppUserModelId('ar.mesadeestudio.app');

protocol.registerSchemesAsPrivileged([
  { scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true } },
]);

const rendererRoot = path.join(__dirname, '..', '..', 'renderer');
const iconPath = app.isPackaged
  ? path.join(process.resourcesPath, 'icon.ico')
  : path.join(__dirname, '..', '..', '..', 'build', 'icon.ico');

let mainWindow: BrowserWindow | null = null;
let storage: Storage;

function serveBundle(): void {
  protocol.handle(SCHEME, (request) => {
    const url = new URL(request.url);
    if (url.host !== HOST) return new Response('No encontrado', { status: 404 });
    const rel = decodeURIComponent(url.pathname).replace(/^\/+/, '') || 'index.html';
    const target = path.normalize(path.join(rendererRoot, rel));
    // Evita salir de la carpeta del bundle.
    if (!target.startsWith(rendererRoot + path.sep) && target !== rendererRoot) return new Response('Prohibido', { status: 403 });
    return net.fetch(pathToFileURL(target).toString());
  });
}

/** Solo se aceptan llamadas IPC desde la página propia. */
function trusted(event: IpcMainInvokeEvent): boolean {
  const url = event.senderFrame?.url ?? '';
  return url.startsWith(`${ORIGIN}/`);
}

function handle(channel: string, fn: (event: IpcMainInvokeEvent, ...args: unknown[]) => Promise<unknown>): void {
  ipcMain.handle(channel, async (event, ...args) => {
    if (!trusted(event)) throw new Error('Origen no autorizado');
    return fn(event, ...args);
  });
}

function registerIpc(): void {
  handle(IPC.loadHistory, () => storage.loadHistory());
  handle(IPC.saveHistory, (_e, entries) => storage.saveHistory(entries));
  handle(IPC.loadPreferences, () => storage.loadPreferences());
  handle(IPC.savePreferences, (_e, prefs) => storage.savePreferences(prefs));
  handle(IPC.appInfo, async () => ({ version: app.getVersion(), dataPath: app.getPath('userData') }));

  handle(IPC.exportHistory, async (_e, entries) => {
    const { entries: valid } = parseHistory(Array.isArray(entries) ? entries : []);
    let filePath = process.env.MESA_TEST_EXPORT_PATH;
    if (!filePath) {
      const stamp = new Date().toISOString().slice(0, 10);
      const res = await dialog.showSaveDialog(mainWindow!, {
        title: 'Exportar historial',
        defaultPath: path.join(app.getPath('documents'), `mesa-de-estudio-historial-${stamp}.json`),
        filters: [{ name: 'Historial JSON', extensions: ['json'] }],
      });
      if (res.canceled || !res.filePath) return null;
      filePath = res.filePath;
    }
    await storage.writeJsonAtomic(filePath, makeHistoryFile(valid));
    return filePath;
  });

  handle(IPC.importHistory, async () => {
    let filePath = process.env.MESA_TEST_IMPORT_PATH;
    if (!filePath) {
      const res = await dialog.showOpenDialog(mainWindow!, {
        title: 'Importar historial',
        properties: ['openFile'],
        filters: [{ name: 'Historial JSON', extensions: ['json'] }],
      });
      if (res.canceled || !res.filePaths[0]) return null;
      filePath = res.filePaths[0];
    }
    const stat = await fs.stat(filePath);
    if (stat.size > MAX_IMPORT_BYTES) throw new Error('El archivo es demasiado grande para ser un historial (máximo 10 MB).');
    let data: unknown;
    try {
      data = JSON.parse(await fs.readFile(filePath, 'utf8'));
    } catch {
      throw new Error('El archivo no es un JSON válido.');
    }
    return parseHistory(data);
  });
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 400,
    minHeight: 500,
    title: 'Mesa de Estudio',
    icon: iconPath,
    backgroundColor: '#0f1714',
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
      spellcheck: false,
      devTools: !app.isPackaged || process.env.MESA_DEVTOOLS === '1',
    },
  });
  mainWindow.once('ready-to-show', () => mainWindow?.show());
  // Sin navegación ni ventanas nuevas: los enlaces externos se abren en el navegador del sistema.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith(`${ORIGIN}/`)) event.preventDefault();
  });
  void mainWindow.loadURL(`${ORIGIN}/index.html`);
  mainWindow.on('closed', () => (mainWindow = null));
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    storage = new Storage(app.getPath('userData'));
    Menu.setApplicationMenu(null);
    session.defaultSession.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
    serveBundle();
    registerIpc();
    createWindow();
  });

  app.on('window-all-closed', () => app.quit());
}
