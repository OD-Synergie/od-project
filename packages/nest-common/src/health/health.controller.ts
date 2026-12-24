import {
  Controller,
  Get,
  Inject,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse } from '@nestjs/swagger';
import type { PrismaClient } from '@od-project/db-schema';

/** Client Prisma de l'app, fourni par `HealthModule.forRoot`. */
// Stryker disable next-line StringLiteral: jeton d'injection, seule son unicité compte
export const HEALTH_PRISMA_CLIENT = 'HEALTH_PRISMA_CLIENT';

// Pas de @SkipThrottle() : le throttler de l'app s'appelle `global`, et
// `@SkipThrottle()` sans argument ne vise que `default` (donc sans effet ici).
// Les health checks sont limités comme le reste (100 req/60s par IP et par
// route en prod), ce qui laisse large aux sondes (Traefik, Docker, CI).
@ApiTags('health')
@Controller('health')
export class HealthController {
  constructor(
    @Inject(HEALTH_PRISMA_CLIENT) private readonly prisma: PrismaClient,
  ) {}

  @Get()
  @ApiOperation({
    summary: "Health check basique - vérifier que l'API répond",
  })
  @ApiResponse({ status: 200, description: 'API opérationnelle' })
  check() {
    return {
      status: 'ok',
      timestamp: new Date().toISOString(),
    };
  }

  @Get('ready')
  @ApiOperation({
    summary: "Readiness check - vérifier que l'API est prête (DB accessible)",
  })
  @ApiResponse({
    status: 200,
    description: 'API prête (DB accessible)',
  })
  @ApiResponse({
    status: 503,
    description: 'API non prête (DB inaccessible)',
  })
  async ready() {
    try {
      // Vérification DB simple et rapide
      await this.prisma.$queryRaw`SELECT 1`;
      return {
        status: 'ready',
        database: 'connected',
        timestamp: new Date().toISOString(),
      };
    } catch {
      throw new ServiceUnavailableException('Database connection failed');
    }
  }

  @Get('live')
  @ApiOperation({
    summary:
      "Liveness check - vérifier que l'application est vivante (pour Kubernetes/Docker)",
  })
  @ApiResponse({ status: 200, description: 'Application vivante' })
  live() {
    return {
      status: 'alive',
      timestamp: new Date().toISOString(),
    };
  }
}
