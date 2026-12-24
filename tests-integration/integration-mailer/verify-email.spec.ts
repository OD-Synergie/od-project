import { describe, it, expect } from 'vitest';
import { BrevoMailer } from '@od-project/nest-mailer';

/**
 * Suite d'envoi réel via l'API Brevo.
 *
 * Lancée manuellement, en dehors de `pnpm test` et de la CI :
 *   pnpm test:mailer:real                       # tous les cas
 *   pnpm test:mailer:real -- -t "verify"        # un cas précis
 *
 * Skippe automatiquement si les variables d'env ne sont pas définies dans
 * `tests-integration/integration-mailer/.env.local` (cf. README de ce dossier).
 *
 * Chaque test envoie un VRAI mail. La vérification de réception se fait
 * manuellement : consulter l'inbox de `MAIL_TEST_RECIPIENT` après l'exécution.
 */

const apiKey = process.env.BREVO_API_KEY_TEST;
const fromEmail = process.env.BREVO_FROM_EMAIL_TEST;
const fromName = process.env.BREVO_FROM_NAME_TEST;
const recipient = process.env.MAIL_TEST_RECIPIENT;

const allConfigured = Boolean(apiKey && fromEmail && fromName && recipient);

describe.skipIf(!allConfigured)('Brevo — envoi réel', () => {
  it('verify-email : envoie le mail avec le code de vérification de compte', async () => {
    const mailer = new BrevoMailer({
      apiKey: apiKey!,
      fromEmail: fromEmail!,
      fromName: fromName!,
    });

    const code = '042917'; // faux code (le zéro initial doit rester visible)
    const result = await mailer.send({
      to: { email: recipient!, name: 'Test User' },
      subject: '[TEST] Votre code de vérification',
      html: buildVerifyEmailHtml('Test User', code),
    });

    expect(result.messageId).toBeTruthy();
    console.log(
      `\n📧 Envoyé à ${recipient} — messageId: ${result.messageId}\n   Vérifie la réception dans ta boîte (peut prendre quelques secondes).\n`,
    );
  });

  it('mail texte minimal : valide le contrat Brevo avec un payload minimal', async () => {
    const mailer = new BrevoMailer({
      apiKey: apiKey!,
      fromEmail: fromEmail!,
      fromName: fromName!,
    });

    const result = await mailer.send({
      to: { email: recipient! },
      subject: '[TEST] Mail minimal',
      html: '<p>Test minimal. Reçu : ' + new Date().toISOString() + '</p>',
    });

    expect(result.messageId).toBeTruthy();
    console.log(
      `\n📧 Envoyé à ${recipient} — messageId: ${result.messageId}\n`,
    );
  });
});

if (!allConfigured) {
  // Affiché en clair pour que l'utilisateur sache pourquoi rien ne s'est lancé.
  console.log(
    '\n⚠️  Suite Brevo réelle skippée — env vars manquantes.\n' +
      '   Voir tests-integration/integration-mailer/README.md pour la config.\n',
  );
}

function buildVerifyEmailHtml(firstName: string, code: string): string {
  return `<!DOCTYPE html>
<html lang="fr">
  <head>
    <meta charset="utf-8" />
    <title>Votre code de vérification</title>
  </head>
  <body style="margin:0;padding:0;background:#f5f5f5;font-family:Arial,sans-serif;color:#222;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f5f5f5;padding:32px 0;">
      <tr>
        <td align="center">
          <table role="presentation" width="560" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:8px;padding:32px;">
            <tr>
              <td>
                <h1 style="margin:0 0 16px 0;font-size:22px;color:#222;">Bienvenue ${firstName} 👋</h1>
                <p style="margin:0 0 16px 0;font-size:15px;line-height:1.5;color:#444;">
                  Test d'intégration mailer. Voici votre code de vérification (faux code, valable 5 minutes) :
                </p>
                <p style="margin:24px 0;text-align:center;font-size:32px;font-weight:700;letter-spacing:6px;">
                  ${code}
                </p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}
