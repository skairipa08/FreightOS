// Run from apps/api. Only completed JavaScript output should restart Nest.
const { spawn } = require('node:child_process');
const { watch } = require('node:fs');
const { resolve } = require('node:path');

function launch() {
  const child = spawn(process.execPath, ['dist/src/main.js'], { stdio: 'inherit' });
  child.once('exit', code => {
    if (!child.killed) console.error('API exited', code, 'Waiting for a rebuild.');
  });
  return child;
}

let api = launch();
let timer;
function restart() {
  if (api.exitCode !== null || api.signalCode !== null) {
    api = launch();
  } else if (!api.killed) {
    api.once('exit', () => { api = launch(); });
    api.kill();
  }
}

for (const folder of ['dist/src', ...process.argv.slice(2)]) {
  watch(resolve(folder), { recursive: true }, (_, name) => {
    if (!name?.endsWith('.js')) return;
    clearTimeout(timer);
    timer = setTimeout(restart, 500);
  });
}
