import { spawn, spawnSync } from 'node:child_process';
import console from 'node:console';
import process from 'node:process';
import { setTimeout } from 'node:timers';

console.log('[orbitdesk:start-combined] Running idempotent database migrations...');
const migrateResult = spawnSync(process.execPath, ['packages/database/dist/migrate-cli.js'], {
  stdio: 'inherit',
  env: process.env,
});

if ((migrateResult.status ?? 1) !== 0) {
  console.error('[orbitdesk:start-combined] Database migrations failed; aborting startup.');
  process.exit(migrateResult.status ?? 1);
}

const workerEnv = {
  ...process.env,
  WORKER_HEALTH_PORT: process.env.WORKER_HEALTH_PORT ?? '4001',
};

const apiChild = spawn(process.execPath, ['apps/api/dist/server.js'], {
  stdio: 'inherit',
  env: process.env,
});

const workerChild = spawn(process.execPath, ['apps/worker/dist/index.js'], {
  stdio: 'inherit',
  env: workerEnv,
});

let shuttingDown = false;

function shutdown(signal, exitCode = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[orbitdesk:start-combined] Received ${signal}; stopping API and worker...`);
  if (!apiChild.killed) apiChild.kill('SIGTERM');
  if (!workerChild.killed) workerChild.kill('SIGTERM');

  const timer = setTimeout(() => {
    if (!apiChild.killed) apiChild.kill('SIGKILL');
    if (!workerChild.killed) workerChild.kill('SIGKILL');
    process.exit(exitCode);
  }, 5000);
  timer.unref();
}

apiChild.once('exit', (code, signal) => {
  if (!shuttingDown) {
    console.error(
      `[orbitdesk:start-combined] API exited unexpectedly (code=${code ?? 'null'}, signal=${signal ?? 'null'}).`,
    );
    shutdown('api-exit', code ?? 1);
  }
});

workerChild.once('exit', (code, signal) => {
  if (!shuttingDown) {
    console.warn(
      `[orbitdesk:start-combined] Worker exited (code=${code ?? 'null'}, signal=${signal ?? 'null'}).`,
    );
  }
});

process.once('SIGINT', () => shutdown('SIGINT', 0));
process.once('SIGTERM', () => shutdown('SIGTERM', 0));
