/**
 * Limites de rate-limiting (req / 60s par IP, via @nestjs/throttler).
 * En production, les défauts sécurisés sont appliqués en dur — les env vars
 * sont ignorées pour empêcher qu'un .env mal copié n'ouvre la porte au brute force.
 */

const PROD_DEFAULTS = {
  THROTTLE_GLOBAL_LIMIT: 100,
  THROTTLE_AUTH_LIMIT: 5,
  THROTTLE_REFRESH_LIMIT: 3,
  THROTTLE_CSRF_LIMIT: 30,
} as const;

type ThrottleVar = keyof typeof PROD_DEFAULTS;

export function throttleLimit(name: ThrottleVar): number {
  if (process.env.NODE_ENV === 'production') {
    return PROD_DEFAULTS[name];
  }
  return parseInt(process.env[name] ?? String(PROD_DEFAULTS[name]), 10);
}
