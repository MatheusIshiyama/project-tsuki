import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import { StringDecoder } from 'node:string_decoder';

import type {
  QwenServiceAutostartDecision,
  QwenServiceAutostartInput,
  QwenServiceChild,
  QwenServiceCommand,
  QwenServiceSpawnOptions,
  QwenServiceSupervisorOptions,
} from '@/providers/text-to-speech/qwen/types';

// ? First start may sync the Python environment; model download
// ? happens later in configure, with its own timeout.
const DEFAULT_WAIT_TIMEOUT_MS = 120_000;
const DEFAULT_POLL_INTERVAL_MS = 500;

export function decideQwenServiceAutostart(input: QwenServiceAutostartInput): QwenServiceAutostartDecision {
  if (input.reachable) return 'already-running';

  if (!input.autostart) return 'disabled';

  return 'start';
}

// ? Owns the service only when the engine spawned it; an already
// ? running service is adopted and left alone. Failures mean text only.
export class QwenServiceSupervisor {
  private readonly options: QwenServiceSupervisorOptions;

  private readonly servicePath: string;

  private child: QwenServiceChild | null = null;

  constructor(options: QwenServiceSupervisorOptions) {
    this.options = options;
    this.servicePath = resolveQwenServicePath(options.servicePath, options.projectRoot);
  }

  async ensureRunning(): Promise<boolean> {
    let probe = await this.options.probe();

    // ? Parent already dead: that service exits within a second, so wait
    // ? for the port instead of adopting a corpse. Manual starts untouched.
    if (probe.reachable && probe.parentPid !== null && probe.parentPid !== this.ownPid() && !this.pidAlive(probe.parentPid)) {
      this.options.log('Previous voice service is shutting down with its bot. Waiting for the port to free.');

      probe = await this.waitForPortFree();
    }

    const reachable = probe.reachable;

    const decision = decideQwenServiceAutostart({ autostart: this.options.autostart, reachable });

    if (decision === 'already-running') {
      // ? Adoption is logged: a pre-watchdog orphan looks like a manual
      // ? start and shutdown leaves it running by design.
      this.options.log(
        probe.parentPid === null
          ? 'Voice service already running with no parent bot, adopting it. Shutdown will leave it running. If it is an old orphan, kill it once and restart the bot so the engine spawns its own.'
          : `Voice service already running under bot pid ${probe.parentPid}, adopting it. Shutdown will leave it running.`,
      );

      return true;
    }

    if (decision === 'disabled') {
      this.options.warn(
        'Qwen3-TTS service is not answering and QWEN_TTS_AUTOSTART=false, so she replies in text only. Start it with: cd services/qwen-tts-faster and uv run server.py.',
      );

      return false;
    }

    const existsFn = this.options.existsFn ?? existsSync;

    if (!existsFn(join(this.servicePath, 'server.py'))) {
      this.options.warn(
        `Qwen3-TTS service folder not found at ${this.servicePath}, so she replies in text only. Check QWEN_TTS_SERVICE_PATH.`,
      );

      return false;
    }

    const command = qwenServiceCommand(this.servicePath, existsFn);

    this.options.log(`Starting the Qwen3-TTS service with: ${command.command} ${command.args.join(' ')}`);

    let child: QwenServiceChild;

    try {
      child = (this.options.spawnFn ?? spawnQwenService)(this.servicePath);
    } catch (error) {
      this.options.warn(
        `Could not start the Qwen3-TTS service with ${command.command}, so she replies in text only. Cause: ${String(error)}`,
      );

      return false;
    }

    this.child = child;

    // ? Synchronous last resort: tsx watch can kill the bot before async
    // ? shutdown finishes. The pid watchdog covers even this hook missing.
    process.once('exit', () => this.stopSync());

    let exited = false;

    child.onExit((code) => {
      exited = true;

      if (this.child === child) this.child = null;

      this.options.warn(`Qwen3-TTS service exited with code ${code ?? 'unknown'}. Voice replies stay text until it is back.`);
    });

    child.onOutput((line) => {
      if (line.trim()) this.options.log(line.trim());
    });

    this.options.log(`Starting the Qwen3-TTS service (bot pid ${process.pid}, watcher pid ${process.ppid}).`);

    const ready = await this.waitForHealth(() => exited);

    if (!ready) {
      this.options.warn('Qwen3-TTS service did not answer health in time, so she replies in text only. Check the service log lines above.');

      await this.stop();

      return false;
    }

    return true;
  }

