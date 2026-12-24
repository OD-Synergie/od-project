const SECOND = 1000;
const DAY = 24 * 60 * 60 * SECOND;

const UNIT_MS: Record<string, number> = {
  s: SECOND,
  m: 60 * SECOND,
  h: 60 * 60 * SECOND,
  d: DAY,
  w: 7 * DAY,
  y: 365 * DAY,
};

const DEFAULT_ACCESS_TOKEN_EXPIRATION = '15m';
const DEFAULT_REFRESH_TOKEN_EXPIRATION = '7d';

/** Durée d'un jeton : au moins une seconde (`exp` est en secondes). */
export function parseDuration(value: string): number {
  const match = /^(\d+)([smhdwy])$/.exec(value);
  const duration = match ? Number(match[1]) * UNIT_MS[match[2]] : 0;
  if (duration === 0) throw new Error(`Invalid duration: ${value}`);
  return duration;
}

/**
 * Durées de vie des jetons, en millisecondes. Source unique : le JWT, la ligne
 * en base et les cookies l'utilisent tous, ils expirent donc ensemble.
 */
export function tokenLifetimes(): { accessMs: number; refreshMs: number } {
  return {
    accessMs: parseDuration(
      process.env.ACCESS_TOKEN_EXPIRATION ?? DEFAULT_ACCESS_TOKEN_EXPIRATION,
    ),
    refreshMs: parseDuration(
      process.env.REFRESH_TOKEN_EXPIRATION ?? DEFAULT_REFRESH_TOKEN_EXPIRATION,
    ),
  };
}
