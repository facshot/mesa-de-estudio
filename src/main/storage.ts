import { promises as fs } from 'node:fs';
import path from 'node:path';
import {
  HistoryEntry, makeHistoryFile, parseHistory, Preferences, sanitizePreferences,
} from '../core/persistence';

/** Archivos JSON en la carpeta de datos de la aplicación (userData). Escritura atómica: temporal + rename. */
export class Storage {
  constructor(private readonly dir: string) {}

  private file(name: string) {
    return path.join(this.dir, name);
  }

  private async readJson(name: string): Promise<unknown> {
    try {
      const raw = await fs.readFile(this.file(name), 'utf8');
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }

  async writeJsonAtomic(target: string, data: unknown): Promise<void> {
    await fs.mkdir(path.dirname(target), { recursive: true });
    const tmp = `${target}.${process.pid}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(data, null, 2), 'utf8');
    await fs.rename(tmp, target);
  }

  async loadHistory(): Promise<HistoryEntry[]> {
    const data = await this.readJson('history.json');
    if (!data) return [];
    try {
      return parseHistory(data).entries;
    } catch {
      return [];
    }
  }

  async saveHistory(entries: unknown): Promise<boolean> {
    const { entries: valid } = parseHistory(Array.isArray(entries) ? entries : []);
    await this.writeJsonAtomic(this.file('history.json'), makeHistoryFile(valid));
    return true;
  }

  async loadPreferences(): Promise<Preferences> {
    return sanitizePreferences(await this.readJson('preferences.json'));
  }

  async savePreferences(prefs: unknown): Promise<boolean> {
    await this.writeJsonAtomic(this.file('preferences.json'), sanitizePreferences(prefs));
    return true;
  }
}

export const MAX_IMPORT_BYTES = 10 * 1024 * 1024;
