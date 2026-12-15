import type { LogLevelWeight, LoggerColors, LoggerLevelConfig } from '@/core/logger/types';

export const LOGGER_COLORS: LoggerColors = {
  RESET: '\x1b[0m',
  DIM: '\x1b[2m',
  RED: '\x1b[31m',
  GREEN: '\x1b[32m',
  BLUE: '\x1b[38;2;65;105;225m',
  YELLOW: '\x1b[33m',
};

export const LOGGER_LEVEL_CONFIG: LoggerLevelConfig = {
  DEBUG: { icon: '🔍', color: LOGGER_COLORS.DIM },
  INFO: { icon: 'ℹ️', color: LOGGER_COLORS.BLUE },
  WARN: { icon: '⚠️', color: LOGGER_COLORS.YELLOW },
  ERROR: { icon: '❌', color: LOGGER_COLORS.RED },
  SUCCESS: { icon: '✅', color: LOGGER_COLORS.GREEN },
};

export const LOG_LEVEL_WEIGHT: LogLevelWeight = {
  DEBUG: 10,
  INFO: 20,
  SUCCESS: 20,
  WARN: 30,
  ERROR: 40,
};
