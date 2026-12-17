import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  createUtf8LineDecoder,
  decideQwenServiceAutostart,
  qwenServiceCommand,
  qwenServiceEnv,
  qwenServiceSpawnOptions,
  QwenServiceSupervisor,
  resolveQwenServicePath,
} from '@/providers/text-to-speech/qwen/service';

import type { QwenServiceChild } from '@/providers/text-to-speech/qwen/types';

function fakeChild(): QwenServiceChild & { killed: boolean } {
  const child = {
    pid: 1234,
    killed: false,

    onExit(): void {},

    onOutput(): void {},

    async killTree(): Promise<void> {
      child.killed = true;
    },

    killTreeSync(): void {
      child.killed = true;
    },
  };

  return child;
}

describe('decideQwenServiceAutostart', () => {
  it('never spawns when the service already answers', () => {
    expect(decideQwenServiceAutostart({ autostart: true, reachable: true })).toBe('already-running');
    expect(decideQwenServiceAutostart({ autostart: false, reachable: true })).toBe('already-running');
  });

  it('starts only when down and autostart is on', () => {
    expect(decideQwenServiceAutostart({ autostart: true, reachable: false })).toBe('start');
    expect(decideQwenServiceAutostart({ autostart: false, reachable: false })).toBe('disabled');
  });
});

