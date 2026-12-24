import type { PrismaClient } from '@od-project/db-schema';
import { describe, expect, it, vi } from 'vitest';
import { EmailVerificationCodeService } from './email-verification-code.service';

// Les règles (validité, essais, quota) sont testées dans nest-common.
describe('EmailVerificationCodeService', () => {
  it('works on the emailVerificationCode table', async () => {
    const count = vi.fn().mockResolvedValue(5);
    const service = new EmailVerificationCodeService({
      emailVerificationCode: { count },
    } as unknown as PrismaClient);

    await expect(service.isDailyQuotaReached('u1')).resolves.toBe(true);
    expect(count).toHaveBeenCalledTimes(1);
  });
});
