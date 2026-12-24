import { describe, it, expect, vi } from 'vitest';
import type { MailerPort } from '@od-project/nest-mailer';
import { UserPasswordResetCodeHandler } from './user-password-reset-code.handler';
import { OutboxEventType } from '../password-reset.types';

describe('UserPasswordResetCodeHandler', () => {
  it('mails the code, escaped, without any link', async () => {
    const send = vi.fn().mockResolvedValue(undefined);
    const handler = new UserPasswordResetCodeHandler({
      send,
    } as unknown as MailerPort);

    await handler.handle({
      userId: 'u1',
      email: 'jane@example.com',
      firstName: '<b>"J\'&</b>',
      code: '012345',
      expiresAt: '2026-01-01T00:05:00.000Z',
    });

    expect(handler.type).toBe(OutboxEventType.USER_PASSWORD_RESET_CODE);
    const mail = send.mock.calls[0][0];
    expect(mail.to).toEqual({
      email: 'jane@example.com',
      name: '<b>"J\'&</b>',
    });
    expect(mail.subject).toBe('Votre code de réinitialisation');
    expect(mail.html).toContain('012345');
    expect(mail.html).toContain('&lt;b&gt;&quot;J&#39;&amp;&lt;/b&gt;');
    expect(mail.html).toContain('5 minutes');
    expect(mail.html).not.toContain('href=');
    expect(mail.html).toContain(
      '<title>Votre code de réinitialisation</title>',
    );
    expect(mail.html).toContain('votre mot de passe ne sera pas modifié');
  });
});
