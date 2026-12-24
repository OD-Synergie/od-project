import type { Encryption } from '@od-project/encryption';

/**
 * Codec du payload outbox.
 *
 * Quand le chiffrement est actif, le payload est stocké sous forme d'enveloppe
 * `{ userId?, __enc }` : `__enc` contient le JSON complet chiffré en AES-GCM,
 * `userId` (UUID, non sensible) reste en clair pour que
 * `OutboxService.deletePendingByUserId` puisse continuer à filtrer en SQL.
 *
 * Le décodage tolère un payload non enveloppé (ligne écrite en clair avant
 * l'activation du chiffrement, ou chiffrement désactivé en dev).
 */
export interface OutboxPayloadCodec {
  encode(payload: unknown): unknown;
  decode(stored: unknown): unknown;
}

// Stryker disable next-line StringLiteral: jeton d'injection, seule sa cohérence compte (équivalent)
export const OUTBOX_PAYLOAD_CODEC = 'OUTBOX_PAYLOAD_CODEC';

interface Envelope {
  userId?: string;
  __enc: string;
}

function isEnvelope(value: unknown): value is Envelope {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as { __enc?: unknown }).__enc === 'string'
  );
}

export function createOutboxPayloadCodec(
  encryption: Encryption,
  enabled: boolean,
): OutboxPayloadCodec {
  return {
    encode(payload) {
      if (!enabled) return payload;
      const userId = (payload as { userId?: unknown } | null)?.userId;
      const envelope: Envelope = {
        __enc: encryption.encrypt(JSON.stringify(payload)),
      };
      if (typeof userId === 'string') envelope.userId = userId;
      return envelope;
    },
    decode(stored) {
      if (!isEnvelope(stored)) return stored;
      return JSON.parse(encryption.decrypt(stored.__enc));
    },
  };
}
