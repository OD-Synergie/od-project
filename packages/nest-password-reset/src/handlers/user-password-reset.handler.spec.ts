import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { MailerPort } from '@od-project/nest-mailer';
import { UserPasswordResetHandler } from './user-password-reset.handler';

describe('UserPasswordResetHandler', () => {
  let mailer: { send: ReturnType<typeof vi.fn> };
  let handler: UserPasswordResetHandler;
  const originalFrontUrl = process.env.FRONT_URL;

  beforeEach(() => {
    mailer = { send: vi.fn().mockResolvedValue({}) };
    handler = new UserPasswordResetHandler(mailer as unknown as MailerPort);
  });

  afterEach(() => {
    if (originalFrontUrl === undefined) delete process.env.FRONT_URL;
    else process.env.FRONT_URL = originalFrontUrl;
  });

  it('sends a mail whose HTML contains the URL ${FRONT_URL}/reset-password#token=<token> (fragment: never sent to the server)', async () => {
    process.env.FRONT_URL = 'https://app.example.com';

    await handler.handle({
      userId: 'user-1',
      email: 'jane@example.com',
      firstName: 'Jane',
      token: 'abc123def456',
      expiresAt: '2026-01-01T00:05:00.000Z',
    });

    expect(mailer.send).toHaveBeenCalledTimes(1);
    const args = mailer.send.mock.calls[0]![0] as {
      to: { email: string; name: string };
      subject: string;
      html: string;
    };

    expect(args.to).toEqual({ email: 'jane@example.com', name: 'Jane' });
    expect(args.subject).toBe('Réinitialisez votre mot de passe');
    expect(args.html).toContain(
      'https://app.example.com/reset-password#token=abc123def456',
    );
    expect(args.html).not.toContain('?token=');
    // Le lien doit apparaître à la fois dans le href du bouton ET dans le
    // fallback texte (deux occurrences).
    const occurrences = args.html.match(
      /https:\/\/app\.example\.com\/reset-password#token=abc123def456/g,
    );
    expect(occurrences).not.toBeNull();
    expect(occurrences!.length).toBe(2);
  });

  it('URL-encodes the special characters of the token', async () => {
    process.env.FRONT_URL = 'https://app.example.com';

    await handler.handle({
      userId: 'user-1',
      email: 'jane@example.com',
      firstName: 'Jane',
      token: 'a b/c+d=e',
      expiresAt: '2026-01-01T00:05:00.000Z',
    });

    const html = mailer.send.mock.calls[0]![0].html as string;
    expect(html).toContain(
      'https://app.example.com/reset-password#token=a%20b%2Fc%2Bd%3De',
    );
  });

  it('escapes the firstName HTML special characters (anti-injection)', async () => {
    process.env.FRONT_URL = 'https://app.example.com';

    await handler.handle({
      userId: 'user-1',
      email: 'mallory@example.com',
      firstName: `Tom & <Jerry> "Spike" 'Tyke'`,
      token: 'tok',
      expiresAt: '2026-01-01T00:05:00.000Z',
    });

    const html = mailer.send.mock.calls[0]![0].html as string;
    // firstName est interpolé dans le HTML : chaque caractère dangereux doit
    // apparaître sous forme d'entité, et la forme brute ne doit pas fuiter.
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
      token: 'tok',
      expiresAt: '2026-01-01T00:05:00.000Z',
    });

    const args = mailer.send.mock.calls[0]![0];
    expect(args.to).toEqual({ email: 'pierre@example.com', name: 'Pierre' });
    expect(args.html).toContain('Bonjour Pierre');
  });

  it('explains the link sent instead of a code once the quota is reached', async () => {
    process.env.FRONT_URL = 'https://app.example.com';

    await handler.handle({
      userId: 'user-1',
      email: 'pierre@example.com',
      firstName: 'Pierre',
      token: 'tok',
      expiresAt: '2026-01-01T00:05:00.000Z',
      reason: 'code-quota',
    });

    const { html } = mailer.send.mock.calls[0]![0];
    expect(html).toContain('Trop de codes ont été demandés');
    expect(html).toContain('débloque aussi votre compte');
    expect(html).not.toContain('Vous avez demandé la réinitialisation');
  });

  it('keeps the usual text for a request of the account holder', async () => {
    process.env.FRONT_URL = 'https://app.example.com';

    await handler.handle({
      userId: 'user-1',
      email: 'pierre@example.com',
      firstName: 'Pierre',
      token: 'tok',
      expiresAt: '2026-01-01T00:05:00.000Z',
    });

    const { html } = mailer.send.mock.calls[0]![0];
    expect(html).toContain('Vous avez demandé la réinitialisation');
    expect(html).not.toContain('Trop de codes');
    expect(html).toContain('<title>Réinitialisez votre mot de passe</title>');
    expect(html).toContain('>Réinitialiser mon mot de passe</a>');
    expect(html).toContain('copiez ce lien dans votre navigateur :');
    expect(html).toContain('votre mot de passe ne sera pas modifié');
  });
});
