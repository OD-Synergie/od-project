/** Événements outbox qui portent un code à 6 chiffres envoyé par mail. */
export const CODE_EVENT_TYPES = [
  'USER_TWO_FACTOR_CODE',
  'USER_EMAIL_VERIFICATION_CODE',
  'USER_LOGIN_RECOVERY_CODE',
  'USER_PASSWORD_RESET_CODE',
  'USER_ADMIN_INVITATION',
] as const;

export interface CodeEvent {
  eventType: string;
  createdAt: Date;
  payload: unknown;
}

export interface FoundCode {
  eventType: string;
  createdAt: Date;
  code: string;
}

/**
 * Le code le plus récent envoyé à `email` parmi `events` (triés du plus
 * récent au plus ancien). `decode` déchiffre le payload si le back l'a
 * chiffré. Le code est dans `otp` ou `code` selon le package émetteur.
 */
export function findLatestCode(
  events: CodeEvent[],
  email: string,
  decode: (payload: unknown) => unknown,
): FoundCode | null {
  const target = email.trim().toLowerCase();
  for (const event of events) {
    const payload = decode(event.payload) as {
      email?: unknown;
      otp?: unknown;
      code?: unknown;
    } | null;
    const recipient =
      typeof payload?.email === 'string' ? payload.email.toLowerCase() : '';
    const code = payload?.otp ?? payload?.code;
    if (
      recipient === target &&
      typeof code === 'string' &&
      /^\d{6}$/.test(code)
    ) {
      return { eventType: event.eventType, createdAt: event.createdAt, code };
    }
  }
  return null;
}
