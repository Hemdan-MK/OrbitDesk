import pino, { type DestinationStream, type Logger } from 'pino';
import { getRequestContext } from './context.js';

export interface CreateLoggerOptions {
  service: string;
  level?: string;
  destination?: DestinationStream;
}

export type AppLogger = Logger;

const REDACTED_PATHS = [
  'password',
  'passwordHash',
  'secret',
  'token',
  'accessToken',
  'refreshToken',
  'apiKey',
  'authorization',
  'cookie',
  '*.password',
  '*.passwordHash',
  '*.secret',
  '*.token',
  '*.accessToken',
  '*.refreshToken',
  '*.apiKey',
  '*.authorization',
  '*.cookie',
  'req.headers.authorization',
  'req.headers.cookie',
  'headers.authorization',
  'headers.cookie',
];

/**
 * Creates a structured JSON logger with automatic request/trace correlation and secret redaction.
 */
export function createLogger(options: CreateLoggerOptions): AppLogger {
  const pinoOptions = {
    level: options.level ?? 'info',
    base: { service: options.service },
    timestamp: pino.stdTimeFunctions.isoTime,
    redact: {
      paths: REDACTED_PATHS,
      censor: '[REDACTED]',
    },
    mixin() {
      const ctx = getRequestContext();
      if (!ctx) {
        return {};
      }
      return {
        requestId: ctx.requestId,
        traceId: ctx.traceId,
        ...(ctx.organizationId !== undefined ? { organizationId: ctx.organizationId } : {}),
        ...(ctx.actorUserId !== undefined ? { actorUserId: ctx.actorUserId } : {}),
      };
    },
  };

  return options.destination ? pino(pinoOptions, options.destination) : pino(pinoOptions);
}
