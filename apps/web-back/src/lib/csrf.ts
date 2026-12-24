import { randomBytes } from 'node:crypto';
import { doubleCsrf } from 'csrf-csrf';
import type { Request, Response } from 'express';

/**
 * Identifiant aléatoire propre au navigateur, auquel chaque jeton CSRF est lié
 * (HMAC calculé par csrf-csrf avec cet identifiant) : un jeton obtenu dans un
 * navigateur est refusé s'il est présenté avec l'identifiant d'un autre.
 * HttpOnly (le front n'a pas à le lire), préfixe `__Host-` comme le cookie du
 * jeton, durée de vie du navigateur.
 */
export const CSRF_SESSION_COOKIE = '__Host-csrf-id';
const CSRF_SESSION_PATTERN = /^[0-9a-f]{64}$/;

function readCsrfSessionId(req: Request): string | undefined {
  const value: unknown = req.cookies?.[CSRF_SESSION_COOKIE];
  return typeof value === 'string' && CSRF_SESSION_PATTERN.test(value)
    ? value
    : undefined;
}

/**
 * Renvoie l'identifiant CSRF du navigateur, en posant le cookie s'il est
 * absent ou mal formé. L'identifiant est aussi écrit dans `req.cookies` pour
 * que le jeton généré dans la même requête y soit lié.
 */
export function ensureCsrfSessionId(req: Request, res: Response): string {
  const existing = readCsrfSessionId(req);
  if (existing) return existing;

  const id = randomBytes(32).toString('hex');
  res.cookie(CSRF_SESSION_COOKIE, id, {
    httpOnly: true,
    sameSite: 'lax',
    secure: true,
    path: '/',
  });
  req.cookies = { ...req.cookies, [CSRF_SESSION_COOKIE]: id };
  return id;
}

const { generateCsrfToken, doubleCsrfProtection } = doubleCsrf({
  getSecret: () => process.env.COOKIE_SECRET!,

  // Sans identifiant valide (cookie absent ou falsifié), aucune requête
  // mutante ne passe : le jeton a été lié à un autre identifiant.
  // Stryker disable next-line StringLiteral: toute valeur fixe convient : sans identifiant valide, aucun jeton émis pour un navigateur ne correspond
  getSessionIdentifier: (req: Request) => readCsrfSessionId(req) ?? '',

  // Préfixe `__Host-` : le navigateur refuse tout cookie de ce nom qui ne soit
  // pas Secure, Path=/ et sans attribut Domain. Empêche un sous-domaine frère
  // compromis de poser un faux cookie CSRF pour le domaine parent ("cookie
  // tossing"), ce qui contournerait le double-submit.
  cookieName: '__Host-token',

  cookieOptions: {
    httpOnly: false,
    sameSite: 'lax',
    secure: true,
    path: '/',
    // Volontairement PAS de `domain` (même si COOKIE_DOMAIN est défini pour les
    // cookies de session) : `__Host-` l'interdit, et le CSRF n'a pas besoin d'être
    // partagé — le front appelle l'API en same-origin (`/api`).
  },
});

export { generateCsrfToken, doubleCsrfProtection };
