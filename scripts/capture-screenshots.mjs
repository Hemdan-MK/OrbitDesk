import { spawnSync } from 'node:child_process';
import process from 'node:process';

const cliPath = 'node_modules/@playwright/test/cli.js';
const result = spawnSync(process.execPath, [cliPath, 'test', 'e2e/capture-screenshots.spec.ts'], {
  stdio: 'inherit',
  env: {
    ...process.env,
    ORBITDESK_CAPTURE_SCREENSHOTS: '1',
  },
});

process.exit(result.status ?? 1);
