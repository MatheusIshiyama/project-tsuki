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

// ? First start may sync the Python environment, so waiting for the
// ? health endpoint gets two minutes before giving up. Model weights
// ? download later, inside configure, with its own long timeout.
const DEFAULT_WAIT_TIMEOUT_MS = 120_000;
const DEFAULT_POLL_INTERVAL_MS = 500;

export function decideQwenServiceAutostart(input: QwenServiceAutostartInput): QwenServiceAutostartDecision {
  if (input.reachable) return 'already-running';

  if (!input.autostart) return 'disabled';

  return 'start';
}

// ? Owns the local Qwen3-TTS service process when the engine starts
// ? it. One command runs bot and voice together: if the service
// ? already answers health, nothing spawns and shutdown leaves it
// ? alone. If it does not answer and autostart is on, the engine
// ? spawns server.py in the service folder, waits for health, and
// ? stops only that child on shutdown. Any failure here means
// ? text only replies, never a crash.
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

    // ? A service whose engine parent already died is on its way
    // ? out: its watchdog exits it within a second. Adopting it
    // ? here would leave the new bot talking to a corpse, so wait
    // ? for the port to free and then spawn a fresh one. A manual
    // ? service has no parent and is never touched.
    if (probe.reachable && probe.parentPid !== null && probe.parentPid !== this.ownPid() && !this.pidAlive(probe.parentPid)) {
      this.options.log('Previous voice service is shutting down with its bot. Waiting for the port to free.');

      probe = await this.waitForPortFree();
    }

    const reachable = probe.reachable;

    const decision = decideQwenServiceAutostart({ autostart: this.options.autostart, reachable });

    if (decision === 'already-running') {
      // ? Adoption must never be silent: an orphan from before the
      // ? watchdog existed looks exactly like a manual start, no
      // ? parent, and shutdown leaves it alone by design. Say so,
      // ? so a leftover service is not mistaken for a failed stop.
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

    // ? Last resort, synchronous: tsx watch kills the bot process
    // ? on Ctrl+C and on file-change restarts before any async
    // ? shutdown can finish, so the exit hook kills the tree with
    // ? spawnSync. The service also watches this pid itself and
    // ? exits alone if even this hook never runs.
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

  // ? Stops only the child this supervisor spawned. A service that
  // ? was already running before the bot is never touched.
  async stop(): Promise<void> {
    const child = this.child;

    if (!child) return;

    this.child = null;

    await child.killTree();

    this.options.log('Voice service stopped with the bot.');
  }

  // ? Synchronous stop for signal and exit paths, where awaiting
  // ? anything means the watcher kills us first.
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

// ? Python on Windows otherwise writes in the machine codepage, so
// ? accented log lines arrived broken. Force UTF-8 at the source,
// ? whatever the console codepage says.
export function qwenServiceEnv(env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  // ? TSUKI_PARENT_PID arms the service watchdog: if this bot dies
  // ? without running any shutdown, the service sees the parent
  // ? gone and exits instead of orphaning on the port.
  // ? TSUKI_WATCH_PID is the process that spawned the bot, tsx
  // ? watch under pnpm dev. Ctrl+C in cmd can end the batch job
  // ? and the watcher while the bot itself survives orphaned, no
  // ? SIGINT handler running and the death pipe still open, so
  // ? the service also exits when the watcher is gone. In
  // ? production the parent is the shell or supervisor, and its
  // ? death means the bot should not keep the voice either.
  return {
    ...env,
    PYTHONUTF8: '1',
    PYTHONIOENCODING: 'utf-8',
    TSUKI_PARENT_PID: String(process.pid),
    TSUKI_WATCH_PID: String(process.ppid),
  };
}

// ? Spawn the venv Python directly when it exists. uv run puts
// ? two wrappers between the bot and the server on Windows, uv
// ? itself and the venv launcher, and every wrapper is another
// ? process that can inherit the death pipe write end and keep
// ? EOF from ever arriving, besides ignoring Ctrl+C by design.
// ? uv still owns installation: the first start, with no venv
// ? yet, goes through uv run so it syncs the environment, and
// ? every start after that is direct.
// ? QWEN_TTS_SERVICE_PATH is relative to the project root, the
// ? folder holding package.json, never to whatever directory the
// ? bot happened to start from. A relative spawn command is
// ? resolved by Windows against the child cwd, which doubled the
// ? service folder and failed with ENOENT, so every path handed
// ? to spawn is absolute from here on.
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

// ? Decodes a byte stream as UTF-8 lines. StringDecoder holds a
// ? multi-byte character split across chunks instead of mangling it
// ? into replacement characters.
export function createUtf8LineDecoder(onLine: (line: string) => void): (chunk: Buffer) => void {
  const decoder = new StringDecoder('utf8');

  let buffer = '';

  return (chunk: Buffer): void => {
    buffer += decoder.write(chunk);

    const lines = buffer.split(/\r?\n/);

    buffer = lines.pop() ?? '';

    for (const line of lines) onLine(line);
  };
}

export function qwenServiceSpawnOptions(servicePath: string): QwenServiceSpawnOptions {
  return {
    cwd: servicePath,
    env: qwenServiceEnv(),

    // ? Stdin is a death pipe, not input: the bot holds the write
    // ? end open and never writes. Ctrl+C under tsx watch can kill
    // ? the bot with TerminateProcess, so no signal handler and no
    // ? exit hook runs, and the parent pid can stay openable while
    // ? the watcher holds its handle. The pipe has no such hole:
    // ? bot death closes it, the service reads EOF and exits.
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
  };
}

// ? Both the venv Python and uv are real executables on Windows
// ? and Linux, so no shell is needed. Output is piped line by
// ? line into the bot log with the qwen-tts tag instead of
// ? writing straight to the terminal.
function spawnQwenService(servicePath: string): QwenServiceChild {
  const { command, args } = qwenServiceCommand(servicePath);
  const child = spawn(command, args, qwenServiceSpawnOptions(servicePath));

  // ? Never write, never end: closing this pipe is the signal. An
  // ? error here only means the child already went away.
  child.stdin?.on('error', () => {});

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
        // ? Killing the wrapper alone would orphan the Python
        // ? server, so the whole tree goes down together.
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
