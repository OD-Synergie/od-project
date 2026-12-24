import { describe, it, expect, vi, beforeEach } from 'vitest';
import { UserEmailVerificationCodeHandler } from './user-email-verification-code.handler';

describe('UserEmailVerificationCodeHandler', () => {
  let send: ReturnType<typeof vi.fn>;
  let handler: UserEmailVerificationCodeHandler;

  beforeEach(() => {
    send = vi.fn().mockResolvedValue(undefined);
    handler = new UserEmailVerificationCodeHandler({ send } as never);
  });

  it('handles the USER_EMAIL_VERIFICATION_CODE event type', () => {
    expect(handler.type).toBe('USER_EMAIL_VERIFICATION_CODE');
  });

  it('mails the code to the user (firstName + email passed to the mailer)', async () => {
    await handler.handle({
      userId: 'u1',
      email: 'jane@example.com',
      firstName: 'Jane',
      code: '042917',
      expiresAt: '2026-01-01T00:05:00.000Z',
    });
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        to: { email: 'jane@example.com', name: 'Jane' },
        subject: 'Votre code de vérification',
      }),
    );
  });

  it('shows the code (with its leading zero) and the 5-minute validity', async () => {
    await handler.handle({
      userId: 'u1',
      email: 'a@b.c',
      firstName: 'A',
      code: '042917',
      expiresAt: '2026-01-01T00:05:00.000Z',
    });
    const { html } = send.mock.calls[0][0];
    expect(html).toContain('042917');
    expect(html).toContain('5 minutes');
  });

  it('says what to do with an expired or unexpected code', async () => {
    await handler.handle({
      userId: 'u1',
      email: 'a@b.c',
      firstName: 'A',
      code: '042917',
      expiresAt: '2026-01-01T00:05:00.000Z',
    });
    const { html } = send.mock.calls[0][0];
    expect(html).toContain('<title>Votre code de vérification</title>');
    expect(html).toContain('Le code a expiré ?');
    expect(html).toContain('Ignorez ce mail');
  });

  it('contains NO link: the client has no public website', async () => {
    await handler.handle({
      userId: 'u1',
      email: 'a@b.c',
      firstName: 'A',
      code: '123456',
      expiresAt: '2026-01-01T00:05:00.000Z',
    });
    const { html } = send.mock.calls[0][0];
    expect(html).not.toMatch(/href=/i);
    expect(html).not.toMatch(/https?:\/\//i);
  });

  it('escapes HTML in the first name', async () => {
    await handler.handle({
      userId: 'u1',
      email: 'a@b.c',
      firstName: '<script>x</script>',
      code: '123456',
      expiresAt: '2026-01-01T00:05:00.000Z',
    });
    const { html } = send.mock.calls[0][0];
    expect(html).not.toContain('<script>x</script>');
    expect(html).toContain('&lt;script&gt;');
  });

  it('escapes ampersands and quotes in the first name', async () => {
    await handler.handle({
      userId: 'u1',
      email: 'a@b.c',
      firstName: `Tom & "Jerry" O'Neil`,
      code: '123456',
      expiresAt: '2026-01-01T00:05:00.000Z',
    });
    const { html } = send.mock.calls[0][0];
    expect(html).toContain('Tom &amp; &quot;Jerry&quot; O&#39;Neil');
  });
});
