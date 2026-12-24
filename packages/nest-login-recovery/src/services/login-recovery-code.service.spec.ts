import type { PrismaClient } from '@od-project/db-schema';
import { describe, expect, it, vi } from 'vitest';
import { LoginRecoveryCodeService } from './login-recovery-code.service';

// Les règles (validité, essais, quota) sont testées dans nest-common.
describe('LoginRecoveryCodeService', () => {
  it('works on the loginRecoveryCode table', async () => {
    const count = vi.fn().mockResolvedValue(5);
    const service = new LoginRecoveryCodeService({
      loginRecoveryCode: { count },
    } as unknown as PrismaClient);

    await expect(service.isDailyQuotaReached('u1')).resolves.toBe(true);
    expect(count).toHaveBeenCalledTimes(1);
  });
});
