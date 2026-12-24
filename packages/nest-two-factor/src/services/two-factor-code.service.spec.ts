import type { PrismaClient } from '@od-project/db-schema';
import { describe, expect, it, vi } from 'vitest';
import { TwoFactorCodeService } from './two-factor-code.service';

// Les règles (validité, essais, quota) sont testées dans nest-common.
describe('TwoFactorCodeService', () => {
  it('works on the twoFactorCode table', async () => {
    const count = vi.fn().mockResolvedValue(5);
    const service = new TwoFactorCodeService({
      twoFactorCode: { count },
    } as unknown as PrismaClient);

    await expect(service.isDailyQuotaReached('u1')).resolves.toBe(true);
    expect(count).toHaveBeenCalledTimes(1);
  });
});
