import type { PrismaClient } from '@od-project/db-schema';
import { describe, expect, it, vi } from 'vitest';
import { PasswordResetCodeService } from './password-reset-code.service';

// Les règles (validité, essais, quota) sont testées dans nest-common.
describe('PasswordResetCodeService', () => {
  it('works on the passwordResetCode table', async () => {
    const count = vi.fn().mockResolvedValue(5);
    const service = new PasswordResetCodeService({
      passwordResetCode: { count },
    } as unknown as PrismaClient);

    await expect(service.isDailyQuotaReached('u1')).resolves.toBe(true);
    expect(count).toHaveBeenCalledTimes(1);
  });
});
