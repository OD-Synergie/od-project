/**
 * Liste unique des mots désignant un champ sensible dans un log ou un
 * message d'erreur — source unique pour `apps/{web-back,mobile-back}`
 * (logger.ts + global-exception.filter.ts).
 *
 * Utilisée en substring-match (pas d'ancrage strict) : `token` matche aussi
 * `accessToken`, `refreshToken`, `tokenHash`, `resetPasswordToken`, etc. —
 * ne pas lister les variantes composées séparément.
 */
export const SENSITIVE_FIELD_WORDS = [
  'password',
  'token',
  'secret',
  'apiKey',
  'authorization',
  'cookie',
  'otp',
] as const;
