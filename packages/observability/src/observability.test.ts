import { PassThrough } from 'node:stream';
import { describe, expect, it } from 'vitest';
import {
  createLogger,
  getRequestContext,
  runWithRequestContext,
  updateRequestContext,
} from './index.js';

function createBufferLogger() {
  const lines: string[] = [];
  const stream = new PassThrough();
  stream.on('data', (chunk: Buffer) => {
    const text = chunk.toString('utf8');
    for (const line of text.split('\n')) {
      if (line.trim().length > 0) {
        lines.push(line);
      }
    }
  });
  const logger = createLogger({
    service: 'orbitdesk-test',
    level: 'debug',
    destination: stream,
  });
  return { logger, lines };
}

describe('@orbitdesk/observability', () => {
  it('attaches requestId, traceId, and tenant metadata from async context', () => {
    const { logger, lines } = createBufferLogger();

    runWithRequestContext({ requestId: 'req-1234', traceId: 'trace-5678' }, () => {
      updateRequestContext({ organizationId: 'org-1', actorUserId: 'user-2' });
      expect(getRequestContext()?.organizationId).toBe('org-1');
      logger.info({ action: 'health_check' }, 'checked health');
    });

    expect(lines).toHaveLength(1);
    const parsed = JSON.parse(lines[0] ?? '{}') as Record<string, unknown>;
    expect(parsed.service).toBe('orbitdesk-test');
    expect(parsed.requestId).toBe('req-1234');
    expect(parsed.traceId).toBe('trace-5678');
    expect(parsed.organizationId).toBe('org-1');
    expect(parsed.actorUserId).toBe('user-2');
    expect(parsed.msg).toBe('checked health');
  });

  it('redacts credentials, tokens, and authorization headers', () => {
    const { logger, lines } = createBufferLogger();

    logger.info(
      {
        password: 'my-secret-password',
        user: { token: 'jwt-secret-token', apiKey: 'key-123' },
        req: { headers: { authorization: 'Bearer super-secret', host: 'localhost' } },
      },
      'incoming request',
    );

    expect(lines).toHaveLength(1);
    const raw = lines[0] ?? '';
    expect(raw).not.toContain('my-secret-password');
    expect(raw).not.toContain('jwt-secret-token');
    expect(raw).not.toContain('key-123');
    expect(raw).not.toContain('Bearer super-secret');
    expect(raw).toContain('[REDACTED]');
    expect(raw).toContain('localhost');
  });
});
