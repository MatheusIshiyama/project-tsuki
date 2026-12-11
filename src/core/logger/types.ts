export type LogLevel = 'DEBUG' | 'INFO' | 'WARN' | 'ERROR' | 'SUCCESS';

export type Color = 'RESET' | 'DIM' | 'RED' | 'GREEN' | 'BLUE' | 'YELLOW';

export interface LogOptions {
  tag?: string;
  data?: unknown;
}

export interface LevelConfig {
  icon: string;
  color: string;
}

export type LogFunction = (message: string, options?: LogOptions) => void;

export interface Logger {
  debug: LogFunction;
  info: LogFunction;
  warn: LogFunction;
  error: LogFunction;
  success: LogFunction;
}

export type LoggerColors = Record<Color, string>;

export type LoggerLevelConfig = Record<LogLevel, LevelConfig>;

export type LogLevelWeight = Record<LogLevel, number>;
