import type { Request } from 'express';
import type { AuditContext } from '@od-project/nest-auth';

const DEVICE_HEADER = 'x-device-id';
const DEVICE_ID_PATTERN = /^[A-Za-z0-9_-]{16,128}$/;

/**
 * Identifiant d'appareil envoyé par l'app dans `X-Device-Id` (jeton aléatoire
 * généré à l'installation), s'il est bien formé. Falsifiable par le client :
 * sert à reconnaître un appareil habituel, jamais de preuve d'identité.
 */
export function readDeviceId(req: Request): string | undefined {
  const value = req.headers?.[DEVICE_HEADER];
  return typeof value === 'string' && DEVICE_ID_PATTERN.test(value)
    ? value
    : undefined;
}

/** IP et appareil de la requête, pour `AuditService.record`. */
export function auditContext(req: Request): AuditContext {
  return { ip: req.ip, deviceId: readDeviceId(req) };
}
