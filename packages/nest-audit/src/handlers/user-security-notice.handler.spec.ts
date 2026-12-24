import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { UserSecurityNoticeHandler } from './user-security-notice.handler';
import {
  SecurityNoticeKind,
  type SecurityNoticeKindType,
  type UserSecurityNoticePayload,
} from '../audit.types';

const payload = (
  extra: Partial<UserSecurityNoticePayload> = {},
): UserSecurityNoticePayload => ({
  userId: 'u1',
  email: 'bob@example.com',
  firstName: 'Bob',
  kind: 'TOTP_ENABLED',
  occurredAt: '2026-10-31T11:30:00.000Z',
  source: 'web',
  ...extra,
});

describe('UserSecurityNoticeHandler', () => {
  let send: ReturnType<typeof vi.fn>;
  let handler: UserSecurityNoticeHandler;

  beforeEach(() => {
    vi.stubEnv('FRONT_URL', 'https://app.example.com');
    send = vi.fn().mockResolvedValue(undefined);
    handler = new UserSecurityNoticeHandler({ send } as never);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('handles the USER_SECURITY_NOTICE event type', () => {
    expect(handler.type).toBe('USER_SECURITY_NOTICE');
  });

  it.each([
    ['TOTP_ENABLED', "Application d'authentification activée"],
    ['TOTP_REPLACED', "Application d'authentification remplacée"],
    ['TOTP_RESET', "Application d'authentification réinitialisée"],
    ['ACCOUNT_UNBLOCKED_BY_ADMIN', 'Votre compte a été débloqué'],
    ['ADMIN_REVOKED', 'Votre accès administrateur a été révoqué'],
    ['TWO_FACTOR_DISABLED', 'Double authentification désactivée'],
    ['PASSWORD_CHANGED', 'Votre mot de passe a été modifié'],
  ] as [SecurityNoticeKindType, string][])(
    'sends a mail with its own subject for %s',
    async (kind, subject) => {
      await handler.handle(payload({ kind }));
      expect(send).toHaveBeenCalledWith(
        expect.objectContaining({
          to: { email: 'bob@example.com', name: 'Bob' },
          subject,
        }),
      );
    },
  );

  const CHANGE_PASSWORD =
    'Si ce n’est pas vous, changez votre mot de passe sans attendre';
  const CONTACT_SUPER_ADMIN =
    'Si vous ne l’avez pas demandé, prévenez sans attendre un super administrateur';

  it.each([
    [
      'TOTP_ENABLED',
      "Une application d'authentification vient d'être activée sur votre compte : elle sera demandée à chaque connexion.",
      `${CHANGE_PASSWORD}, puis prévenez un super administrateur :`,
    ],
    [
      'TOTP_REPLACED',
      "L'application d'authentification de votre compte vient d'être remplacée : l'ancienne ne fonctionne plus.",
      `${CHANGE_PASSWORD}, puis prévenez un super administrateur :`,
    ],
    [
      'TOTP_RESET',
      "L'application d'authentification de votre compte a été réinitialisée par un administrateur, et vos sessions ont été fermées. À la prochaine connexion, vous recevrez un code par mail, puis vous devrez activer une nouvelle application.",
      `${CONTACT_SUPER_ADMIN}, et changez votre mot de passe :`,
    ],
    [
      'ACCOUNT_UNBLOCKED_BY_ADMIN',
      'Votre compte, bloqué après trop de tentatives de connexion, vient d’être débloqué par un administrateur. Vous pouvez de nouveau vous connecter avec votre mot de passe.',
      `${CONTACT_SUPER_ADMIN}, et changez votre mot de passe :`,
    ],
    [
      'ADMIN_REVOKED',
      'Votre compte administrateur a été supprimé par un super administrateur. Vous ne pouvez plus vous connecter avec ce compte.',
      'Si vous pensez qu’il s’agit d’une erreur, contactez un super administrateur.',
    ],
    [
      'TWO_FACTOR_DISABLED',
      'La double authentification vient d’être désactivée sur votre compte : la connexion ne demande plus que votre mot de passe.',
      `${CHANGE_PASSWORD} :`,
    ],
    [
      'PASSWORD_CHANGED',
      'Le mot de passe de votre compte vient d’être modifié. Vos autres sessions ont été fermées.',
      'Si ce n’est pas vous, réinitialisez votre mot de passe sans attendre :',
    ],
  ] as [SecurityNoticeKindType, string, string][])(
    'explains %s and what to do if it was not the holder',
    async (kind, what, ifNotYou) => {
      await handler.handle(payload({ kind }));
      const { html } = send.mock.calls[0][0];
      const escape = (s: string) => s.replace(/'/g, '&#39;');
      expect(html).toContain(`>${escape(what)}</p>`);
      expect(html).toContain(`>${escape(ifNotYou)}</p>`);
    },
  );

  it('covers every kind', () => {
    expect(Object.keys(SecurityNoticeKind)).toHaveLength(7);
  });

  it('shows the Paris-time date, the source and the reset link', async () => {
    // Tests en UTC (vitest.config.mts) : l'heure affichée reste celle de Paris.
    await handler.handle(payload({ source: 'mobile' }));
    const { html } = send.mock.calls[0][0];
    expect(html).toContain('Bonjour Bob');
    expect(html).toContain('12:30:00');
    expect(html).toContain('heure de Paris');
    expect(html).toContain('>Date</td>');
    expect(html).toContain('>Depuis</td>');
    expect(html).toContain('l&#39;application mobile');
    expect(html).toContain('https://app.example.com/forgot-password');
  });

  it('gives no reset link to a revoked admin, whose account no longer exists', async () => {
    await handler.handle(payload({ kind: 'ADMIN_REVOKED' }));
    const { html } = send.mock.calls[0][0];
    expect(html).not.toContain('forgot-password');
    // Rien entre le dernier paragraphe et la fin de la cellule.
    expect(html).toMatch(/contactez un super administrateur\.<\/p>\n *<\/td>/);
  });

  it('escapes ampersands and quotes in the first name', async () => {
    await handler.handle(payload({ firstName: `Tom & "Jerry" O'Neil` }));
    const { html } = send.mock.calls[0][0];
    expect(html).toContain('Tom &amp; &quot;Jerry&quot; O&#39;Neil');
  });

  it('escapes the first name', async () => {
    await handler.handle(payload({ firstName: '<b>Bob</b>' }));
    const { html } = send.mock.calls[0][0];
    expect(html).toContain('&lt;b&gt;Bob&lt;/b&gt;');
    expect(html).not.toContain('<b>Bob</b>');
  });
});
