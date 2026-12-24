import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ToolError } from './cli.ts';
import type { Captured, Exec } from './exec.ts';
import { assertInMemoryMailer } from './mailer-guard.ts';

function fakeExec(result: Captured): Exec {
  return {
    run: vi.fn(async () => 0),
    capture: vi.fn(async () => result),
  };
}

describe('assertInMemoryMailer', () => {
  let log: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    log = vi.spyOn(console, 'log').mockImplementation(() => {});
  });
  afterEach(() => {
    log.mockRestore();
  });

  it('lit la variable dans le conteneur en cours du service', async () => {
    const exec = fakeExec({ code: 0, stdout: 'in-memory\n', stderr: '' });
    await assertInMemoryMailer('web-back', { exec, cwd: '/depot' });
    expect(exec.capture).toHaveBeenCalledWith(
      'docker',
      ['compose', 'exec', '-T', 'web-back', 'printenv', 'MAILER_ADAPTER'],
      { cwd: '/depot' },
    );
    expect(log).toHaveBeenCalledWith('✅ web-back : MAILER_ADAPTER=in-memory');
  });

  it('refuse un autre adaptateur, en le nommant', async () => {
    const exec = fakeExec({ code: 0, stdout: 'brevo\n', stderr: '' });
    const promise = assertInMemoryMailer('mobile-back', { exec });
    await expect(promise).rejects.toBeInstanceOf(ToolError);
    await expect(promise).rejects.toThrow('MAILER_ADAPTER=brevo');
  });

  it('refuse quand la variable ne peut pas être lue (service arrêté)', async () => {
    const exec = fakeExec({
      code: 1,
      stdout: '',
      stderr: 'service "web-back" is not running',
    });
    await expect(assertInMemoryMailer('web-back', { exec })).rejects.toThrow(
      'Impossible de lire MAILER_ADAPTER',
    );
  });

  it('refuse une variable vide', async () => {
    const exec = fakeExec({ code: 0, stdout: '  \n', stderr: '' });
    await expect(assertInMemoryMailer('web-back', { exec })).rejects.toThrow(
      'Impossible de lire MAILER_ADAPTER',
    );
  });

  it('ignore la sortie d’une commande en échec, même non vide', async () => {
    const exec = fakeExec({ code: 1, stdout: 'in-memory', stderr: '' });
    await expect(assertInMemoryMailer('web-back', { exec })).rejects.toThrow(
      'Impossible de lire MAILER_ADAPTER',
    );
  });
});
