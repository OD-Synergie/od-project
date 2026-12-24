import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { report } from './cli.ts';
import { interruptSignal, pollUntil, REPEAT_GRACE_MS } from './interrupt.ts';

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
});

function fakeProcess() {
  const emitter = new EventEmitter();
  const exit = vi.fn() as unknown as (code: number) => never;
  return Object.assign(emitter, { exit });
}

describe('interruptSignal', () => {
  it('déclenche le signal au premier Ctrl+C, sans quitter', () => {
    const proc = fakeProcess();
    const signal = interruptSignal(proc);
    expect(signal.aborted).toBe(false);
    proc.emit('SIGINT');
    expect(signal.aborted).toBe(true);
    expect(proc.exit).not.toHaveBeenCalled();
  });

  it('réagit aussi à SIGTERM', () => {
    const proc = fakeProcess();
    const signal = interruptSignal(proc);
    proc.emit('SIGTERM');
    expect(signal.aborted).toBe(true);
  });

  it('ignore le doublon que pnpm relaie juste après le Ctrl+C du terminal', () => {
    const proc = fakeProcess();
    let clock = 10_000;
    const signal = interruptSignal(proc, () => clock);
    proc.emit('SIGINT');
    clock += 1;
    proc.emit('SIGINT');
    clock += REPEAT_GRACE_MS - 2;
    proc.emit('SIGTERM');
    expect(signal.aborted).toBe(true);
    expect(proc.exit).not.toHaveBeenCalled();
  });

  it('quitte en 130 à un nouveau Ctrl+C, passé le délai des doublons', () => {
    const proc = fakeProcess();
    let clock = 10_000;
    interruptSignal(proc, () => clock);
    proc.emit('SIGINT');
    clock += REPEAT_GRACE_MS;
    proc.emit('SIGINT');
    expect(proc.exit).toHaveBeenCalledWith(130);
  });
});

describe('pollUntil', () => {
  const sleep = vi.fn(async () => undefined);

  it('rend vrai dès que la vérification réussit', async () => {
    let calls = 0;
    const ok = await pollUntil(async () => ++calls === 3, {
      attempts: 10,
      delayMs: 5,
      sleep,
    });
    expect(ok).toBe(true);
    expect(calls).toBe(3);
  });

  it('rend faux après le dernier essai', async () => {
    const check = vi.fn(async () => false);
    expect(await pollUntil(check, { attempts: 4, delayMs: 5, sleep })).toBe(
      false,
    );
    expect(check).toHaveBeenCalledTimes(4);
  });

  it('s’arrête à une interruption, avec une erreur d’abandon', async () => {
    const controller = new AbortController();
    const check = vi.fn(async () => {
      controller.abort();
      return false;
    });
    const promise = pollUntil(check, {
      attempts: 10,
      delayMs: 1000,
      signal: controller.signal,
    });
    await expect(promise).rejects.toMatchObject({ name: 'AbortError' });
    expect(check).toHaveBeenCalledTimes(1);
  });
});

describe('report', () => {
  it('rend 130 sans rien afficher pour une interruption', () => {
    const controller = new AbortController();
    controller.abort();
    expect(report(controller.signal.reason)).toBe(130);
    expect(console.error).not.toHaveBeenCalled();
  });
});
