import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ServiceUnavailableException } from '@nestjs/common';
import { HealthController } from './health.controller';
import type { PrismaClient } from '@od-project/db-schema';

describe('HealthController', () => {
  let controller: HealthController;
  let prisma: PrismaClient;

  beforeEach(() => {
    prisma = {
      $queryRaw: vi.fn(),
    } as unknown as PrismaClient;

    controller = new HealthController(prisma);
  });

  describe('check', () => {
    it('reports ok with a timestamp', () => {
      const result = controller.check();
      expect(result.status).toBe('ok');
      expect(typeof result.timestamp).toBe('string');
    });
  });

  describe('ready', () => {
    it('reports ready when the DB query succeeds', async () => {
      vi.mocked(prisma.$queryRaw).mockResolvedValue([
        { '?column?': 1 },
      ] as never);

      const result = await controller.ready();

      expect(result.status).toBe('ready');
      expect(result.database).toBe('connected');
      const [query] = vi.mocked(prisma.$queryRaw).mock.calls[0] as [
        TemplateStringsArray,
      ];
      expect(Array.from(query)).toEqual(['SELECT 1']);
      expect(typeof result.timestamp).toBe('string');
    });

    it('throws ServiceUnavailable when the DB query fails', async () => {
      vi.mocked(prisma.$queryRaw).mockRejectedValue(new Error('down') as never);

      await expect(controller.ready()).rejects.toThrow(
        new ServiceUnavailableException('Database connection failed'),
      );
    });
  });

  describe('live', () => {
    it('reports alive with a timestamp', () => {
      const result = controller.live();
      expect(result.status).toBe('alive');
      expect(typeof result.timestamp).toBe('string');
    });
  });
});
