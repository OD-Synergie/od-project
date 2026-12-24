import type { Captured, CommandOptions, Exec } from './exec.ts';

export interface Call {
  command: string;
  args: readonly string[];
  options: CommandOptions | undefined;
}

/** Réponse donnée à une commande : un code seul, ou une sortie complète. */
export type Answer = number | Partial<Captured>;

/**
 * `Exec` de test : n'exécute rien, enregistre chaque appel et rend la réponse
 * choisie par `answer` (code 0 et sorties vides par défaut).
 */
export function fakeExec(
  answer: (
    command: string,
    args: readonly string[],
  ) => Answer | undefined = () => 0,
): Exec & { calls: Call[]; lines: () => string[] } {
  const calls: Call[] = [];
  const reply = (command: string, args: readonly string[]): Captured => {
    const result = answer(command, args) ?? 0;
    const captured = typeof result === 'number' ? { code: result } : result;
    return { code: 0, stdout: '', stderr: '', ...captured };
  };
  return {
    calls,
    /** Appels sous forme `commande arg1 arg2`, pour des assertions lisibles. */
    lines: () => calls.map((call) => [call.command, ...call.args].join(' ')),
    async run(command, args, options) {
      calls.push({ command, args, options });
      return reply(command, args).code;
    },
    async capture(command, args, options) {
      calls.push({ command, args, options });
      return reply(command, args);
    },
  };
}
