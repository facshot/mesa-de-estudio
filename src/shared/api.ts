import type { HistoryEntry, Preferences } from '../core/persistence';

/** API expuesta por el preload en `window.mesa`. Solo operaciones específicas, sin acceso general a archivos. */
export interface MesaApi {
  loadHistory(): Promise<HistoryEntry[]>;
  saveHistory(entries: HistoryEntry[]): Promise<boolean>;
  /** Abre un diálogo para guardar el historial como JSON. Devuelve la ruta o null si se canceló. */
  exportHistory(entries: HistoryEntry[]): Promise<string | null>;
  /** Abre un diálogo para elegir un JSON. Devuelve las entradas válidas, o null si se canceló. */
  importHistory(): Promise<{ entries: HistoryEntry[]; rejected: number } | null>;
  loadPreferences(): Promise<Preferences>;
  savePreferences(prefs: Preferences): Promise<boolean>;
  appInfo(): Promise<{ version: string; dataPath: string }>;
}

export const IPC = {
  loadHistory: 'mesa:history:load',
  saveHistory: 'mesa:history:save',
  exportHistory: 'mesa:history:export',
  importHistory: 'mesa:history:import',
  loadPreferences: 'mesa:prefs:load',
  savePreferences: 'mesa:prefs:save',
  appInfo: 'mesa:app:info',
} as const;