describe('QwenServiceSupervisor', () => {
  it('spawns once when down, waits for health, and stops only its own child', async () => {
    const child = fakeChild();
    let probes = 0;
    let spawns = 0;

    const supervisor = new QwenServiceSupervisor({
      servicePath: 'services/qwen-tts-faster',
      autostart: true,
      probe: async (): Promise<{ reachable: boolean; parentPid: number | null }> => {
        probes += 1;

        return { reachable: probes > 1, parentPid: null };
      },
      log: (): void => {},
      warn: (): void => {},
      spawnFn: (): QwenServiceChild => {
        spawns += 1;

        return child;
      },
      existsFn: (): boolean => true,
      pollIntervalMs: 1,
    });

    await expect(supervisor.ensureRunning()).resolves.toBe(true);
    expect(spawns).toBe(1);

    await supervisor.stop();
    expect(child.killed).toBe(true);
  });

  it('does not spawn or kill a service that was already running', async () => {
    let spawns = 0;

    const supervisor = new QwenServiceSupervisor({
      servicePath: 'services/qwen-tts-faster',
      autostart: true,
      probe: async (): Promise<{ reachable: boolean; parentPid: number | null }> => ({ reachable: true, parentPid: null }),
      log: (): void => {},
      warn: (): void => {},
      spawnFn: (): QwenServiceChild => {
        spawns += 1;

        return fakeChild();
      },
      existsFn: (): boolean => true,
    });

    await expect(supervisor.ensureRunning()).resolves.toBe(true);
    await supervisor.stop();
    expect(spawns).toBe(0);
  });

  it('stops its own child synchronously for signal and exit paths', async () => {
    const child = fakeChild();
    let probes = 0;

    const supervisor = new QwenServiceSupervisor({
      servicePath: 'services/qwen-tts-faster',
      autostart: true,
      probe: async (): Promise<{ reachable: boolean; parentPid: number | null }> => {
        probes += 1;

        return { reachable: probes > 1, parentPid: null };
      },
      log: (): void => {},
      warn: (): void => {},
      spawnFn: (): QwenServiceChild => child,
      existsFn: (): boolean => true,
      pollIntervalMs: 1,
    });

    await supervisor.ensureRunning();
    supervisor.stopSync();
    expect(child.killed).toBe(true);
  });

  it('waits out a dying orphan instead of adopting it, then spawns fresh', async () => {
    const child = fakeChild();
    let probes = 0;
    let spawns = 0;

    const supervisor = new QwenServiceSupervisor({
      servicePath: 'services/qwen-tts-faster',
      autostart: true,
      ownPid: 9999,
      pidAliveFn: (): boolean => false,
      probe: async (): Promise<{ reachable: boolean; parentPid: number | null }> => {
        probes += 1;

        if (probes <= 2) return { reachable: true, parentPid: 1111 };

        return { reachable: probes > 4, parentPid: null };
      },
      log: (): void => {},
      warn: (): void => {},
      spawnFn: (): QwenServiceChild => {
        spawns += 1;

        return child;
      },
      existsFn: (): boolean => true,
      pollIntervalMs: 1,
    });

    await expect(supervisor.ensureRunning()).resolves.toBe(true);
    expect(spawns).toBe(1);
  });

  it('leaves a service whose parent bot is alive untouched', async () => {
    let spawns = 0;

    const supervisor = new QwenServiceSupervisor({
      servicePath: 'services/qwen-tts-faster',
      autostart: true,
      ownPid: 9999,
      pidAliveFn: (): boolean => true,
      probe: async (): Promise<{ reachable: boolean; parentPid: number | null }> => ({ reachable: true, parentPid: 1111 }),
      log: (): void => {},
      warn: (): void => {},
      spawnFn: (): QwenServiceChild => {
        spawns += 1;

        return fakeChild();
      },
      existsFn: (): boolean => true,
    });

    await expect(supervisor.ensureRunning()).resolves.toBe(true);
    supervisor.stopSync();
    expect(spawns).toBe(0);
  });

  it('says out loud when adopting a parentless service it will not stop', async () => {
    const logs: string[] = [];

    const supervisor = new QwenServiceSupervisor({
      servicePath: 'services/qwen-tts-faster',
      autostart: true,
      probe: async (): Promise<{ reachable: boolean; parentPid: number | null }> => ({ reachable: true, parentPid: null }),
      log: (message): void => {
        logs.push(message);
      },
      warn: (): void => {},
      spawnFn: (): QwenServiceChild => fakeChild(),
      existsFn: (): boolean => true,
    });

    await expect(supervisor.ensureRunning()).resolves.toBe(true);
    expect(logs[0]).toContain('no parent bot');
    expect(logs[0]).toContain('leave it running');
  });

  it('warns and stays text only when the service folder is missing', async () => {
    const warnings: string[] = [];

    const supervisor = new QwenServiceSupervisor({
      servicePath: 'missing/folder',
      autostart: true,
      probe: async (): Promise<{ reachable: boolean; parentPid: number | null }> => ({ reachable: false, parentPid: null }),
      log: (): void => {},
      warn: (message): void => {
        warnings.push(message);
      },
      spawnFn: (): QwenServiceChild => fakeChild(),
      existsFn: (): boolean => false,
    });

    await expect(supervisor.ensureRunning()).resolves.toBe(false);
    expect(warnings[0]).toContain('not found');
  });
});

describe('qwen service spawn', () => {
  it('ignores stdin so nothing in the model load chain can block on it', () => {
    const options = qwenServiceSpawnOptions('services/qwen-tts-faster');

    expect(options.cwd).toBe('services/qwen-tts-faster');
    expect(options.stdio).toEqual(['ignore', 'pipe', 'pipe']);
    expect(options.env.TSUKI_PARENT_PID).toBe(String(process.pid));
    expect(options.env.TSUKI_WATCH_PID).toBe(String(process.ppid));
  });

  it('spawns the venv Python directly once the environment exists', () => {
    const seen: string[] = [];

    const command = qwenServiceCommand(
      'services/qwen-tts-faster',
      (path): boolean => {
        seen.push(path);

        return true;
      },
      'win32',
    );

    expect(seen[0]).toContain('.venv');
    expect(seen[0]).toContain('python.exe');
    expect(command.args[0]).toContain('server.py');
    expect(command.command).toBe(seen[0]);
  });

  it('falls back to uv run before the first sync creates the venv', () => {
    const command = qwenServiceCommand('/project/services/qwen-tts-faster', (): boolean => false, 'linux');

    expect(command.command).toBe('uv');
    expect(command.args[0]).toBe('run');
    expect(command.args[1]).toContain('server.py');
  });

  it('resolves a relative service path against the project root, not the cwd', () => {
    const root = process.platform === 'win32' ? 'D:\\project' : '/project';
    const resolved = resolveQwenServicePath('services/qwen-tts-faster', root);

    expect(resolved.startsWith(root)).toBe(true);
    expect(resolved).toContain('qwen-tts-faster');

    const command = qwenServiceCommand(resolved, (): boolean => true, 'win32');

    expect(command.command.startsWith(root)).toBe(true);
    expect(command.args[0]?.startsWith(root)).toBe(true);
  });

  it('keeps an absolute service path as given', () => {
    const absolute = process.platform === 'win32' ? 'D:\\elsewhere\\voice' : '/elsewhere/voice';

    expect(resolveQwenServicePath(absolute, '/project')).toBe(absolute);
  });
});

