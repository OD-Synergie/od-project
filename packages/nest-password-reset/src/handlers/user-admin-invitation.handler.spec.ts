import { describe, it, expect, vi, afterEach } from 'vitest';
import type { MailerPort } from '@od-project/nest-mailer';
import { UserAdminInvitationHandler } from './user-admin-invitation.handler';

describe('UserAdminInvitationHandler', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('mails the code, its lifetime and a link without any secret', async () => {
    vi.stubEnv('FRONT_URL', 'https://front.test');
    const send = vi.fn().mockResolvedValue(undefined);
    const handler = new UserAdminInvitationHandler({
      send,
    } as unknown as MailerPort);

    await handler.handle({
      userId: 'u1',
      email: 'a+b@example.com',
      firstName: '<Ada>',
      code: '012345',
      expiresAt: '2026-01-01T00:05:00.000Z',
    });

    const mail = send.mock.calls[0][0];
    expect(mail.to).toEqual({ email: 'a+b@example.com', name: '<Ada>' });
    expect(mail.html).toContain('012345');
    expect(mail.html).toContain('5 minutes');
    expect(mail.html).toContain('&lt;Ada&gt;');
    expect(mail.html).toContain(
      'https://front.test/admin-invitation#email=a%2Bb%40example.com',
    );
    expect(mail.html).not.toContain('?email=');
  });

  it('has its own subject and escapes ampersands and quotes in the first name', async () => {
    vi.stubEnv('FRONT_URL', 'https://front.test');
    const send = vi.fn().mockResolvedValue(undefined);
    const handler = new UserAdminInvitationHandler({
      send,
    } as unknown as MailerPort);

    await handler.handle({
      userId: 'u1',
      email: 'ada@example.com',
      firstName: `Tom & "Jerry" O'Neil`,
      code: '012345',
      expiresAt: '2026-01-01T00:05:00.000Z',
    });

    const mail = send.mock.calls[0][0];
    expect(mail.subject).toBe('Activez votre compte administrateur');
    expect(mail.html).toContain(
      '<title>Activez votre compte administrateur</title>',
    );
    expect(mail.html).toContain('>Activer mon compte</a>');
    expect(mail.html).toContain('Ignorez ce mail.');
    expect(mail.html).toContain('Tom &amp; &quot;Jerry&quot; O&#39;Neil');
  });
});
