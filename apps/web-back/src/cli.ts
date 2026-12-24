import { NestFactory } from '@nestjs/core';
import { SchedulerRegistry } from '@nestjs/schedule';
import { AuditService } from '@od-project/nest-audit';
import { AppModule } from './app.module';
import { AdminService } from '@features/admin/admin.service';
import { runAdminCommand } from '@features/admin/admin.cli';
import { validateEnv } from '@lib/env';

/**
 * Mode commande de l'image web-back : `node dist/main.js admin <commande>`.
 * Ouvre le contexte Nest sans serveur HTTP, sans tâche planifiée (l'outbox
 * du serveur en marche envoie les mails), exécute la commande puis ferme.
 */
export async function runAdminCli(argv: string[]): Promise<void> {
  validateEnv();
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn'],
  });
  stopScheduledJobs(app.get(SchedulerRegistry));
  try {
    const outcome = await runAdminCommand(argv, {
      adminService: app.get(AdminService),
      audit: app.get(AuditService),
    });
    if (outcome.ok) console.log(outcome.message);
    else console.error(outcome.message);
    process.exitCode = outcome.ok ? 0 : 1;
  } catch (error) {
    console.error(describeError(error));
    process.exitCode = 1;
  } finally {
    await app.close();
  }
}

function stopScheduledJobs(registry: SchedulerRegistry): void {
  for (const name of registry.getIntervals()) registry.deleteInterval(name);
  for (const name of registry.getTimeouts()) registry.deleteTimeout(name);
  for (const job of registry.getCronJobs().values()) void job.stop();
}

/** Le message destiné à l'humain d'une exception métier, sinon le message technique. */
function describeError(error: unknown): string {
  if (hasUserMessage(error)) return error.userMessage;
  return error instanceof Error ? error.message : String(error);
}

function hasUserMessage(error: unknown): error is { userMessage: string } {
  return (
    typeof (error as { userMessage?: unknown } | null)?.userMessage === 'string'
  );
}
