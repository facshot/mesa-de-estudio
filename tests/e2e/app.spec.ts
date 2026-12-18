import { test, expect, _electron as electron, ElectronApplication, Page } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = path.join(__dirname, '..', '..');
const shots = path.join(root, 'test-results', 'screens');

function cleanEnv(extra: Record<string, string>) {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined && k !== 'ELECTRON_RUN_AS_NODE') env[k] = v;
  return { ...env, ...extra };
}

async function launch(userData: string, extra: Record<string, string> = {}): Promise<{ app: ElectronApplication; page: Page }> {
  const app = await electron.launch({ args: [root], env: cleanEnv({ MESA_USER_DATA: userData, ...extra }) });
  const page = await app.firstWindow();
  await page.waitForSelector('body[data-ready="1"]');
  return { app, page };
}

async function pickScenario(page: Page, id: string) {
  await page.selectOption('#scenario', id);
}

const verdict = (page: Page) => page.locator('.verdict');

test.describe('Mesa de Estudio (Electron)', () => {
  let dir: string;
  test.beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mesa-e2e-'));
    fs.mkdirSync(shots, { recursive: true });
  });

  test('seguridad del proceso de Electron', async () => {
    const { app, page } = await launch(path.join(dir, 'sec'));
    const prefs = await app.evaluate(({ BrowserWindow }) => {
      const p = (BrowserWindow.getAllWindows()[0].webContents as any).getLastWebPreferences();
      return { contextIsolation: p.contextIsolation, sandbox: p.sandbox, nodeIntegration: p.nodeIntegration };
    });
    expect(prefs).toEqual({ contextIsolation: true, sandbox: true, nodeIntegration: false });
    expect(await page.evaluate(() => typeof (window as any).require)).toBe('undefined');
    expect(await page.evaluate(() => typeof (window as any).process)).toBe('undefined');
    expect(await page.evaluate(() => Object.keys((window as any).mesa).sort())).toEqual(
      ['appInfo', 'exportHistory', 'importHistory', 'loadHistory', 'loadPreferences', 'savePreferences', 'saveHistory'].sort(),
    );
    await app.close();
  });

  test('ejemplo interactivo, validaciones y comparación de estrategias', async () => {
    const { app, page } = await launch(path.join(dir, 'flow'));
    // Ejemplo (Ctrl+E): analiza solo y muestra una acción con monto.
    await page.keyboard.press('Control+e');
    await expect(verdict(page)).toBeVisible({ timeout: 20000 });
    await expect(page.locator('#stageBadge')).toHaveText('Flop');
    const action = await verdict(page).getAttribute('data-action');
    expect(['IGUALAR', 'SUBIR']).toContain(action);
    await expect(page.locator('.verdict .headline')).toContainText('fichas');
    await expect(page.locator('.detail')).toContainText('Proyecto de color a picas (al as)');
    await expect(page.locator('.callout.next')).toContainText('vas a ver el turn');
    await page.screenshot({ path: path.join(shots, 'ejemplo.png') });

    // Carta duplicada: el A♠ ya está en uso y su botón queda deshabilitado.
    await page.locator('.slot[data-slot="5"]').click();
    await expect(page.locator('.card[data-card="12"]')).toBeDisabled();

    // Comparar estrategias en el escenario con diferencias reales.
    await pickScenario(page, 'semifarol');
    await expect(verdict(page)).toBeVisible({ timeout: 20000 });
    await page.locator('#strategyGroup input[value="conservadora"]').check({ force: true });
    await expect(verdict(page)).toHaveAttribute('data-action', 'PASAR');
    const eq1 = await page.getByTestId('equity').textContent();
    await page.locator('#strategyGroup input[value="agresiva"]').check({ force: true });
    await expect(verdict(page)).toHaveAttribute('data-action', 'APOSTAR');
    const eq2 = await page.getByTestId('equity').textContent();
    expect(eq2).toBe(eq1); // misma equidad, otra decisión
    await page.locator('#compare').click();
    await expect(page.locator('.compare tbody tr')).toHaveCount(3);
    await expect(page.locator('.compare tr[data-profile="conservadora"]')).toContainText('PASAR');
    await expect(page.locator('.compare tr[data-profile="agresiva"]')).toContainText('APOSTAR');
    await page.screenshot({ path: path.join(shots, 'comparar.png') });

    // Flop incompleto.
    await page.keyboard.press('Control+n');
    for (const c of ['12', '24', '5', '18']) await page.locator(`.card[data-card="${c}"]`).click();
    await expect(page.locator('#stageBadge')).toHaveText('Flop incompleto');
    await page.locator('#analyze').click();
    await expect(page.locator('#formErrors')).toContainText('El flop está incompleto');
    await expect(verdict(page)).toHaveCount(0);

    // Campos inválidos.
    await page.locator('.card[data-card="30"]').click();
    await page.fill('#pot', '');
    await page.locator('#analyze').click();
    await expect(page.locator('#formErrors')).toContainText('El bote actual');
    await page.fill('#pot', '100');
    await page.locator('input[name="facing"][value="bet"]').check({ force: true });
    await page.fill('#toCall', '500');
    await page.locator('#analyze').click();
    await expect(page.locator('#formErrors')).toContainText('no puede superar el bote');

    // Atajos visibles en la ayuda.
    await page.keyboard.press('F1');
    await expect(page.locator('#helpDialog')).toBeVisible();
    await expect(page.locator('#helpDialog .shortcuts')).toContainText('Analizar mano');
    await page.keyboard.press('Escape');
    await app.close();
  });

  test('cambiar cartas durante la simulación descarta el resultado anterior', async () => {
    const { app, page } = await launch(path.join(dir, 'stale'));
    await page.selectOption('#precision', 'precisa');
    await page.selectOption('#rivals', '8');
    await page.keyboard.press('Control+n');
    await page.locator('.card[data-card="12"]').click(); // A♠
    await page.locator('.card[data-card="11"]').click(); // K♠
    await page.locator('#analyze').click();
    await expect(page.getByTestId('progress')).toBeVisible();
    // Cambio de carta mientras calcula: reemplazo la segunda carta propia.
    await page.locator('.slot[data-slot="1"]').click();
    await page.locator('.card[data-card="36"]').click(); // Q♦
    await expect(page.getByTestId('stale')).toBeVisible();
    await page.waitForTimeout(6000); // más que la simulación
    await expect(verdict(page)).toHaveCount(0);
    await expect(page.getByTestId('stale')).toBeVisible();
    // Un análisis nuevo usa las cartas nuevas.
    await page.selectOption('#precision', 'rapida');
    await page.locator('#analyze').click();
    await expect(verdict(page)).toBeVisible({ timeout: 20000 });
    await expect(page.locator('.detail')).toContainText('AQ de distinto palo');
    await app.close();
  });

  test('el historial sobrevive al cierre y la reapertura; exportar e importar', async () => {
    const data = path.join(dir, 'persist');
    let { app, page } = await launch(data);
    await pickScenario(page, 'allin-iguala');
    await expect(verdict(page)).toHaveAttribute('data-action', 'IGUALAR', { timeout: 20000 });
    await pickScenario(page, 'river-retira');
    await expect(verdict(page)).toHaveAttribute('data-action', 'RETIRARTE', { timeout: 20000 });
    await page.waitForTimeout(800); // deja terminar el guardado de preferencias
    await app.close();
    expect(fs.existsSync(path.join(data, 'history.json'))).toBe(true);

    ({ app, page } = await launch(data, { MESA_TEST_EXPORT_PATH: path.join(dir, 'export.json') }));
    // Última configuración restaurada.
    await expect(page.locator('#stageBadge')).toHaveText('River');
    await page.keyboard.press('Control+h');
    await expect(page.locator('.history-item')).toHaveCount(2);
    await expect(page.locator('.history-item').first()).toContainText('RETIRARTE');
    await page.locator('#exportHistory').click();
    await expect(page.locator('#historyStatus')).toContainText('exportado');
    // Reabrir una mano para comparar decisiones.
    await page.locator('.history-item').nth(1).locator('[data-reopen]').click();
    await expect(verdict(page)).toHaveAttribute('data-action', 'IGUALAR');
    await expect(page.locator('.compare tbody tr')).toHaveCount(3);
    await app.close();

    const exported = JSON.parse(fs.readFileSync(path.join(dir, 'export.json'), 'utf8'));
    expect(exported.app).toBe('mesa-de-estudio');
    expect(exported.entries).toHaveLength(2);

    ({ app, page } = await launch(path.join(dir, 'import'), { MESA_TEST_IMPORT_PATH: path.join(dir, 'export.json') }));
    await page.keyboard.press('Control+h');
    await expect(page.locator('.history-item')).toHaveCount(0);
    await page.locator('#importHistory').click();
    await expect(page.locator('#historyStatus')).toContainText('Se importaron 2 manos nuevas');
    await expect(page.locator('.history-item')).toHaveCount(2);
    await app.close();
  });

  test('ventana chica: los paneles se apilan', async () => {
    const { app, page } = await launch(path.join(dir, 'small'));
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(700, 900));
    await page.waitForTimeout(400);
    await pickScenario(page, 'ejemplo');
    await expect(verdict(page)).toBeVisible({ timeout: 20000 });
    const left = await page.locator('.col-left').boundingBox();
    const right = await page.locator('.col-right').boundingBox();
    expect(right!.y).toBeGreaterThan(left!.y + left!.height - 1);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(overflow).toBe(false);
    await page.screenshot({ path: path.join(shots, 'chica.png'), fullPage: true });
    await app.close();
  });
});
