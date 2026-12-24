import { Module } from '@nestjs/common';
import { TokenCleanupService } from '@features/maintenance/token-cleanup.service';

/**
 * Module `maintenance` : tâches planifiées d'entretien de la base (purge des
 * codes et jetons périmés). Le `ScheduleModule` est déjà enregistré par les
 * modules qui planifient (outbox, audit).
 */
@Module({
  providers: [TokenCleanupService],
})
export class MaintenanceModule {}
