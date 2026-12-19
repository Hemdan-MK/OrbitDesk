import { Redis } from 'ioredis';
import type { DependencyStatus } from '@orbitdesk/contracts';

export interface RedisPingable {
  ping: () => Promise<string>;
}

/**
 * Creates a Redis client suitable for health probes without aggressive retry blocking.
 */
export function createRedisClient(redisUrl: string): Redis {
  return new Redis(redisUrl, {
    lazyConnect: true,
    maxRetriesPerRequest: 1,
    enableReadyCheck: false,
    connectTimeout: 5000,
    ...(redisUrl.startsWith('rediss://') ? { tls: {} } : {}),
    retryStrategy: () => null,
  });
}

/**
 * Executes a bounded PING probe against Redis without exposing credentials or hostnames.
 */
export async function checkRedisHealth(
  redis: RedisPingable & { status?: string; connect?: () => Promise<void> },
  timeoutMs = 2000,
): Promise<DependencyStatus> {
  const startedAt = Date.now();
  let timer: ReturnType<typeof setTimeout> | undefined;

  try {
    await Promise.race([
      (async () => {
        if (redis.connect && redis.status === 'wait') {
          await redis.connect();
        }
        const reply = await redis.ping();
        if (reply !== 'PONG') {
          throw new Error('Unexpected Redis ping reply');
        }
      })(),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          reject(new Error('Redis health probe timed out'));
        }, timeoutMs);
      }),
    ]);

    return {
      status: 'ok',
      latencyMs: Math.max(0, Date.now() - startedAt),
    };
  } catch (error) {
    const isTimeout = error instanceof Error && error.message.includes('timed out');
    return {
      status: 'error',
      latencyMs: Math.max(0, Date.now() - startedAt),
      message: isTimeout ? 'Redis health check timed out' : 'Redis connection unavailable',
    };
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}
