import { randomBytes } from 'node:crypto';
import type { Request, Response } from 'express';
import type { AuditContext } from '@od-project/nest-auth';

const DEVICE_COOKIE = '__device';
const DEVICE_ID_PATTERN = /^[0-9a-f]{64}$/;
const DEVICE_COOKIE_MAX_AGE_MS = 1000 * 60 * 60 * 24 * 365 * 2;

/** Identifiant d'appareil du cookie `__device`, s'il est bien formé. */
export function readDeviceId(req: Request): string | undefined {
  const value: unknown = req.cookies?.[DEVICE_COOKIE];
  return typeof value === 'string' && DEVICE_ID_PATTERN.test(value)
    ? value
    : undefined;
}

/**
 * Renvoie l'identifiant d'appareil du client, en posant le cookie `__device`
 * (HttpOnly, 2 ans) s'il n'existe pas encore. Jeton aléatoire opaque, utilisé
 * uniquement pour reconnaître un appareil habituel dans le journal d'audit :
 * falsifiable par le client, donc jamais une preuve d'identité.
 */
export function ensureDeviceId(req: Request, res: Response): string {
  const existing = readDeviceId(req);
  if (existing) return existing;
  const deviceId = randomBytes(32).toString('hex');
  res.cookie(DEVICE_COOKIE, deviceId, {
    httpOnly: true,
    sameSite: 'lax',
    secure: true,
    path: '/',
    domain: process.env.COOKIE_DOMAIN ?? undefined,
    maxAge: DEVICE_COOKIE_MAX_AGE_MS,
  });
  return deviceId;
}

/** IP et appareil de la requête, pour `AuditService.record`. */
export function auditContext(req: Request): AuditContext {
  return { ip: req.ip, deviceId: readDeviceId(req) };
}
