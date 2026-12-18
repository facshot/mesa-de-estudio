// Genera build/installerSidebar.bmp y build/uninstallerSidebar.bmp (164×314, 24 bits) para el asistente NSIS.
// Uso: node scripts/electron.cjs scripts/build-sidebar.cjs
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const svg = fs.readFileSync(path.join(root, 'build', 'icon.svg'), 'utf8').replace('<svg ', '<svg width="96" height="96" ');
const W = 164, H = 314;

function toBmp24(bgra, width, height) {
  const rowSize = Math.ceil((width * 3) / 4) * 4;
  const data = Buffer.alloc(rowSize * height);
  for (let y = 0; y < height; y++) {
    const src = (height - 1 - y) * width * 4; // BMP: de abajo hacia arriba
    for (let x = 0; x < width; x++) {
      const i = src + x * 4, o = y * rowSize + x * 3;
      data[o] = bgra[i]; data[o + 1] = bgra[i + 1]; data[o + 2] = bgra[i + 2];
    }
  }
  const header = Buffer.alloc(54);
  header.write('BM', 0);
  header.writeUInt32LE(54 + data.length, 2);
  header.writeUInt32LE(54, 10);
  header.writeUInt32LE(40, 14);
  header.writeInt32LE(width, 18);
  header.writeInt32LE(height, 22);
  header.writeUInt16LE(1, 26);
  header.writeUInt16LE(24, 28);
  header.writeUInt32LE(data.length, 34);
  header.writeInt32LE(2835, 38);
  header.writeInt32LE(2835, 42);
  return Buffer.concat([header, data]);
}

async function render(win, subtitle) {
  const html = `<html><body style="margin:0;width:${W}px;height:${H}px;overflow:hidden;
    background:radial-gradient(ellipse at 50% 20%,#2f6b4f,#10261d 75%);font-family:'Segoe UI',sans-serif;color:#f1ede4">
    <div style="position:absolute;top:44px;left:0;right:0;text-align:center">${svg}</div>
    <div style="position:absolute;top:156px;left:0;right:0;text-align:center;font:700 21px Georgia,serif;line-height:1.15">Mesa de<br>Estudio</div>
    <div style="position:absolute;top:212px;left:14px;right:14px;text-align:center;font-size:11.5px;color:#cfe3d8;line-height:1.35">${subtitle}</div>
    <div style="position:absolute;bottom:22px;left:0;right:0;text-align:center;font-size:20px;letter-spacing:6px">
      <span style="color:#f1ede4">♠</span><span style="color:#ff6f82">♥</span><span style="color:#6aa6ff">♦</span><span style="color:#5fcf87">♣</span></div>
  </body></html>`;
  await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
  await new Promise((r) => setTimeout(r, 400));
  const img = await win.webContents.capturePage({ x: 0, y: 0, width: W, height: H });
  const sized = img.resize({ width: W, height: H, quality: 'best' });
  return toBmp24(sized.toBitmap(), W, H);
}

app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: W, height: H, show: false, frame: false, useContentSize: true, webPreferences: { offscreen: true } });
  fs.writeFileSync(path.join(root, 'build', 'installerSidebar.bmp'), await render(win, "Entrenador de Texas Hold'em No-Limit"));
  fs.writeFileSync(path.join(root, 'build', 'uninstallerSidebar.bmp'), await render(win, 'Tu historial y tus preferencias se conservan al desinstalar.'));
  console.log('Imágenes laterales del instalador generadas.');
  app.quit();
});
