import { z } from 'zod';

/**
 * Canonical API error codes shared across backend services and frontend clients.
 */
export const ErrorCodeSchema = z.enum([
  'VALIDATION_ERROR',
  'UNAUTHORIZED',
  'FORBIDDEN',
  'NOT_FOUND',
  'CONFLICT',
  'RATE_LIMITED',
  'SERVICE_UNAVAILABLE',
  'INTERNAL_ERROR',
]);

export type ErrorCode = z.infer<typeof ErrorCodeSchema>;

export const ResponseMetaSchema = z.object({
  requestId: z.string().min(1),
  timestamp: z.string().datetime(),
});

export type ResponseMeta = z.infer<typeof ResponseMetaSchema>;

/**
 * Wraps a typed payload schema in the standard OrbitDesk API success envelope.
 */
export function createSuccessResponseSchema<T extends z.ZodTypeAny>(dataSchema: T) {
  return z.object({
    ok: z.literal(true),
    data: dataSchema,
    meta: ResponseMetaSchema,
  });
}

export interface ApiSuccessResponse<T> {
  ok: true;
  data: T;
  meta: ResponseMeta;
}

export const ApiErrorDetailSchema = z.object({
  code: ErrorCodeSchema,
  message: z.string().min(1),
  details: z.record(z.unknown()).optional(),
});

export const ApiErrorResponseSchema = z.object({
  ok: z.literal(false),
  error: ApiErrorDetailSchema,
  meta: ResponseMetaSchema,
});

export type ApiErrorResponse = z.infer<typeof ApiErrorResponseSchema>;

export const DependencyStatusSchema = z.object({
  status: z.enum(['ok', 'error']),
  latencyMs: z.number().nonnegative(),
  message: z.string().optional(),
});

export type DependencyStatus = z.infer<typeof DependencyStatusSchema>;

export const HealthResponseSchema = z.object({
  status: z.literal('ok'),
  service: z.string().min(1),
  version: z.string().min(1),
  uptimeSeconds: z.number().nonnegative(),
});

export type HealthResponse = z.infer<typeof HealthResponseSchema>;

export const ReadinessResponseSchema = z.object({
  status: z.enum(['ready', 'not_ready']),
  service: z.string().min(1),
  dependencies: z.record(DependencyStatusSchema),
});

export type ReadinessResponse = z.infer<typeof ReadinessResponseSchema>;

export const PaginationQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  cursor: z.string().min(1).max(256).optional(),
});

export type PaginationQuery = z.infer<typeof PaginationQuerySchema>;

/**
 * Constructs a standard API success envelope with a UTC ISO timestamp.
 */
export function buildSuccessResponse<T>(data: T, requestId: string): ApiSuccessResponse<T> {
  return {
    ok: true,
    data,
    meta: {
      requestId,
      timestamp: new Date().toISOString(),
    },
  };
}

/**
 * Constructs a standard API error envelope without leaking internal details.
 */
export function buildErrorResponse(
  code: ErrorCode,
  message: string,
  requestId: string,
  details?: Record<string, unknown>,
): ApiErrorResponse {
  return {
    ok: false,
    error: {
      code,
      message,
      ...(details !== undefined ? { details } : {}),
    },
    meta: {
      requestId,
      timestamp: new Date().toISOString(),
    },
  };
}
