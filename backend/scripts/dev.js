const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const tscCmd = process.platform === 'win32' ? 'npx.cmd' : 'npx';
const tsc = spawn(tscCmd, ['tsc', '-w', '-p', 'tsconfig.json'], {
  stdio: 'inherit',
});

let server = null;
const distEntry = path.join(__dirname, '..', 'dist', 'index.js');

function startServer() {
  if (server) {
    return;
  }
  server = spawn('node', ['--watch', distEntry], { stdio: 'inherit' });
  server.on('exit', () => {
    server = null;
  });
}

function waitForBuild() {
  if (fs.existsSync(distEntry)) {
    startServer();
  } else {
    setTimeout(waitForBuild, 500);
  }
}

waitForBuild();

function shutdown() {
  if (server) {
    server.kill('SIGTERM');
  }
  tsc.kill('SIGTERM');
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
