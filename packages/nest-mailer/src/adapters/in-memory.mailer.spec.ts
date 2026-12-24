import { describe, it, expect, beforeEach } from 'vitest';
import { InMemoryMailer } from './in-memory.mailer';
import { MailerSendParams } from '../mailer.port';

const aMail = (
  overrides: Partial<MailerSendParams> = {},
): MailerSendParams => ({
  to: { email: 'jane@example.com', name: 'Jane' },
  subject: 'Hello',
  html: '<p>Hi</p>',
  ...overrides,
});

describe('InMemoryMailer', () => {
  let mailer: InMemoryMailer;

  beforeEach(() => {
    mailer = new InMemoryMailer();
  });

  it('records each sent mail and returns a messageId', async () => {
    const result = await mailer.send(aMail());

    expect(mailer.sent).toHaveLength(1);
    expect(mailer.sent[0]).toEqual(aMail());
    expect(result.messageId).toMatch(/^inmem-\d+-\d+$/);
  });

  it('accumulates mails in send order', async () => {
    await mailer.send(aMail({ subject: 'first' }));
    await mailer.send(aMail({ subject: 'second' }));

    expect(mailer.sent.map((m) => m.subject)).toEqual(['first', 'second']);
  });

  it('increments the messageId counter across sends', async () => {
    const first = await mailer.send(aMail());
    const second = await mailer.send(aMail());

    expect(first.messageId).toMatch(/-1$/);
    expect(second.messageId).toMatch(/-2$/);
  });

  it('exposes lastSent as the most recent mail', async () => {
    await mailer.send(aMail({ subject: 'first' }));
    await mailer.send(aMail({ subject: 'last' }));

    expect(mailer.lastSent?.subject).toBe('last');
  });

  it('returns undefined lastSent before any send', () => {
    expect(mailer.lastSent).toBeUndefined();
  });

  it('reset() clears recorded mails and restarts the counter', async () => {
    await mailer.send(aMail());
    mailer.reset();

    expect(mailer.sent).toHaveLength(0);
    const afterReset = await mailer.send(aMail());
    expect(afterReset.messageId).toMatch(/-1$/);
  });
});
