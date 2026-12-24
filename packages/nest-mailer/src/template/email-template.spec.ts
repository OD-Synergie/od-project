import { describe, it, expect } from 'vitest';
import {
  button,
  code,
  details,
  divider,
  escapeHtml,
  footnote,
  formatMailDate,
  note,
  paragraph,
  plainUrl,
  renderEmail,
} from './email-template';

const HOSTILE = `<b>&"'`;
const ESCAPED = '&lt;b&gt;&amp;&quot;&#39;';

describe('email template', () => {
  it('escapes every HTML special character', () => {
    expect(escapeHtml(HOSTILE)).toBe(ESCAPED);
  });

  it.each([
    ['paragraph', paragraph(HOSTILE)],
    ['note', note(HOSTILE)],
    ['footnote', footnote(HOSTILE)],
    ['code', code(HOSTILE)],
    ['plainUrl', plainUrl(HOSTILE)],
  ])('%s escapes its text', (_name, { html }) => {
    expect(html).toContain(`>${ESCAPED}<`);
    expect(html).not.toContain('<b>');
  });

  it('button escapes its label and its address', () => {
    const { html } = button(HOSTILE, 'https://x.test/?a=1&b="');
    expect(html).toContain(`>${ESCAPED}</a>`);
    expect(html).toContain('href="https://x.test/?a=1&amp;b=&quot;"');
  });

  it('details renders one escaped row per entry', () => {
    const { html } = details([
      ['Date', 'hier'],
      [HOSTILE, HOSTILE],
    ]);
    expect(html.match(/<tr>/g)).toHaveLength(2);
    expect(html).toContain('>Date</td><td>hier</td></tr><tr>');
    expect(html).toContain(`>${ESCAPED}</td><td>${ESCAPED}</td>`);
  });

  it('renderEmail assembles title, heading and blocks in order', () => {
    const html = renderEmail({
      title: HOSTILE,
      heading: `Bonjour ${HOSTILE}`,
      blocks: [paragraph('un'), divider(), footnote('deux')],
    });
    expect(html.startsWith('<!DOCTYPE html>')).toBe(true);
    expect(html).toContain(`<title>${ESCAPED}</title>`);
    expect(html).toContain(`>Bonjour ${ESCAPED}</h1>`);
    expect(html).toMatch(/>un<\/p>\s+<hr [^>]+>\s+<p [^>]+>deux<\/p>/);
  });

  it('formatMailDate gives the Paris time', () => {
    expect(formatMailDate('2026-07-01T10:00:00.000Z')).toBe(
      '01/07/2026 12:00:00 (heure de Paris)',
    );
  });
});
