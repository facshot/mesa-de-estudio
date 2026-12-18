/**
 * Preload con sandbox: solo puede usar el módulo 'electron'. No importa módulos locales en tiempo de ejecución
 * (los `import type` se borran al compilar). Expone operaciones puntuales; la validación se hace en el proceso principal.
 */
import { contextBridge, ipcRenderer } from 'electron';
import type { MesaApi } from '../shared/api';

// Copia literal de IPC (src/shared/api.ts) para no requerir módulos locales desde el preload con sandbox.
const IPC = {
  loadHistory: 'mesa:history:load',
  saveHistory: 'mesa:history:save',
  exportHistory: 'mesa:history:export',
  importHistory: 'mesa:history:import',
  loadPreferences: 'mesa:prefs:load',
  savePreferences: 'mesa:prefs:save',
  appInfo: 'mesa:app:info',
};

const api: MesaApi = {
  loadHistory: () => ipcRenderer.invoke(IPC.loadHistory),
  saveHistory: (entries) => ipcRenderer.invoke(IPC.saveHistory, entries),
  exportHistory: (entries) => ipcRenderer.invoke(IPC.exportHistory, entries),
  importHistory: () => ipcRenderer.invoke(IPC.importHistory),
  loadPreferences: () => ipcRenderer.invoke(IPC.loadPreferences),
  savePreferences: (prefs) => ipcRenderer.invoke(IPC.savePreferences, prefs),
  appInfo: () => ipcRenderer.invoke(IPC.appInfo),
};

contextBridge.exposeInMainWorld('mesa', api);
