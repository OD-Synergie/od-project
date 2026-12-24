/**
 * Gabarit commun des mails techniques (codes, liens, alertes de sécurité).
 *
 * Compatibilité avec les clients mail (Outlook compris) : tables et styles
 * inline, ni flex/grid ni feuille de style externe.
 *
 * Chaque bloc échappe lui-même le texte reçu : un handler passe des valeurs
 * brutes et n'écrit jamais de HTML. Le type `EmailBlock` interdit de passer
 * une simple chaîne à la place d'un bloc.
 */
export interface EmailBlock {
  readonly html: string;
}

const block = (html: string): EmailBlock => ({ html });

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Paragraphe principal. */
export function paragraph(text: string): EmailBlock {
  return block(
    `<p style="margin:0 0 16px 0;font-size:15px;line-height:1.5;color:#444;">${escapeHtml(text)}</p>`,
  );
}

/** Précision secondaire, en plus petit. */
export function note(text: string): EmailBlock {
  return block(
    `<p style="margin:0 0 8px 0;font-size:13px;color:#666;">${escapeHtml(text)}</p>`,
  );
}

/** Mention de bas de mail (« vous n'êtes pas à l'origine de… »). */
export function footnote(text: string): EmailBlock {
  return block(
    `<p style="margin:0;font-size:12px;color:#999;">${escapeHtml(text)}</p>`,
  );
}

/** Code à saisir, mis en évidence. */
export function code(value: string): EmailBlock {
  return block(
    `<p style="margin:24px 0;text-align:center;"><span style="display:inline-block;padding:16px 32px;background:#111;color:#fff;border-radius:6px;font-weight:700;font-size:28px;letter-spacing:4px;">${escapeHtml(value)}</span></p>`,
  );
}

/** Bouton qui ouvre `url`. */
export function button(label: string, url: string): EmailBlock {
  return block(
    `<p style="margin:24px 0;text-align:center;"><a href="${escapeHtml(url)}" style="display:inline-block;padding:12px 24px;background:#111;color:#fff;text-decoration:none;border-radius:6px;font-weight:600;">${escapeHtml(label)}</a></p>`,
  );
}

/** Adresse affichée en toutes lettres, à recopier (pas de lien cliquable). */
export function plainUrl(url: string): EmailBlock {
  return block(
    `<p style="margin:0;font-size:12px;color:#888;word-break:break-all;">${escapeHtml(url)}</p>`,
  );
}

/** Lignes « libellé : valeur ». */
export function details(rows: Array<[label: string, value: string]>) {
  const lines = rows.map(
    ([label, value]) =>
      `<tr><td style="padding:2px 16px 2px 0;color:#666;">${escapeHtml(label)}</td><td>${escapeHtml(value)}</td></tr>`,
  );
  return block(
    `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 16px 0;font-size:14px;color:#222;">${lines.join('')}</table>`,
  );
}

export function divider(): EmailBlock {
  return block(
    '<hr style="border:none;border-top:1px solid #eee;margin:24px 0;" />',
  );
}

/** Assemble le document HTML complet du mail. */
export function renderEmail(args: {
  title: string;
  heading: string;
  blocks: EmailBlock[];
}): string {
  return `<!DOCTYPE html>
<html lang="fr">
  <head>
    <meta charset="utf-8" />
    <title>${escapeHtml(args.title)}</title>
  </head>
  <body style="margin:0;padding:0;background:#f5f5f5;font-family:Arial,sans-serif;color:#222;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f5f5f5;padding:32px 0;">
      <tr>
        <td align="center">
          <table role="presentation" width="560" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:8px;padding:32px;">
            <tr>
              <td>
                <h1 style="margin:0 0 16px 0;font-size:22px;color:#222;">${escapeHtml(args.heading)}</h1>
                ${args.blocks.map((b) => b.html).join('\n                ')}
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

/** Date lisible dans un mail, à l'heure de Paris. */
export function formatMailDate(iso: string): string {
  return `${new Date(iso).toLocaleString('fr-FR', { timeZone: 'Europe/Paris' })} (heure de Paris)`;
}
