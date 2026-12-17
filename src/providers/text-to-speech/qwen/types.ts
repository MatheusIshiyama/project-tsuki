export type QwenFetch = (url: string, init?: RequestInit) => Promise<Response>;

export interface QwenTTSOptions {
  // ? Base URL of the local Qwen3-TTS service, for example http://127.0.0.1:8765.
  baseUrl: string;
  timeoutMs?: number;

  // ? Injectable for tests.
  fetchFn?: QwenFetch;
}

export type QwenServiceAutostartDecision = 'start' | 'already-running' | 'disabled';

export interface QwenServiceAutostartInput {
  autostart: boolean;
  reachable: boolean;
}

// ? Minimal child process shape the supervisor needs, so tests can
// ? inject a fake without spawning anything real.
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

// ? Spawn shape for server.py. Stdin is ignored: a stdin pipe
// ? held open by the bot wedged the model load chain before
// ? weights loaded, so the child gets no stdin to block on.
// ? Bot death reaches the service through its pid watchdog
// ? instead, polling bot and watcher pids every half second.
export interface QwenServiceSpawnOptions {
  cwd: string;
  env: NodeJS.ProcessEnv;
  stdio: ['ignore', 'pipe', 'pipe'];
  windowsHide: boolean;
}

// ? What the health endpoint says about who owns the service. A
// ? parentPid means the engine spawned it and the service exits on
// ? its own when that parent dies; null means a manual start.
export interface QwenServiceProbeResult {
  reachable: boolean;
  parentPid: number | null;
}

export type QwenServiceProbe = () => Promise<QwenServiceProbeResult>;
export type QwenServiceLog = (message: string) => void;

export interface QwenServiceSupervisorOptions {
  // ? Folder holding server.py, relative to the project root or absolute.
  servicePath: string;

  // ? Project root a relative servicePath resolves against. The
  // ? entry point passes the folder holding package.json, derived
  // ? from its own module URL, so the bot cwd never matters.
  projectRoot?: string;
  autostart: boolean;
  probe: QwenServiceProbe;
  log: QwenServiceLog;
  warn: QwenServiceLog;

  // ? Injectable for tests.
  spawnFn?: QwenServiceSpawner;
  existsFn?: (path: string) => boolean;
  waitTimeoutMs?: number;
  pollIntervalMs?: number;
  ownPid?: number;
  pidAliveFn?: (pid: number) => boolean;
}
