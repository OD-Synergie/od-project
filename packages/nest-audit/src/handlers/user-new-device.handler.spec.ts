import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { UserNewDeviceHandler } from './user-new-device.handler';
import type { UserNewDeviceLoginPayload } from '../audit.types';

const payload = (
  extra: Partial<UserNewDeviceLoginPayload> = {},
): UserNewDeviceLoginPayload => ({
  userId: 'u1',
  email: 'bob@example.com',
  firstName: 'Bob',
  ip: '203.0.113.7',
  occurredAt: '2026-10-31T11:30:00.000Z',
  source: 'web',
  ...extra,
});

describe('UserNewDeviceHandler', () => {
  let send: ReturnType<typeof vi.fn>;
  let handler: UserNewDeviceHandler;

  beforeEach(() => {
    vi.stubEnv('FRONT_URL', 'https://app.example.com');
    send = vi.fn().mockResolvedValue(undefined);
    handler = new UserNewDeviceHandler({ send } as never);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('handles the USER_NEW_DEVICE_LOGIN event type', () => {
    expect(handler.type).toBe('USER_NEW_DEVICE_LOGIN');
  });

  it('sends the mail to the user with an explicit subject', async () => {
    await handler.handle(payload());
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        to: { email: 'bob@example.com', name: 'Bob' },
        subject: 'Nouvelle connexion à votre compte',
      }),
    );
  });

  it('shows the IP, the source, the Paris-time date and the reset link', async () => {
    // Tests en UTC (vitest.config.mts) : l'heure affichée reste celle de Paris.
    await handler.handle(payload());
    const { html } = send.mock.calls[0][0];
    expect(html).toContain('203.0.113.7');
    expect(html).toContain('le site web');
    expect(html).toContain('12:30:00');
    expect(html).toContain('heure de Paris');
    expect(html).toContain('https://app.example.com/forgot-password');
    expect(html).toContain('Bonjour Bob');
    expect(html).toContain('<title>Nouvelle connexion à votre compte</title>');
    expect(html).toContain('un appareil ou un lieu que nous ne connaissions');
    expect(html).toContain('changez votre mot de passe sans attendre :');
    for (const label of ['Date', 'Adresse IP', 'Depuis']) {
      expect(html).toContain(`>${label}</td>`);
    }
  });

  it('labels the mobile app source', async () => {
    await handler.handle(payload({ source: 'mobile' }));
    expect(send.mock.calls[0][0].html).toContain('l&#39;application mobile');
  });

  it('shows "inconnue" when there is no IP', async () => {
    await handler.handle(payload({ ip: undefined }));
    expect(send.mock.calls[0][0].html).toContain('inconnue');
  });

  it('escapes HTML in user-controlled fields', async () => {
    await handler.handle(
      payload({ firstName: '<script>x</script>', ip: '"><img src=x>' }),
    );
    const { html } = send.mock.calls[0][0];
    expect(html).not.toContain('<script>x</script>');
    expect(html).not.toContain('<img src=x>');
    expect(html).toContain('&lt;script&gt;');
  });

  it('escapes ampersands and quotes in the first name', async () => {
    await handler.handle(payload({ firstName: `Tom & "Jerry" O'Neil` }));
    const { html } = send.mock.calls[0][0];
    expect(html).toContain('Tom &amp; &quot;Jerry&quot; O&#39;Neil');
  });
});
