import { spawn, type ChildProcess } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const ROOT_DIR = path.resolve(__dirname, '../..');

export interface StackHandle {
  apiUrl: string;
  workerHealthUrl: string;
  webUrl: string;
  stop: () => Promise<void>;
}

async function waitForHttp(url: string, logs: string[], timeoutMs = 30_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry until bound
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`Timed out waiting for ${url}\nProcess logs:\n${logs.join('')}`);
}

function killChild(child: ChildProcess | undefined): void {
  if (!child || child.killed) return;
  try {
    child.kill();
  } catch {
    // ignore already-exited child
  }
}

export async function startOrbitDeskStack(options?: {
  apiPort?: number;
  workerPort?: number;
  webPort?: number;
}): Promise<StackHandle> {
  const apiPort = options?.apiPort ?? 4100;
  const workerPort = options?.workerPort ?? 4101;
  const webPort = options?.webPort ?? 4173;
  const webUrl = `http://127.0.0.1:${webPort}`;
  const apiUrl = `http://127.0.0.1:${apiPort}`;
  const workerHealthUrl = `http://127.0.0.1:${workerPort}`;

  const sharedEnv: NodeJS.ProcessEnv = {
    ...process.env,
    NODE_ENV: 'test',
    LOG_LEVEL: 'warn',
    DATABASE_URL:
      process.env.DATABASE_URL ??
      'postgresql://orbitdesk:orbitdesk_dev_only@127.0.0.1:5432/orbitdesk',
    REDIS_URL: process.env.REDIS_URL ?? 'redis://127.0.0.1:6379/2',
    OBJECT_STORAGE_ENDPOINT: process.env.OBJECT_STORAGE_ENDPOINT ?? 'http://127.0.0.1:9010',
    OBJECT_STORAGE_BUCKET: process.env.OBJECT_STORAGE_BUCKET ?? 'orbitdesk-dev',
    OBJECT_STORAGE_ACCESS_KEY: process.env.OBJECT_STORAGE_ACCESS_KEY ?? 'orbitdesk',
    OBJECT_STORAGE_SECRET_KEY: process.env.OBJECT_STORAGE_SECRET_KEY ?? 'orbitdesk_dev_only',
    SESSION_SECRET: process.env.SESSION_SECRET ?? 'e2e-session-secret-minimum-32-chars-value',
    ACCESS_TOKEN_SECRET:
      process.env.ACCESS_TOKEN_SECRET ?? 'e2e-access-token-secret-min-32-chars-val',
    ENCRYPTION_MASTER_KEY:
      process.env.ENCRYPTION_MASTER_KEY ?? 'e2e-encryption-master-key-min-32-chars!!',
    LLM_PROVIDER: 'local_deterministic',
    EMBEDDING_PROVIDER: 'local_deterministic',
    VITE_ENABLE_COLD_START_LOADER: 'false',
    PORT: String(apiPort),
    WORKER_HEALTH_PORT: String(workerPort),
    WEB_ORIGIN: webUrl,
    VITE_API_BASE_URL: apiUrl,
  };

  const apiLogs: string[] = [];
  const workerLogs: string[] = [];
  const webLogs: string[] = [];

  const apiProc = spawn('node', ['apps/api/dist/server.js'], {
    cwd: ROOT_DIR,
    env: sharedEnv,
    stdio: 'pipe',
  });
  apiProc.stderr?.on('data', (d) => apiLogs.push(String(d)));
  apiProc.stdout?.on('data', (d) => apiLogs.push(String(d)));

  const workerProc = spawn('node', ['apps/worker/dist/index.js'], {
    cwd: ROOT_DIR,
    env: sharedEnv,
    stdio: 'pipe',
  });
  workerProc.stderr?.on('data', (d) => workerLogs.push(String(d)));
  workerProc.stdout?.on('data', (d) => workerLogs.push(String(d)));

  const webProc = spawn(
    'node',
    [
      path.join(ROOT_DIR, 'node_modules/vite/bin/vite.js'),
      '--host',
      '127.0.0.1',
      '--port',
      String(webPort),
      '--strictPort',
    ],
    {
      cwd: path.join(ROOT_DIR, 'apps/web'),
      env: sharedEnv,
      stdio: 'pipe',
    },
  );
  webProc.stderr?.on('data', (d) => webLogs.push(String(d)));

  try {
    await Promise.all([
      waitForHttp(`${apiUrl}/ready`, apiLogs),
      waitForHttp(`${workerHealthUrl}/health`, workerLogs),
      waitForHttp(webUrl, webLogs),
    ]);
    // Pre-warm Vite's module graph so cold CI runners finish optimizeDeps before Playwright opens /login.
    await waitForHttp(`${webUrl}/src/main.tsx`, webLogs, 45_000);
  } catch (err) {
    killChild(apiProc);
    killChild(workerProc);
    killChild(webProc);
    throw err;
  }

  return {
    apiUrl,
    workerHealthUrl,
    webUrl,
    stop: async () => {
      killChild(apiProc);
      killChild(workerProc);
      killChild(webProc);
      await new Promise((resolve) => setTimeout(resolve, 150));
    },
  };
}
