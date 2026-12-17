import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { runWithRequestContext, type AppLogger } from '@orbitdesk/observability';

const CORRELATION_ID_PATTERN = /^[a-zA-Z0-9_-]{8,64}$/;

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      requestId: string;
      traceId: string;
    }
  }
}

function resolveCorrelationId(headerValue: string | string[] | undefined): string {
  const candidate = Array.isArray(headerValue) ? headerValue[0] : headerValue;
  if (candidate && CORRELATION_ID_PATTERN.test(candidate)) {
    return candidate;
  }
  return randomUUID();
}

/**
 * Assigns validated request/trace IDs, propagates AsyncLocalStorage context, and logs completion.
 */
export function createRequestContextMiddleware(logger: AppLogger) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const requestId = resolveCorrelationId(req.headers['x-request-id']);
    const traceId = resolveCorrelationId(req.headers['x-trace-id']);
    const startedAt = Date.now();

    req.requestId = requestId;
    req.traceId = traceId;
    res.setHeader('x-request-id', requestId);
    res.setHeader('x-trace-id', traceId);

    runWithRequestContext({ requestId, traceId }, () => {
      res.on('finish', () => {
        logger.info(
          {
            method: req.method,
            path: req.originalUrl,
            statusCode: res.statusCode,
            durationMs: Math.max(0, Date.now() - startedAt),
          },
          'HTTP request completed',
        );
      });
      next();
    });
  };
}
