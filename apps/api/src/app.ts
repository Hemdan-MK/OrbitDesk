import cors from 'cors';
import express, { type Express, type Request, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import type { Queue } from 'bullmq';
import type { Pool } from 'pg';
import {
  DeterministicLocalLlmProvider,
  GeminiLlmProvider,
  OpenAICompatibleLlmProvider,
  type JiraTriageJobPayload,
  type LlmProvider,
} from '@orbitdesk/ai';
import type { ApiConfig } from '@orbitdesk/config';
import {
  buildErrorResponse,
  buildSuccessResponse,
  type DependencyStatus,
  type HealthResponse,
  type ReadinessResponse,
} from '@orbitdesk/contracts';
import {
  resolveEmbeddingProvider,
  type EmbeddingProvider,
  type ObjectStorageClient,
} from '@orbitdesk/integrations';
import type { AppLogger } from '@orbitdesk/observability';
import { createErrorHandler, notFoundHandler } from './middleware/error-handler.js';
import { createRequestContextMiddleware } from './middleware/request-context.js';
import { createAuditRouter } from './routes/audit.routes.js';
import { createAuthRouter } from './routes/auth.routes.js';
import { createBillingRouter } from './routes/billing.routes.js';
import { createConversationsRouter } from './routes/conversations.routes.js';
import { createGraphqlRouter } from './routes/graphql.routes.js';
import { createIntegrationsRouter } from './routes/integrations.routes.js';
import { createMetricsRouter } from './routes/metrics.routes.js';
import { createOrganizationsRouter } from './routes/organizations.routes.js';
import { createReportsRouter } from './routes/reports.routes.js';
import { createToolExecutionsRouter } from './routes/tool-executions.routes.js';
import { createWorkflowsRouter } from './routes/workflows.routes.js';
import { buildOrgToolRegistry } from './services/tool-execution.service.js';

export type ReadinessChecks = Record<string, () => Promise<DependencyStatus>>;

export interface CreateAppOptions {
  config: Pick<ApiConfig, 'NODE_ENV' | 'WEB_ORIGIN'> & Partial<ApiConfig>;
  logger: AppLogger;
  readinessChecks: ReadinessChecks;
  pool?: Pool;
  workflowQueue?: Pick<Queue<JiraTriageJobPayload>, 'add'>;
  objectStorage?: ObjectStorageClient;
  encryptionMasterKey?: string;
  paymentWebhookSecret?: string;
  embeddingProvider?: EmbeddingProvider;
  llmProvider?: LlmProvider;
  allowPrivateIntegrationUrlsForTest?: boolean;
  version?: string;
}

const DEFAULT_DEV_MASTER_KEY = 'orbitdesk-dev-only-encryption-master-key-do-not-use-in-prod';
const DEFAULT_DEV_WEBHOOK_SECRET = 'whsec_orbitdesk_local_dev_only';

function resolveLlmProvider(config: CreateAppOptions['config']): LlmProvider {
  const target = config.LLM_PROVIDER?.trim().toLowerCase();
  const geminiKey = config.GEMINI_API_KEY || config.LLM_API_KEY;
  if (target === 'gemini' && geminiKey) {
    return new GeminiLlmProvider({
      apiKey: geminiKey,
      model: config.LLM_MODEL,
    });
  }
  if (target === 'openai' && config.LLM_API_KEY) {
    return new OpenAICompatibleLlmProvider({
      apiKey: config.LLM_API_KEY,
      model: config.LLM_MODEL,
    });
  }
  return new DeterministicLocalLlmProvider();
}

/**
 * Creates the Express application with security headers, CORS, request context, and domain routers.
 */
export function createApp(options: CreateAppOptions): Express {
  const app = express();
  const version = options.version ?? '0.1.0';
  const service = 'orbitdesk-api';
  const isProd = options.config.NODE_ENV === 'production';
  const encryptionMasterKey =
    options.encryptionMasterKey ?? options.config.ENCRYPTION_MASTER_KEY ?? DEFAULT_DEV_MASTER_KEY;
  const paymentWebhookSecret =
    options.paymentWebhookSecret ??
    options.config.PAYMENT_WEBHOOK_SECRET ??
    DEFAULT_DEV_WEBHOOK_SECRET;
  const embeddingProvider = options.embeddingProvider ?? resolveEmbeddingProvider(options.config);
  const llmProvider = options.llmProvider ?? resolveLlmProvider(options.config);

  app.disable('x-powered-by');
  if (isProd) {
    app.set('trust proxy', 1);
  }
  const allowedOrigin = options.config.WEB_ORIGIN.replace(/\/+$/, '');
  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    }),
  );
  app.use(
    cors({
      origin: allowedOrigin,
      credentials: true,
    }),
  );
  app.use(
    express.json({
      limit: '1mb',
      verify: (req, _res, buf) => {
        (req as Request & { rawBody?: Buffer }).rawBody = buf;
      },
    }),
  );
  app.use(createRequestContextMiddleware(options.logger));

  const apiLimiter = rateLimit({
    windowMs: 60_000,
    limit: options.config.NODE_ENV === 'test' ? 1000 : 120,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler: (req, res) => {
      res
        .status(429)
        .json(
          buildErrorResponse(
            'RATE_LIMITED',
            'Too many requests, please try again later',
            req.requestId ?? 'unknown',
          ),
        );
    },
  });

  const handleHealth = (req: Request, res: Response): void => {
    const payload: HealthResponse = {
      status: 'ok',
      service,
      version,
      uptimeSeconds: Number(process.uptime().toFixed(2)),
    };
    res.status(200).json(buildSuccessResponse(payload, req.requestId));
  };

  const handleReady = async (req: Request, res: Response): Promise<void> => {
    const entries = await Promise.all(
      Object.entries(options.readinessChecks).map(async ([name, check]) => {
        try {
          return [name, await check()] as const;
        } catch {
          return [
            name,
            {
              status: 'error',
              latencyMs: 0,
              message: `${name} readiness probe failed`,
            } satisfies DependencyStatus,
          ] as const;
        }
      }),
    );

    const dependencies = Object.fromEntries(entries);
    const allHealthy = Object.values(dependencies).every((dep) => dep.status === 'ok');

    const payload: ReadinessResponse = {
      status: allHealthy ? 'ready' : 'not_ready',
      service,
      dependencies,
    };

    if (allHealthy) {
      res.status(200).json(buildSuccessResponse(payload, req.requestId));
      return;
    }

    res
      .status(503)
      .json(
        buildErrorResponse(
          'SERVICE_UNAVAILABLE',
          'One or more service dependencies are not ready',
          req.requestId,
          payload,
        ),
      );
  };

  app.get('/health', handleHealth);
  app.get('/livez', handleHealth);
  app.get('/ready', handleReady);

  const v1Router = express.Router();
  v1Router.use(apiLimiter);
  v1Router.get('/health', handleHealth);
  v1Router.get('/status', handleHealth);
  v1Router.get('/ready', handleReady);

  if (options.pool) {
    const toolRegistry = buildOrgToolRegistry(options.pool, {
      encryptionMasterKey,
      embeddingProvider,
      allowPrivateForTest: options.allowPrivateIntegrationUrlsForTest,
    });

    v1Router.use(createAuthRouter(options.pool, isProd));
    v1Router.use(createOrganizationsRouter(options.pool));
    v1Router.use(createAuditRouter(options.pool));
    v1Router.use(
      createIntegrationsRouter({
        pool: options.pool,
        encryptionMasterKey,
        embeddingProvider,
        objectStorage: options.objectStorage,
        jiraOAuthClientId: options.config.JIRA_CLIENT_ID,
        jiraOAuthClientSecret: options.config.JIRA_CLIENT_SECRET,
        jiraOAuthRedirectUri: options.config.JIRA_REDIRECT_URI,
        allowPrivateForTest: options.allowPrivateIntegrationUrlsForTest,
        autoSyncIntervalMinutes: options.config.AUTO_SYNC_INTERVAL_MINUTES,
      }),
    );
    v1Router.use(
      createConversationsRouter({
        pool: options.pool,
        llmProvider,
        embeddingProvider,
      }),
    );
    v1Router.use(
      createToolExecutionsRouter({
        pool: options.pool,
        registry: toolRegistry,
      }),
    );
    v1Router.use(
      createWorkflowsRouter({
        pool: options.pool,
        logger: options.logger,
        encryptionMasterKey,
        embeddingProvider,
        llmProvider,
        workflowQueue: options.workflowQueue,
        allowPrivateForTest: options.allowPrivateIntegrationUrlsForTest,
      }),
    );
    v1Router.use(
      createBillingRouter({
        pool: options.pool,
        webhookSecret: paymentWebhookSecret,
        paymentProvider: options.config.PAYMENT_PROVIDER,
        nodeEnv: options.config.NODE_ENV,
        paymentApiKey: options.config.PAYMENT_API_KEY,
        stripePublishableKey: options.config.STRIPE_PUBLISHABLE_KEY,
        stripeProPriceId: options.config.STRIPE_PRO_PRICE_ID,
        webOrigin: options.config.WEB_ORIGIN,
      }),
    );
    v1Router.use(createReportsRouter({ pool: options.pool }));
    v1Router.use(createGraphqlRouter({ pool: options.pool }));
    v1Router.use(
      createMetricsRouter(options.pool, {
        aiProvider: llmProvider.name,
        embeddingProvider: embeddingProvider.name,
      }),
    );
  }

  app.use('/api/v1', v1Router);

  app.use(notFoundHandler);
  app.use(createErrorHandler(options.logger));

  return app;
}