  // ? Stops only the child this supervisor spawned.
  async stop(): Promise<void> {
    const child = this.child;

    if (!child) return;

    this.child = null;

    await child.killTree();

    this.options.log('Voice service stopped with the bot.');
  }

  // ? Synchronous, for exit paths where awaiting means being killed first.
  stopSync(): void {
    const child = this.child;

    if (!child) return;

    this.child = null;

    child.killTreeSync();
  }

  private ownPid(): number {
    return this.options.ownPid ?? process.pid;
  }

  private pidAlive(pid: number): boolean {
    if (this.options.pidAliveFn) return this.options.pidAliveFn(pid);

    try {
      process.kill(pid, 0);

      return true;
    } catch {
      return false;
    }
  }

  private async waitForPortFree(): Promise<{ reachable: boolean; parentPid: number | null }> {
    const pollMs = this.options.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS;
    const deadline = Date.now() + 10_000;

    let probe = await this.options.probe();

    while (probe.reachable && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, pollMs));

      probe = await this.options.probe();
    }

    return probe;
  }

  private async waitForHealth(hasExited: () => boolean): Promise<boolean> {
    const timeoutMs = this.options.waitTimeoutMs ?? DEFAULT_WAIT_TIMEOUT_MS;
    const pollMs = this.options.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS;
    const deadline = Date.now() + timeoutMs;

    while (Date.now() < deadline) {
      if (hasExited()) return false;

      if ((await this.options.probe()).reachable) return true;

      await new Promise((resolve) => setTimeout(resolve, pollMs));
    }

    return (await this.options.probe()).reachable;
  }
}

// ? Force UTF-8: Windows Python otherwise uses the machine codepage.
export function qwenServiceEnv(
  env: NodeJS.ProcessEnv = process.env,
  servicePath?: string,
  platform: NodeJS.Platform = process.platform,
): NodeJS.ProcessEnv {
  // ? Present the venv context uv run would set, or helper binaries and
  // ? DLL lookup see the bot shell. Only once the venv exists.
  const venvPath = servicePath ? join(servicePath, '.venv') : null;
  const venvBin = venvPath ? join(venvPath, platform === 'win32' ? 'Scripts' : 'bin') : null;
  const venvReady = venvPath !== null && venvBin !== null && existsSync(venvBin);
  const pathDelimiter = platform === 'win32' ? ';' : ':';
  const venvEnv: NodeJS.ProcessEnv =
    venvReady && venvPath && venvBin
      ? { VIRTUAL_ENV: venvPath, PATH: env.PATH ? `${venvBin}${pathDelimiter}${env.PATH}` : venvBin }
      : {};

  // ? Watchdog pids: service exits if bot or its watcher (tsx watch)
  // ? dies, since Ctrl+C can orphan the bot with no handler running.
  return {
    ...env,
    PYTHONUTF8: '1',
    PYTHONIOENCODING: 'utf-8',

    // ? Python block-buffers prints to a pipe; unbuffered keeps logs live.
    PYTHONUNBUFFERED: '1',

    // ? Progress bars only churn the log pipe; stage prints carry signal.
    TQDM_DISABLE: '1',
    ...venvEnv,
    TSUKI_PARENT_PID: String(process.pid),
    TSUKI_WATCH_PID: String(process.ppid),
  };
}

