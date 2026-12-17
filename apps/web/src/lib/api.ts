import {
  ApiErrorResponseSchema,
  HealthResponseSchema,
  ReadinessResponseSchema,
  createSuccessResponseSchema,
  type HealthResponse,
  type ReadinessResponse,
} from '@orbitdesk/contracts';

export interface SystemStatusSnapshot {
  health: HealthResponse;
  readiness: ReadinessResponse;
  requestId: string;
}

const HealthSuccessSchema = createSuccessResponseSchema(HealthResponseSchema);
const ReadinessSuccessSchema = createSuccessResponseSchema(ReadinessResponseSchema);

/**
 * Fetches and validates API liveness and dependency readiness from OrbitDesk API.
 */
export async function fetchSystemStatus(
  baseUrl: string,
  timeoutMs = 4000,
): Promise<SystemStatusSnapshot> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const normalizedBase = baseUrl.replace(/\/+$/, '');

  try {
    const [healthRes, readyRes] = await Promise.all([
      fetch(`${normalizedBase}/health`, { signal: controller.signal }),
      fetch(`${normalizedBase}/ready`, { signal: controller.signal }),
    ]);

    const healthJson: unknown = await healthRes.json();
    const healthParsed = HealthSuccessSchema.safeParse(healthJson);
    if (!healthRes.ok || !healthParsed.success) {
      throw new Error('API liveness probe returned an invalid or failed response.');
    }

    const readyJson: unknown = await readyRes.json();
    const readySuccess = ReadinessSuccessSchema.safeParse(readyJson);
    if (readySuccess.success) {
      return {
        health: healthParsed.data.data,
        readiness: readySuccess.data.data,
        requestId: readySuccess.data.meta.requestId,
      };
    }

    const readyError = ApiErrorResponseSchema.safeParse(readyJson);
    if (readyError.success && readyError.data.error.details) {
      const degraded = ReadinessResponseSchema.safeParse(readyError.data.error.details);
      if (degraded.success) {
        return {
          health: healthParsed.data.data,
          readiness: degraded.data,
          requestId: readyError.data.meta.requestId,
        };
      }
    }

    throw new Error('API readiness probe returned an unexpected payload.');
  } finally {
    clearTimeout(timer);
  }
}
