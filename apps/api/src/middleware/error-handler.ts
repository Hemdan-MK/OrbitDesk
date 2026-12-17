import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import { buildErrorResponse } from '@orbitdesk/contracts';
import type { AppLogger } from '@orbitdesk/observability';
import { AppError } from '../errors.js';

/**
 * Handles unmatched routes with a consistent 404 envelope.
 */
export function notFoundHandler(req: Request, res: Response): void {
  const requestId = req.requestId ?? 'unknown';
  res.status(404).json(buildErrorResponse('NOT_FOUND', 'Route not found', requestId));
}

/**
 * Centralized error handler that logs internal details and returns sanitized error responses.
 */
export function createErrorHandler(logger: AppLogger) {
  return (error: unknown, req: Request, res: Response, _next: NextFunction): void => {
    const requestId = req.requestId ?? 'unknown';

    if (error instanceof ZodError) {
      res.status(400).json(
        buildErrorResponse('VALIDATION_ERROR', 'Request validation failed', requestId, {
          issues: error.issues.map((issue) => ({
            path: issue.path.join('.'),
            message: issue.message,
          })),
        }),
      );
      return;
    }

    if (error instanceof AppError) {
      res
        .status(error.statusCode)
        .json(buildErrorResponse(error.code, error.message, requestId, error.details));
      return;
    }

    logger.error(
      {
        err: error instanceof Error ? { name: error.name, message: error.message } : { error },
        method: req.method,
        path: req.originalUrl,
      },
      'Unhandled API error',
    );

    res
      .status(500)
      .json(buildErrorResponse('INTERNAL_ERROR', 'An unexpected error occurred', requestId));
  };
}
