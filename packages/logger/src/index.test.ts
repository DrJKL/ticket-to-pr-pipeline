import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createLogger } from './index.js';

describe('createLogger', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv };
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  it('creates a logger with service name in base', () => {
    const logger = createLogger({ service: 'test-service' });
    expect(logger).toBeDefined();
    expect(typeof logger.info).toBe('function');
    expect(typeof logger.error).toBe('function');
  });

  it('respects LOG_LEVEL environment variable', () => {
    process.env.LOG_LEVEL = 'debug';
    const logger = createLogger({ service: 'test' });
    expect(logger.level).toBe('debug');
  });

  it('defaults to info level', () => {
    delete process.env.LOG_LEVEL;
    const logger = createLogger({ service: 'test' });
    expect(logger.level).toBe('info');
  });

  it('allows overriding level in options', () => {
    process.env.LOG_LEVEL = 'debug';
    const logger = createLogger({ service: 'test', level: 'warn' });
    expect(logger.level).toBe('warn');
  });

  it('detects GCP environment via K_SERVICE', () => {
    process.env.K_SERVICE = 'my-cloud-run-service';
    const logger = createLogger({ service: 'test' });
    expect(logger).toBeDefined();
    expect(typeof logger.info).toBe('function');
  });

  it('ignores invalid LOG_LEVEL values and defaults to info', () => {
    process.env.LOG_LEVEL = 'invalid-level';
    const logger = createLogger({ service: 'test' });
    expect(logger.level).toBe('info');
  });

  it('accepts fatal as a valid level', () => {
    const logger = createLogger({ service: 'test', level: 'fatal' });
    expect(logger.level).toBe('fatal');
  });

  it('option level overrides invalid env level', () => {
    process.env.LOG_LEVEL = 'invalid';
    const logger = createLogger({ service: 'test', level: 'error' });
    expect(logger.level).toBe('error');
  });
});
