export type QwenFetch = (url: string, init?: RequestInit) => Promise<Response>;

export interface QwenTTSOptions {
  baseUrl: string;
  timeoutMs?: number;

  fetchFn?: QwenFetch;
}

export type QwenServiceAutostartDecision = 'start' | 'already-running' | 'disabled';

export interface QwenServiceAutostartInput {
  autostart: boolean;
  reachable: boolean;
}

// ? Minimal child shape, so tests can inject a fake process.
export interface QwenServiceChild {
  pid?: number;
  onExit(listener: (code: number | null) => void): void;
  onOutput(listener: (line: string) => void): void;
  killTree(): Promise<void>;
  killTreeSync(): void;
}

export type QwenServiceSpawner = (servicePath: string) => QwenServiceChild;

export interface QwenServiceCommand {
  command: string;
  args: string[];
}

// ? Stdin is ignored: a pipe held open by the bot wedged model loading.
// ? Bot death reaches the service through its pid watchdog instead.
export interface QwenServiceSpawnOptions {
  cwd: string;
  env: NodeJS.ProcessEnv;
  stdio: ['ignore', 'pipe', 'pipe'];
  windowsHide: boolean;
}

// ? parentPid set means engine-spawned (exits with its parent);
// ? null means a manual start.
export interface QwenServiceProbeResult {
  reachable: boolean;
  parentPid: number | null;
}

export type QwenServiceProbe = () => Promise<QwenServiceProbeResult>;
export type QwenServiceLog = (message: string) => void;

export interface QwenServiceSupervisorOptions {
  servicePath: string;

  // ? Relative servicePath resolves against this, never the bot cwd.
  projectRoot?: string;
  autostart: boolean;
  probe: QwenServiceProbe;
  log: QwenServiceLog;
  warn: QwenServiceLog;

  spawnFn?: QwenServiceSpawner;
  existsFn?: (path: string) => boolean;
  waitTimeoutMs?: number;
  pollIntervalMs?: number;
  ownPid?: number;
  pidAliveFn?: (pid: number) => boolean;
}
