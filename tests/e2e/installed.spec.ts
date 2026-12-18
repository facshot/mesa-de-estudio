import { test, expect, _electron as electron } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * Prueba la aplicación ya instalada (o la carpeta win-unpacked).
 * Uso: MESA_EXE="C:\...\Mesa de Estudio.exe" npx playwright test installed
 */
const exe = process.env.MESA_EXE;

test.skip(!exe, 'Definí MESA_EXE con la ruta del ejecutable instalado');

test('la app instalada analiza el ejemplo sin usar la red', async () => {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined && k !== 'ELECTRON_RUN_AS_NODE') env[k] = v;
  env.MESA_USER_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'mesa-installed-'));
  const app = await electron.launch({ executablePath: exe!, args: [], env });
  const page = await app.firstWindow();
  const external: string[] = [];
  page.on('request', (r) => { if (!r.url().startsWith('app://') && !r.url().startsWith('data:') && !r.url().startsWith('blob:')) external.push(r.url()); });
  await page.waitForSelector('body[data-ready="1"]');
  expect(await app.evaluate(({ app }) => app.isPackaged)).toBe(true);
  await page.keyboard.press('Control+e');
  await expect(page.locator('.verdict')).toBeVisible({ timeout: 20000 });
  await expect(page.locator('.verdict .headline')).toContainText('fichas');
  expect(external).toEqual([]);
  const title = await page.title();
  expect(title).toBe('Mesa de Estudio');
  await app.close();
});
