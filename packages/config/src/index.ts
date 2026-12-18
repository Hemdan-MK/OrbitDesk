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
  ENCRYPTION_MASTER_KEY: z.string().optional(),
  OBJECT_STORAGE_ENDPOINT: z.string().optional(),
  OBJECT_STORAGE_BUCKET: z.string().default('orbitdesk-dev'),
  OBJECT_STORAGE_ACCESS_KEY: z.string().optional(),
  OBJECT_STORAGE_SECRET_KEY: z.string().optional(),
  MINIO_REGION: z.string().default('us-east-1'),
  JIRA_CLIENT_ID: z.string().optional(),
  JIRA_CLIENT_SECRET: z.string().optional(),
  JIRA_REDIRECT_URI: z.string().optional(),
  SLACK_CLIENT_ID: z.string().optional(),
  SLACK_CLIENT_SECRET: z.string().optional(),
  GOOGLE_DRIVE_CLIENT_ID: z.string().optional(),
  GOOGLE_DRIVE_CLIENT_SECRET: z.string().optional(),
  LLM_PROVIDER: z.string().default('local_deterministic'),
  LLM_API_KEY: z.string().optional(),
  GEMINI_API_KEY: z.string().optional(),
  LLM_MODEL: z.string().optional(),
  EMBEDDING_PROVIDER: z.string().optional(),
  EMBEDDING_MODEL: z.string().optional(),
  PAYMENT_PROVIDER: z.string().default('stripe_test'),
  PAYMENT_API_KEY: z.string().optional(),
  PAYMENT_WEBHOOK_SECRET: z.string().optional(),
  STRIPE_PUBLISHABLE_KEY: z.string().optional(),
  STRIPE_PRO_PRICE_ID: z.string().optional(),
  AUTO_SYNC_INTERVAL_MINUTES: z.coerce.number().int().min(0).max(1440).default(15),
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
    if (!data.ENCRYPTION_MASTER_KEY || data.ENCRYPTION_MASTER_KEY.length < 32) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['ENCRYPTION_MASTER_KEY'],
        message: 'ENCRYPTION_MASTER_KEY must be at least 32 characters in production',
      });
    }
  }
});

const WorkerConfigSchema = BaseConfigSchema.extend({
  WORKER_HEALTH_PORT: z.coerce.number().int().min(1).max(65535).default(4001),
  ENCRYPTION_MASTER_KEY: z.string().optional(),
  LLM_PROVIDER: z.string().default('local_deterministic'),
  LLM_API_KEY: z.string().optional(),
  GEMINI_API_KEY: z.string().optional(),
  LLM_MODEL: z.string().optional(),
  EMBEDDING_PROVIDER: z.string().optional(),
  EMBEDDING_MODEL: z.string().optional(),
  AUTO_SYNC_INTERVAL_MINUTES: z.coerce.number().int().min(0).max(1440).default(15),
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

const DEV_ONLY_FALLBACK_ENCRYPTION_KEY =
  'orbitdesk-dev-only-encryption-master-key-do-not-use-in-prod';

/**
 * Resolves the encryption master key, requiring explicit configuration in production.
 */
export function resolveEncryptionMasterKey(
  config: Pick<ApiConfig, 'NODE_ENV' | 'ENCRYPTION_MASTER_KEY'>,
): string {
  if (config.ENCRYPTION_MASTER_KEY && config.ENCRYPTION_MASTER_KEY.length >= 32) {
    return config.ENCRYPTION_MASTER_KEY;
  }
  if (config.NODE_ENV === 'production') {
    throw new Error('ENCRYPTION_MASTER_KEY must be configured with >= 32 characters in production');
  }
  return DEV_ONLY_FALLBACK_ENCRYPTION_KEY;
}
