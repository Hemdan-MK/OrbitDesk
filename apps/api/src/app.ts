import cors from 'cors';
import express, { type Express, type Request, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import type { ApiConfig } from '@orbitdesk/config';
import {
  buildErrorResponse,
  buildSuccessResponse,
  type DependencyStatus,
  type HealthResponse,
  type ReadinessResponse,
} from '@orbitdesk/contracts';
import type { AppLogger } from '@orbitdesk/observability';
import { createErrorHandler, notFoundHandler } from './middleware/error-handler.js';
import { createRequestContextMiddleware } from './middleware/request-context.js';

export type ReadinessChecks = Record<string, () => Promise<DependencyStatus>>;

export interface CreateAppOptions {
  config: Pick<ApiConfig, 'NODE_ENV' | 'WEB_ORIGIN'>;
  logger: AppLogger;
  readinessChecks: ReadinessChecks;
  version?: string;
}

/**
 * Creates the Express application with security headers, CORS, request context, and health probes.
 */
export function createApp(options: CreateAppOptions): Express {
  const app = express();
  const version = options.version ?? '0.1.0';
  const service = 'orbitdesk-api';

  app.disable('x-powered-by');
  app.use(helmet());
  app.use(
    cors({
      origin: options.config.WEB_ORIGIN,
      credentials: true,
    }),
  );
  app.use(express.json({ limit: '1mb' }));
  app.use(createRequestContextMiddleware(options.logger));

  const apiLimiter = rateLimit({
    windowMs: 60_000,
    limit: 120,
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
  app.get('/ready', handleReady);

  const v1Router = express.Router();
  v1Router.use(apiLimiter);
  v1Router.get('/health', handleHealth);
  v1Router.get('/ready', handleReady);

  app.use('/api/v1', v1Router);

  app.use(notFoundHandler);
  app.use(createErrorHandler(options.logger));

  return app;
}
