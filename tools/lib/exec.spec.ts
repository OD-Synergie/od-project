import { tmpdir } from 'node:os';
import { realpathSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';

import { exec } from './exec.ts';

const node = process.execPath;
const script = (code: string) => ['-e', code];

describe('exec.capture', () => {
  it('rend la sortie standard, la sortie d’erreur et le code', async () => {
    const result = await exec.capture(
      node,
      script(
        'process.stdout.write("out"); process.stderr.write("err"); process.exit(3)',
      ),
    );
    expect(result).toEqual({ code: 3, stdout: 'out', stderr: 'err' });
  });

  it('passe les arguments tels quels, sans shell', async () => {
    const result = await exec.capture(node, [
      ...script('process.stdout.write(process.argv[1])'),
      '$HOME; echo injecté',
    ]);
    expect(result.stdout).toBe('$HOME; echo injecté');
  });

  it('ajoute les variables demandées à l’environnement courant', async () => {
    const result = await exec.capture(
      node,
      script(
        'process.stdout.write(`${process.env.TOOLS_TEST}|${typeof process.env.PATH}`)',
      ),
      { env: { TOOLS_TEST: 'ok' } },
    );
    expect(result.stdout).toBe('ok|string');
  });

  it('lance la commande dans le dossier demandé', async () => {
    const dir = realpathSync(tmpdir());
    const result = await exec.capture(
      node,
      script('process.stdout.write(process.cwd())'),
      {
        cwd: dir,
      },
    );
    expect(realpathSync(result.stdout)).toBe(dir);
  });

  it('rend 127 pour une commande introuvable', async () => {
    const result = await exec.capture('commande-introuvable-tools', []);
    expect(result.code).toBe(127);
    expect(result.stderr).toContain('ENOENT');
  });

  it('rend 126 quand le lancement est refusé tout de suite, sans lever d’exception', async () => {
    // Un octet nul dans un argument fait refuser `spawn` immédiatement (exception
    // synchrone), comme un lancement interdit par les droits ou un bac à sable.
    const result = await exec.capture(node, ['-e', 'a\0b']);
    expect(result.code).toBe(126);
    expect(result.stderr).not.toBe('');
  });

  it('rend 128 + n pour un processus tué par le signal n', async () => {
    const result = await exec.capture(
      node,
      script('process.kill(process.pid, "SIGTERM")'),
    );
    expect(result.code).toBe(143);
  });
});

describe('exec.run', () => {
  it('rend le code de sortie', async () => {
    expect(await exec.run(node, script('process.exit(0)'))).toBe(0);
    expect(await exec.run(node, script('process.exit(5)'))).toBe(5);
  });

  it('signale une commande introuvable et rend 127', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await exec.run('commande-introuvable-tools', [])).toBe(127);
    expect(error).toHaveBeenCalledWith(
      expect.stringContaining('commande-introuvable-tools'),
    );
    error.mockRestore();
  });
});
