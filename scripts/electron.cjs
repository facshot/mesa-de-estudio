// Lanza Electron sin ELECTRON_RUN_AS_NODE (VS Code lo define en su terminal y hace que Electron arranque como Node).
const { spawn } = require('node:child_process');
const electron = require('electron');
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
const child = spawn(electron, process.argv.slice(2), { stdio: 'inherit', env });
child.on('exit', (code) => process.exit(code ?? 0));
