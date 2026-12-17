import { describe, expect, it } from 'vitest';
import {
  ApiErrorResponseSchema,
  HealthResponseSchema,
  PaginationQuerySchema,
  ReadinessResponseSchema,
  buildErrorResponse,
  buildSuccessResponse,
  createSuccessResponseSchema,
} from './index.js';

describe('@orbitdesk/contracts', () => {
  it('validates and builds success responses', () => {
    const payload = {
      status: 'ok' as const,
      service: 'orbitdesk-api',
      version: '0.1.0',
      uptimeSeconds: 12.5,
    };
    const envelope = buildSuccessResponse(payload, 'req-12345678');
    const schema = createSuccessResponseSchema(HealthResponseSchema);

    const parsed = schema.parse(envelope);
    expect(parsed.ok).toBe(true);
    expect(parsed.data.service).toBe('orbitdesk-api');
    expect(parsed.meta.requestId).toBe('req-12345678');
  });

  it('validates and builds error responses', () => {
    const errorEnvelope = buildErrorResponse(
      'SERVICE_UNAVAILABLE',
      'Dependencies not ready',
      'req-abcdef12',
      {
        status: 'not_ready',
      },
    );

    const parsed = ApiErrorResponseSchema.parse(errorEnvelope);
    expect(parsed.ok).toBe(false);
    expect(parsed.error.code).toBe('SERVICE_UNAVAILABLE');
    expect(parsed.meta.requestId).toBe('req-abcdef12');
  });

  it('validates readiness payloads and rejects invalid dependency status', () => {
    const valid = ReadinessResponseSchema.parse({
      status: 'ready',
      service: 'orbitdesk-api',
      dependencies: {
        postgres: { status: 'ok', latencyMs: 3 },
        redis: { status: 'ok', latencyMs: 1 },
      },
    });
    expect(valid.status).toBe('ready');

    expect(() =>
      ReadinessResponseSchema.parse({
        status: 'ready',
        service: 'orbitdesk-api',
        dependencies: {
          postgres: { status: 'unknown', latencyMs: -1 },
        },
      }),
    ).toThrow();
  });

  it('applies pagination bounds and defaults', () => {
    expect(PaginationQuerySchema.parse({})).toEqual({ limit: 20 });
    expect(PaginationQuerySchema.parse({ limit: '50', cursor: 'abc' })).toEqual({
      limit: 50,
      cursor: 'abc',
    });
    expect(() => PaginationQuerySchema.parse({ limit: 101 })).toThrow();
    expect(() => PaginationQuerySchema.parse({ limit: 0 })).toThrow();
  });
});
