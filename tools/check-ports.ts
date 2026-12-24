// État des ports utilisés par la stack de développement, avec le processus qui
// occupe chaque port déjà pris.
//
// Usage : pnpm check-ports

import { runMain } from './lib/cli.ts';
import { exec } from './lib/exec.ts';
import { describeProcess, processesOnPort, STACK_PORTS } from './lib/ports.ts';

async function report(port: number, name: string): Promise<void> {
  const pids = await processesOnPort(port, exec);
  if (pids.length === 0) {
    console.log(`✅ Port ${port} (${name}) : LIBRE\n`);
    return;
  }
  console.log(`❌ Port ${port} (${name}) : UTILISÉ\n   Processus :`);
  for (const pid of pids) console.log(`   ${await describeProcess(pid, exec)}`);
  console.log('');
}

await runMain(async () => {
  console.log('🔍 Vérification des ports utilisés...\n');
  for (const { port, name } of STACK_PORTS) await report(port, name);
  console.log('💡 Si des ports sont utilisés, lancez : pnpm stop');
});
