import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { MailerPort } from '@od-project/nest-mailer';
import { UserTwoFactorCodeHandler } from './user-two-factor-code.handler';
import { OutboxEventType } from '../two-factor.types';

describe('UserTwoFactorCodeHandler', () => {
  let mailer: { send: ReturnType<typeof vi.fn> };
  let handler: UserTwoFactorCodeHandler;
  const originalFrontUrl = process.env.FRONT_URL;

  beforeEach(() => {
    process.env.FRONT_URL = 'https://app.example.com';
    mailer = { send: vi.fn().mockResolvedValue({}) };
    handler = new UserTwoFactorCodeHandler(mailer as unknown as MailerPort);
  });

  afterEach(() => {
    if (originalFrontUrl === undefined) delete process.env.FRONT_URL;
    else process.env.FRONT_URL = originalFrontUrl;
  });

  const send = async (firstName = 'Jane') => {
    await handler.handle({
      userId: 'u1',
      email: 'jane@example.com',
      firstName,
      otp: '042817',
      expiresAt: '2026-01-01T00:05:00.000Z',
    });
    return mailer.send.mock.calls[0]![0] as {
      to: { email: string; name: string };
      subject: string;
      html: string;
    };
  };

  it('handles USER_TWO_FACTOR_CODE', () => {
    expect(handler.type).toBe(OutboxEventType.USER_TWO_FACTOR_CODE);
  });

  it('mails the code (leading zero kept), valid 5 minutes, without any link to click', async () => {
    const args = await send();

    expect(args.to).toEqual({ email: 'jane@example.com', name: 'Jane' });
    expect(args.subject).toBe('Votre code de connexion');
    expect(args.html).toContain('042817');
    expect(args.html).toContain('5 minutes');
    expect(args.html).not.toContain('href=');
    expect(args.html).toContain('<title>Votre code de connexion</title>');
    expect(args.html).toContain('Quelqu&#39;un connaît votre mot de passe');
    expect(args.html).toContain('https://app.example.com/forgot-password');
  });

  it('escapes the first name', async () => {
    const args = await send('<b>Jane</b>');
    expect(args.html).toContain('&lt;b&gt;Jane&lt;/b&gt;');
    expect(args.html).not.toContain('<b>Jane</b>');
  });

  it('escapes ampersands and quotes in the first name', async () => {
    const args = await send(`Tom & "Jerry" O'Neil`);
    expect(args.html).toContain('Tom &amp; &quot;Jerry&quot; O&#39;Neil');
  });
});
