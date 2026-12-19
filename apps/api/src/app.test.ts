import { PassThrough } from 'node:stream';
import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import {
  ApiErrorResponseSchema,
  HealthResponseSchema,
  ReadinessResponseSchema,
  createSuccessResponseSchema,
} from '@orbitdesk/contracts';
import { createLogger } from '@orbitdesk/observability';
import { createApp } from './app.js';
import { createErrorHandler } from './middleware/error-handler.js';
import { createRequestContextMiddleware } from './middleware/request-context.js';

function createTestLogger() {
  return createLogger({
    service: 'orbitdesk-api-test',
    level: 'silent',
    destination: new PassThrough(),
  });
}

describe('@orbitdesk/api', () => {
  const baseConfig = {
    NODE_ENV: 'test' as const,
    WEB_ORIGIN: 'http://localhost:5173',
  };

  it('serves GET /health and GET /api/v1/health with correlation headers', async () => {
    const app = createApp({
      config: baseConfig,
      logger: createTestLogger(),
      readinessChecks: {
        postgres: async () => ({ status: 'ok', latencyMs: 2 }),
        redis: async () => ({ status: 'ok', latencyMs: 1 }),
      },
    });

    const response = await request(app)
      .get('/health')
      .set('x-request-id', 'req-valid-12345')
      .expect(200);

    expect(response.headers['x-request-id']).toBe('req-valid-12345');
    expect(response.headers['x-trace-id']).toBeDefined();

    const parsed = createSuccessResponseSchema(HealthResponseSchema).parse(response.body);
    expect(parsed.data.status).toBe('ok');
    expect(parsed.data.service).toBe('orbitdesk-api');
    expect(parsed.meta.requestId).toBe('req-valid-12345');

    const v1Response = await request(app).get('/api/v1/health').expect(200);
    expect(v1Response.body.ok).toBe(true);

    const livezResponse = await request(app).get('/livez').expect(200);
    expect(livezResponse.body.ok).toBe(true);

    const statusResponse = await request(app).get('/api/v1/status').expect(200);
    expect(statusResponse.body.ok).toBe(true);
  });

  it('replaces malformed correlation IDs from untrusted headers', async () => {
    const app = createApp({
      config: baseConfig,
      logger: createTestLogger(),
      readinessChecks: {
        postgres: async () => ({ status: 'ok', latencyMs: 1 }),
      },
    });

    const response = await request(app).get('/health').set('x-request-id', 'bad id!').expect(200);
    expect(response.headers['x-request-id']).not.toBe('bad id!');
    expect(response.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('returns 200 on GET /ready when all dependencies are healthy', async () => {
    const app = createApp({
      config: baseConfig,
      logger: createTestLogger(),
      readinessChecks: {
        postgres: async () => ({ status: 'ok', latencyMs: 3 }),
        redis: async () => ({ status: 'ok', latencyMs: 2 }),
      },
    });

    const response = await request(app).get('/ready').expect(200);
    const parsed = createSuccessResponseSchema(ReadinessResponseSchema).parse(response.body);
    expect(parsed.data.status).toBe('ready');
    expect(parsed.data.dependencies.postgres?.status).toBe('ok');
    expect(parsed.data.dependencies.redis?.status).toBe('ok');
  });

  it('returns 503 with SERVICE_UNAVAILABLE when a dependency fails', async () => {
    const app = createApp({
      config: baseConfig,
      logger: createTestLogger(),
      readinessChecks: {
        postgres: async () => ({
          status: 'error',
          latencyMs: 5,
          message: 'Database connection unavailable',
        }),
        redis: async () => ({ status: 'ok', latencyMs: 1 }),
      },
    });

    const response = await request(app).get('/ready').expect(503);
    const parsed = ApiErrorResponseSchema.parse(response.body);
    expect(parsed.error.code).toBe('SERVICE_UNAVAILABLE');
    expect(parsed.error.details).toMatchObject({
      status: 'not_ready',
      dependencies: {
        postgres: { status: 'error' },
        redis: { status: 'ok' },
      },
    });
  });

  it('returns structured 404 for unknown routes', async () => {
    const app = createApp({
      config: baseConfig,
      logger: createTestLogger(),
      readinessChecks: {},
    });

    const response = await request(app).get('/api/v1/does-not-exist').expect(404);
    const parsed = ApiErrorResponseSchema.parse(response.body);
    expect(parsed.error.code).toBe('NOT_FOUND');
  });

  it('sanitizes unexpected errors without leaking internal messages', async () => {
    const logger = createTestLogger();
    const app = express();
    app.use(createRequestContextMiddleware(logger));
    app.get('/boom', () => {
      throw new Error('sensitive internal stack postgres://user:secret@host/db');
    });
    app.use(createErrorHandler(logger));

    const response = await request(app).get('/boom').expect(500);
    const parsed = ApiErrorResponseSchema.parse(response.body);
    expect(parsed.error.code).toBe('INTERNAL_ERROR');
    expect(parsed.error.message).toBe('An unexpected error occurred');
    expect(JSON.stringify(response.body)).not.toContain('secret');
    expect(JSON.stringify(response.body)).not.toContain('postgres://');
  });

  it('enables trust proxy and normalizes trailing slashes on WEB_ORIGIN in production', async () => {
    const app = createApp({
      config: {
        NODE_ENV: 'production',
        WEB_ORIGIN: 'https://orbitdesk.vercel.app/',
      },
      logger: createTestLogger(),
      readinessChecks: {
        postgres: async () => ({ status: 'ok', latencyMs: 1 }),
      },
    });

    expect(app.get('trust proxy')).toBe(1);

    const response = await request(app)
      .get('/health')
      .set('Origin', 'https://orbitdesk.vercel.app')
      .set('X-Forwarded-For', '203.0.113.10')
      .expect(200);

    expect(response.headers['access-control-allow-origin']).toBe('https://orbitdesk.vercel.app');
    expect(response.headers['access-control-allow-credentials']).toBe('true');
  });
});