describe('qwen service output encoding', () => {
  it('forces Python UTF-8 whatever the machine codepage says', () => {
    const env = qwenServiceEnv({ PATH: 'x', PYTHONUTF8: '0' });

    expect(env.PYTHONUTF8).toBe('1');
    expect(env.PYTHONIOENCODING).toBe('utf-8');
    expect(env.PYTHONUNBUFFERED).toBe('1');
    expect(env.TQDM_DISABLE).toBe('1');
    expect(env.PATH).toBe('x');
    expect(env.TSUKI_PARENT_PID).toBe(String(process.pid));
    expect(env.TSUKI_WATCH_PID).toBe(String(process.ppid));
  });

  it('keeps accented characters split across chunks intact', () => {
    const lines: string[] = [];
    const decode = createUtf8LineDecoder((line) => lines.push(line));
    const bytes = Buffer.from('Então sobe o serviço\nsegunda linha\n', 'utf8');

    // ? Split inside the multi-byte ã, the exact breakage seen on
    // ? Windows when chunks were decoded one by one.
    const splitAt = bytes.indexOf(0xc3) + 1;

    decode(bytes.subarray(0, splitAt));
    decode(bytes.subarray(splitAt));

    expect(lines).toEqual(['Então sobe o serviço', 'segunda linha']);
  });

  it('emits carriage-return progress updates instead of holding them as one partial line', () => {
    const lines: string[] = [];
    const decode = createUtf8LineDecoder((line) => lines.push(line));

    decode(Buffer.from('Loading weights: 10%\rLoading weights: 55%\r'));
    decode(Buffer.from('Loading weights: 100%\nReady\n'));

    expect(lines).toEqual(['Loading weights: 10%', 'Loading weights: 55%', 'Loading weights: 100%', 'Ready']);
  });

  it('presents the venv context uv run would, when the venv exists', () => {
    const servicePath = mkdtempSync(join(tmpdir(), 'tsuki-service-'));
    const binName = process.platform === 'win32' ? 'Scripts' : 'bin';

    try {
      mkdirSync(join(servicePath, '.venv', binName), { recursive: true });

      const env = qwenServiceEnv({ PATH: 'x' }, servicePath);

      expect(env.VIRTUAL_ENV).toBe(join(servicePath, '.venv'));
      expect(env.PATH?.startsWith(join(servicePath, '.venv', binName))).toBe(true);
      expect(env.PATH?.endsWith('x')).toBe(true);
    } finally {
      rmSync(servicePath, { recursive: true, force: true });
    }
  });

  it('leaves the environment alone before the first sync creates the venv', () => {
    const env = qwenServiceEnv({ PATH: 'x' }, join(tmpdir(), 'tsuki-service-missing'));

    expect(env.VIRTUAL_ENV).toBeUndefined();
    expect(env.PATH).toBe('x');
  });
});