// ? Direct venv Python avoids uv wrappers; uv run only for first sync.
// ? Spawn paths stay absolute: Windows resolves relative ones vs child cwd.
export function resolveQwenServicePath(servicePath: string, projectRoot: string = process.cwd()): string {
  if (isAbsolute(servicePath)) return servicePath;

  return resolve(projectRoot, servicePath);
}

export function qwenServiceCommand(
  servicePath: string,
  existsFn: (path: string) => boolean = existsSync,
  platform: NodeJS.Platform = process.platform,
): QwenServiceCommand {
  const venvPython =
    platform === 'win32' ? join(servicePath, '.venv', 'Scripts', 'python.exe') : join(servicePath, '.venv', 'bin', 'python');

  const serverPath = join(servicePath, 'server.py');

  if (existsFn(venvPython)) return { command: venvPython, args: [serverPath] };

  return { command: 'uv', args: ['run', serverPath] };
}

// ? StringDecoder holds split multi-byte chars; CR is a boundary too,
// ? or progress redraws grow one unbounded partial line.
export function createUtf8LineDecoder(onLine: (line: string) => void): (chunk: Buffer) => void {
  const decoder = new StringDecoder('utf8');

  let buffer = '';

  return (chunk: Buffer): void => {
    buffer += decoder.write(chunk);

    const lines = buffer.split(/\r\n|\r|\n/);

    buffer = lines.pop() ?? '';

    for (const line of lines) onLine(line);
  };
}

export function qwenServiceSpawnOptions(servicePath: string): QwenServiceSpawnOptions {
  return {
    cwd: servicePath,
    env: qwenServiceEnv(process.env, servicePath),

    // ? Stdin ignored, never a pipe: a held-open pipe wedged model loading.
    // ? Shutdown relies on tree kill plus the pid watchdog instead.
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  };
}

function spawnQwenService(servicePath: string): QwenServiceChild {
  const { command, args } = qwenServiceCommand(servicePath);
  const child = spawn(command, args, qwenServiceSpawnOptions(servicePath));

  const exitListeners: ((code: number | null) => void)[] = [];
  const outputListeners: ((line: string) => void)[] = [];

  let spawnError: Error | null = null;

  child.on('error', (error) => {
    spawnError = error;

    const hint = command === 'uv' ? ' Is uv installed and on PATH?' : ' Check that the path exists.';

    for (const listener of outputListeners) listener(`Failed to spawn the voice service with ${command}: ${error.message}.${hint}`);

    for (const listener of exitListeners) listener(null);
  });

  child.on('exit', (code) => {
    for (const listener of exitListeners) listener(code);
  });

  for (const stream of [child.stdout, child.stderr]) {
    const decode = createUtf8LineDecoder((line) => {
      for (const listener of outputListeners) listener(line);
    });

    stream?.on('data', decode);
  }

  return {
    pid: child.pid,

    onExit(listener: (code: number | null) => void): void {
      exitListeners.push(listener);

      if (spawnError) listener(null);
    },

    onOutput(listener: (line: string) => void): void {
      outputListeners.push(listener);
    },

    killTreeSync(): void {
      if (child.exitCode !== null || !child.pid) return;

      if (process.platform === 'win32') {
        spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true });

        return;
      }

      child.kill('SIGKILL');
    },

    async killTree(): Promise<void> {
      if (child.exitCode !== null || !child.pid) return;

      if (process.platform === 'win32') {
        // ? Kill the whole tree, or the Python server orphans.
        await new Promise<void>((resolve) => {
          const killer = spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true });

          killer.on('exit', () => resolve());
          killer.on('error', () => resolve());
        });

        return;
      }

      child.kill('SIGTERM');

      await new Promise<void>((resolve) => {
        const timer = setTimeout(() => {
          child.kill('SIGKILL');
          resolve();
        }, 5_000);

        child.once('exit', () => {
          clearTimeout(timer);
          resolve();
        });
      });
    },
  };
}
