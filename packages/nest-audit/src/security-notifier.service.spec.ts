import { Logger } from '@nestjs/common';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { SecurityNotifier } from './security-notifier.service';
import { SecurityNoticeKind } from './audit.types';

describe('SecurityNotifier', () => {
  let enqueue: ReturnType<typeof vi.fn>;
  const user = { id: 'u1', email: 'bob@example.com', firstName: 'Bob' };

  const notifier = (source: 'web' | 'mobile' = 'web') =>
    new SecurityNotifier({ source } as never, { enqueue } as never);

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-18T10:00:00.000Z'));
    enqueue = vi.fn().mockResolvedValue({ id: 'evt' });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('queues a USER_SECURITY_NOTICE with the account, the kind and the source', async () => {
    await notifier('mobile').notify(user, SecurityNoticeKind.TOTP_RESET);

    expect(enqueue).toHaveBeenCalledWith('USER_SECURITY_NOTICE', {
      userId: 'u1',
      email: 'bob@example.com',
      firstName: 'Bob',
      kind: 'TOTP_RESET',
      occurredAt: '2026-12-18T10:00:00.000Z',
      source: 'mobile',
    });
  });

  it('never throws when the outbox fails, and logs it', async () => {
    const logged = vi
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);
    const failure = new Error('db down');
    enqueue.mockRejectedValue(failure);

    await expect(
      notifier().notify(user, SecurityNoticeKind.TOTP_ENABLED),
    ).resolves.toBeUndefined();
    expect(logged).toHaveBeenCalledWith(
      'Failed to enqueue security notice (TOTP_ENABLED)',
      failure.stack,
    );
    logged.mockRestore();
  });
});
