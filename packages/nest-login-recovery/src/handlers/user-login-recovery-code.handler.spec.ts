import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { MailerPort } from '@od-project/nest-mailer';
import { UserLoginRecoveryCodeHandler } from './user-login-recovery-code.handler';

describe('UserLoginRecoveryCodeHandler', () => {
  let mailer: { send: ReturnType<typeof vi.fn> };
  let handler: UserLoginRecoveryCodeHandler;
  const originalFrontUrl = process.env.FRONT_URL;

  beforeEach(() => {
    mailer = { send: vi.fn().mockResolvedValue({}) };
    handler = new UserLoginRecoveryCodeHandler(mailer as unknown as MailerPort);
  });

  afterEach(() => {
    if (originalFrontUrl === undefined) delete process.env.FRONT_URL;
    else process.env.FRONT_URL = originalFrontUrl;
  });

  it('sends a mail whose HTML contains the 6-digit code', async () => {
    process.env.FRONT_URL = 'https://app.example.com';

    await handler.handle({
      userId: 'user-1',
      email: 'jane@example.com',
      firstName: 'Jane',
      otp: '042817',
      expiresAt: '2026-01-01T00:05:00.000Z',
    });

    expect(mailer.send).toHaveBeenCalledTimes(1);
    const args = mailer.send.mock.calls[0]![0] as {
      to: { email: string; name: string };
      subject: string;
      html: string;
    };

    expect(args.to).toEqual({ email: 'jane@example.com', name: 'Jane' });
    expect(args.subject).toBe('Votre code de connexion');
    expect(args.html).toContain('042817');
  });

  it('includes a reminder link to ${FRONT_URL}/forgot-password', async () => {
    process.env.FRONT_URL = 'https://app.example.com';

    await handler.handle({
      userId: 'user-1',
      email: 'jane@example.com',
      firstName: 'Jane',
      otp: '123456',
      expiresAt: '2026-01-01T00:05:00.000Z',
    });

    const html = mailer.send.mock.calls[0]![0].html as string;
    expect(html).toContain('https://app.example.com/forgot-password');
    expect(html).toContain('réinitialiser votre mot de passe :');
  });

  it('explains the block, the validity and what to do if it was not the holder', async () => {
    await handler.handle({
      userId: 'user-1',
      email: 'jane@example.com',
      firstName: 'Jane',
      otp: '123456',
      expiresAt: '2026-01-01T00:05:00.000Z',
    });

    const html = mailer.send.mock.calls[0]![0].html as string;
    expect(html).toContain('<title>Votre code de connexion</title>');
    expect(html).toContain('votre compte est temporairement bloqué');
    expect(html).toContain('5 minutes');
    expect(html).toContain('Vous pouvez ignorer ce mail');
  });

  it('escapes the firstName HTML special characters (anti-injection)', async () => {
    process.env.FRONT_URL = 'https://app.example.com';

    await handler.handle({
      userId: 'user-1',
      email: 'mallory@example.com',
      firstName: `Tom & <Jerry> "Spike" 'Tyke'`,
      otp: '123456',
      expiresAt: '2026-01-01T00:05:00.000Z',
    });

    const html = mailer.send.mock.calls[0]![0].html as string;
    expect(html).toContain(
      'Tom &amp; &lt;Jerry&gt; &quot;Spike&quot; &#39;Tyke&#39;',
    );
    expect(html).not.toContain('<Jerry>');
  });

  it('passes the firstName and email to the mailer', async () => {
    process.env.FRONT_URL = 'https://app.example.com';

    await handler.handle({
      userId: 'user-1',
      email: 'pierre@example.com',
      firstName: 'Pierre',
      otp: '123456',
      expiresAt: '2026-01-01T00:05:00.000Z',
    });

    const args = mailer.send.mock.calls[0]![0];
    expect(args.to).toEqual({ email: 'pierre@example.com', name: 'Pierre' });
    expect(args.html).toContain('Bonjour Pierre');
  });
});
