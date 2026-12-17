import { describe, expect, it } from 'vitest';
import { ConfigValidationError, parseApiConfig, parseWorkerConfig } from './index.js';

describe('@orbitdesk/config', () => {
  const validBaseEnv = {
    NODE_ENV: 'development',
    DATABASE_URL: 'postgresql://orbitdesk:dev@localhost:5432/orbitdesk',
    REDIS_URL: 'redis://localhost:6379',
  };

  it('parses valid development API config with defaults', () => {
    const config = parseApiConfig(validBaseEnv);
    expect(config.NODE_ENV).toBe('development');
    expect(config.PORT).toBe(4000);
    expect(config.WEB_ORIGIN).toBe('http://localhost:5173');
    expect(config.LOG_LEVEL).toBe('info');
  });

  it('parses valid worker config', () => {
    const config = parseWorkerConfig({
      ...validBaseEnv,
      WORKER_HEALTH_PORT: '4010',
      LOG_LEVEL: 'debug',
    });
    expect(config.WORKER_HEALTH_PORT).toBe(4010);
    expect(config.LOG_LEVEL).toBe('debug');
  });

  it('requires strong secrets in production', () => {
    expect(() =>
      parseApiConfig({
        ...validBaseEnv,
        NODE_ENV: 'production',
        SESSION_SECRET: 'short',
        ACCESS_TOKEN_SECRET: 'too-short',
      }),
    ).toThrowError(ConfigValidationError);

    const prodConfig = parseApiConfig({
      ...validBaseEnv,
      NODE_ENV: 'production',
      SESSION_SECRET: 'a'.repeat(32),
      ACCESS_TOKEN_SECRET: 'b'.repeat(32),
    });
    expect(prodConfig.NODE_ENV).toBe('production');
  });

  it('never leaks raw env values in ConfigValidationError messages', () => {
    const secretLikeValue = 'super-sensitive-secret-value-12345';
    let caught: unknown;
    try {
      parseApiConfig({
        NODE_ENV: 'production',
        DATABASE_URL: 'http://invalid-scheme-with-secret-token',
        REDIS_URL: 'redis://localhost:6379',
        SESSION_SECRET: secretLikeValue.slice(0, 10),
        ACCESS_TOKEN_SECRET: secretLikeValue.slice(0, 10),
      });
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(ConfigValidationError);
    const err = caught as ConfigValidationError;
    expect(err.message).not.toContain(secretLikeValue.slice(0, 10));
    expect(err.message).not.toContain('http://invalid-scheme');
    expect(err.invalidFields).toContain('DATABASE_URL');
    expect(err.invalidFields).toContain('SESSION_SECRET');
  });
});
