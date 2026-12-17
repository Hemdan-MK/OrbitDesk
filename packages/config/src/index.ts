import { z } from 'zod';

export const NodeEnvSchema = z.enum(['development', 'test', 'production']);
export type NodeEnv = z.infer<typeof NodeEnvSchema>;

export const LogLevelSchema = z.enum([
  'fatal',
  'error',
  'warn',
  'info',
  'debug',
  'trace',
  'silent',
]);
export type LogLevel = z.infer<typeof LogLevelSchema>;

const PostgresUrlSchema = z
  .string()
  .trim()
  .min(1, 'DATABASE_URL is required')
  .refine(
    (value) => value.startsWith('postgres://') || value.startsWith('postgresql://'),
    'DATABASE_URL must use postgres:// or postgresql:// scheme',
  );

const RedisUrlSchema = z
  .string()
  .trim()
  .min(1, 'REDIS_URL is required')
  .refine(
    (value) => value.startsWith('redis://') || value.startsWith('rediss://'),
    'REDIS_URL must use redis:// or rediss:// scheme',
  );

const BaseConfigSchema = z.object({
  NODE_ENV: NodeEnvSchema.default('development'),
  LOG_LEVEL: LogLevelSchema.default('info'),
  DATABASE_URL: PostgresUrlSchema,
  REDIS_URL: RedisUrlSchema,
});

const ApiConfigSchema = BaseConfigSchema.extend({
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  WEB_ORIGIN: z.string().url('WEB_ORIGIN must be a valid URL').default('http://localhost:5173'),
  SESSION_SECRET: z.string().optional(),
  ACCESS_TOKEN_SECRET: z.string().optional(),
}).superRefine((data, ctx) => {
  if (data.NODE_ENV === 'production') {
    if (!data.SESSION_SECRET || data.SESSION_SECRET.length < 32) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['SESSION_SECRET'],
        message: 'SESSION_SECRET must be at least 32 characters in production',
      });
    }
    if (!data.ACCESS_TOKEN_SECRET || data.ACCESS_TOKEN_SECRET.length < 32) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['ACCESS_TOKEN_SECRET'],
        message: 'ACCESS_TOKEN_SECRET must be at least 32 characters in production',
      });
    }
  }
});

const WorkerConfigSchema = BaseConfigSchema.extend({
  WORKER_HEALTH_PORT: z.coerce.number().int().min(1).max(65535).default(4001),
});

export type ApiConfig = z.infer<typeof ApiConfigSchema>;
export type WorkerConfig = z.infer<typeof WorkerConfigSchema>;

/**
 * Raised when startup environment configuration fails schema validation.
 * Never includes raw secret values in error messages.
 */
export class ConfigValidationError extends Error {
  public readonly invalidFields: string[];

  constructor(issues: z.ZodIssue[]) {
    const formatted = issues.map((issue) => {
      const field = issue.path.length > 0 ? issue.path.join('.') : 'env';
      return `${field}: ${issue.message}`;
    });
    super(`Invalid configuration:\n- ${formatted.join('\n- ')}`);
    this.name = 'ConfigValidationError';
    this.invalidFields = issues.map((issue) =>
      issue.path.length > 0 ? issue.path.join('.') : 'env',
    );
  }
}

/**
 * Parses and validates configuration for the API server process.
 */
export function parseApiConfig(env: Record<string, string | undefined> = process.env): ApiConfig {
  const result = ApiConfigSchema.safeParse(env);
  if (!result.success) {
    throw new ConfigValidationError(result.error.issues);
  }
  return result.data;
}

/**
 * Parses and validates configuration for the background worker process.
 */
export function parseWorkerConfig(
  env: Record<string, string | undefined> = process.env,
): WorkerConfig {
  const result = WorkerConfigSchema.safeParse(env);
  if (!result.success) {
    throw new ConfigValidationError(result.error.issues);
  }
  return result.data;
}
