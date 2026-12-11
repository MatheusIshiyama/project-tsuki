/* eslint-disable no-console */
import { LOG_LEVEL_WEIGHT, LOGGER_COLORS, LOGGER_LEVEL_CONFIG } from '@/core/logger/config';

import type { LogFunction, Logger, LogLevel, LogOptions } from '@/core/logger/types';

function formatTimestamp(): string {
  return new Date().toLocaleTimeString('pt-BR', { hour12: false });
}

function resolveMinLevel(): LogLevel {
  const fromEnv = process.env.LOG_LEVEL?.toUpperCase();

  if (fromEnv && fromEnv in LOG_LEVEL_WEIGHT) return fromEnv as LogLevel;

  return 'DEBUG';
}

const minLevelWeight = LOG_LEVEL_WEIGHT[resolveMinLevel()];

let lastTag: string | undefined;

function log(level: LogLevel, message: string, options?: LogOptions): void {
  if (LOG_LEVEL_WEIGHT[level] < minLevelWeight) return;

  if (options?.tag && lastTag && options.tag !== lastTag) console.log();

  lastTag = options?.tag;

  const config = LOGGER_LEVEL_CONFIG[level];

  const time = `${LOGGER_COLORS.DIM}${formatTimestamp()}${LOGGER_COLORS.RESET}`;

  const tag = options?.tag ? `[${options.tag}] ` : '';

  const formatted = `${time} ${config.icon} ${tag}${config.color}${message}${LOGGER_COLORS.RESET}`;

  let logFormatted = console.log;

  if (level === 'ERROR') logFormatted = console.error;

  if (level === 'WARN') logFormatted = console.warn;

  logFormatted(formatted);

  if (options?.data !== undefined) console.log(options.data);
}

function createLevelLogger(level: LogLevel): LogFunction {
  return (message: string, options?: LogOptions): void => {
    log(level, message, options);
  };
}

export const logger: Logger = {
  debug: createLevelLogger('DEBUG'),
  info: createLevelLogger('INFO'),
  warn: createLevelLogger('WARN'),
  error: createLevelLogger('ERROR'),
  success: createLevelLogger('SUCCESS'),
};
