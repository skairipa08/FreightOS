// Run from the repository root with the accepted SEC-00 tools installed.
const { spawn, execFileSync } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { once } = require('node:events');
const { resolve } = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');

const label = 'org.freightos.sec01.owner';
const image = 'postgis/postgis:17-3.6-alpine@sha256:cd2ae468934722d6f61691198ab29d4d2fd94f3a8684bc3ee6f79459e374c1b0';
const docker = (...args) => execFileSync('docker', args, { encoding: 'utf8', timeout: 30000 }).trim();

async function provision(owner) {
  const { GenericContainer, Wait } = require(resolve('.sec00/node_modules/testcontainers'));
  const db = await new GenericContainer(image)
    .withName('freightos-sec01-' + owner)
    .withLabels({ [label]: owner })
    .withNetworkMode('none')
    .withEnvironment({ POSTGRES_DB: 'sec01', POSTGRES_PASSWORD: randomUUID() })
    .withWaitStrategy(Wait.forLogMessage('database system is ready to accept connections', 2))
    .start();
  process.send(db.getId());
  // The supervisor intentionally terminates this process before a normal stop.
  await once(process, 'disconnect');
}

function removeOwned(owner) {
  const ids = docker('ps', '-aq', '--no-trunc', '--filter', 'label=' + label + '=' + owner);
  if (!ids) return false;
  if (!/^[a-f0-9]{64}$/.test(ids)) throw new Error('Unexpected owned container count');
  const [container] = JSON.parse(docker('inspect', '--type', 'container', ids));
  if (container.Id !== ids || container.Name !== '/freightos-sec01-' + owner
      || container.Config.Labels[label] !== owner || container.HostConfig.NetworkMode !== 'none'
      || container.Mounts.some(mount => mount.Type !== 'volume' || !/^[a-f0-9]{64}$/.test(mount.Name))) {
    throw new Error('Container ownership or mount verification failed');
  }
  docker('rm', '-fv', ids);
  for (const { Name } of container.Mounts) {
    if (docker('volume', 'ls', '-q', '--filter', 'name=^' + Name + '$')) {
      throw new Error('Owned anonymous volume remains');
    }
  }
  if (docker('ps', '-aq', '--filter', 'id=' + ids)) throw new Error('Owned container remains');
  return true;
}

async function supervise() {
  const owner = randomUUID();
  const child = spawn(process.execPath, [__filename, owner], {
    env: { ...process.env, TESTCONTAINERS_RYUK_DISABLED: 'true' },
    stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
  });
  const exited = once(child, 'exit');
  const abort = new AbortController();
  const interrupt = () => abort.abort();
  process.once('SIGINT', interrupt);
  process.once('SIGTERM', interrupt);
  try {
    const id = await Promise.race([
      once(child, 'message', { signal: abort.signal }).then(([value]) => value),
      exited.then(() => { throw new Error('Fixture exited before readiness'); }),
      delay(90000, undefined, { signal: abort.signal, ref: false }).then(() => { throw new Error('Fixture readiness timeout'); }),
    ]);
    if (!/^[a-f0-9]{64}$/.test(id) || docker('inspect', '--format', '{{.State.Running}}', id) !== 'true') {
      throw new Error('Owned fixture did not start');
    }
  } finally {
    abort.abort();
    child.kill('SIGKILL');
    await exited;
    const removed = removeOwned(owner);
    process.off('SIGINT', interrupt);
    process.off('SIGTERM', interrupt);
    if (!removed) throw new Error('Owned fixture was never created');
  }
  console.log('Interruption cleanup verified for the owned container and its anonymous volumes.');
}

const task = process.send ? provision(process.argv[2]) : supervise();
task.catch(error => {
  console.error(error.message);
  process.exitCode = 1;
  if (process.connected) process.disconnect();
});
