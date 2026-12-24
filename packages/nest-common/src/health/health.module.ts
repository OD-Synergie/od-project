import { DynamicModule, Module, Type } from '@nestjs/common';
import { HEALTH_PRISMA_CLIENT, HealthController } from './health.controller';

/** Sondes `/health`, `/health/ready` (base joignable) et `/health/live`. */
@Module({})
export class HealthModule {
  static forRoot(options: { prismaProvider: Type<unknown> }): DynamicModule {
    return {
      module: HealthModule,
      controllers: [HealthController],
      providers: [
        { provide: HEALTH_PRISMA_CLIENT, useExisting: options.prismaProvider },
      ],
    };
  }
}
