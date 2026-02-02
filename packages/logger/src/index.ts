import pino, { type Logger, type LoggerOptions } from 'pino';

const isGCP = !!process.env.K_SERVICE; // Cloud Run sets this

const gcpLevelMap: Record<string, string> = {
  trace: 'DEBUG',
  debug: 'DEBUG',
  info: 'INFO',
  warn: 'WARNING',
  error: 'ERROR',
  fatal: 'CRITICAL',
};

const gcpFormatters: LoggerOptions['formatters'] = {
  level(label) {
    return { severity: gcpLevelMap[label] || 'DEFAULT' };
  },
  log(object) {
    const { err, error, ...rest } = object as Record<string, unknown>;
    const result: Record<string, unknown> = { ...rest };

    // GCP expects error stack in specific format
    const e = err || error;
    if (e && typeof e === 'object' && 'stack' in e) {
      result['stack_trace'] = (e as Error).stack;
      result['error'] = { message: (e as Error).message, name: (e as Error).name };
    }

    return result;
  },
};

const validLevels = ['trace', 'debug', 'info', 'warn', 'error', 'fatal'] as const;
type LogLevel = (typeof validLevels)[number];

export interface CreateLoggerOptions {
  service: string;
  level?: LogLevel;
}

function isValidLevel(level: string): level is LogLevel {
  return validLevels.includes(level as LogLevel);
}

export function createLogger(options: CreateLoggerOptions): Logger {
  const envLevel = process.env.LOG_LEVEL;
  const level = options.level ?? (envLevel && isValidLevel(envLevel) ? envLevel : 'info');
  const { service } = options;

  const baseConfig: LoggerOptions = {
    level,
    base: {
      service,
      version: process.env.K_REVISION || 'local',
    },
  };

  if (isGCP) {
    return pino({
      ...baseConfig,
      formatters: gcpFormatters,
      messageKey: 'message',
      timestamp: () => `,"timestamp":"${new Date().toISOString()}"`,
    });
  }

  // Local dev: pretty print
  return pino({
    ...baseConfig,
    transport: {
      target: 'pino/file',
      options: { destination: 1 }, // stdout
    },
  });
}

export type { Logger };
