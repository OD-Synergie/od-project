import { z } from 'zod';
import { assertStrongKey, parsePreviousKeys } from '@od-project/encryption';

function isStrongKey(key: string | undefined): boolean {
  try {
    assertStrongKey(key ?? '', 'key');
    return true;
  } catch {
    return false;
  }
}

/** Origine du front en dev/test quand `FRONT_URL` n'est pas définie (jamais en production). */
const DEFAULT_FRONT_URL = 'https://mondomain.localhost';

function isValidPreviousKeys(raw: string | undefined): boolean {
  try {
    return Object.values(parsePreviousKeys(raw)).every((hex) =>
      /^[0-9a-fA-F]{64}$/.test(hex),
    );
  } catch {
    return false;
  }
}

type EnvShape = Record<string, z.ZodType<string | undefined>>;

/** Variables communes aux deux backs, et celles propres à l'app (`extra`). */
const buildSchema = (extra: EnvShape, strongSecrets: string[]) =>
  z
    .object({
      ...extra,
      NODE_ENV: z
        .enum(['development', 'production', 'test'])
        .default('development'),
      PORT: z.string().regex(/^\d+$/, 'PORT must be a number').default('3000'),

      DATABASE_URL: z
        .string()
        .regex(
          /^postgresql:\/\//,
          'DATABASE_URL must start with postgresql://',
        ),

      JWT_SECRET: z
        .string()
        .min(32, 'JWT_SECRET must be at least 32 characters'),

      // Origine publique du front web : CORS de web-back et liens des mails des deux backs
      // (réinitialisation, récupération, nouvelle connexion). OBLIGATOIRE en production (cf. refine ci-dessous) ;
      // défaut de dev appliqué en fin de schéma, APRÈS cette vérification (un `.default()` ici
      // masquerait l'absence de la variable).
      FRONT_URL: z.string().optional(),

      ENABLE_DATA_ENCRYPTION: z.enum(['true', 'false']).default('false'),
      ENCRYPTION_KEY: z.string().optional(),
      // Rotation : version de la clé courante + anciennes clés ("1:hex,2:hex"),
      // gardées seulement pour déchiffrer pendant la migration des données.
      ENCRYPTION_KEY_VERSION: z
        .string()
        .regex(
          /^[1-9]\d*$/,
          'ENCRYPTION_KEY_VERSION must be a positive integer',
        )
        .optional(),
      ENCRYPTION_PREVIOUS_KEYS: z.string().optional(),
      // Durée de conservation du journal d'audit, en jours (défaut : 365).
      AUDIT_RETENTION_DAYS: z
        .string()
        .regex(/^[1-9]\d*$/, 'AUDIT_RETENTION_DAYS must be a positive integer')
        .optional(),
      // Clé dédiée aux blind index (emailHash, index d'IP), indépendante de
      // ENCRYPTION_KEY pour que la rotation du chiffrement ne casse pas les
      // index. Toujours requise : emailHash est calculé même en mode clair.
      BLIND_INDEX_KEY: z
        .string()
        .regex(
          /^[0-9a-fA-F]{64}$/,
          'BLIND_INDEX_KEY must be 64 hexadecimal characters (32 bytes)',
        ),

      // Nombre d'échecs de mot de passe avant bascule sur la récupération par
      // code email (cf. packages/nest-login-recovery) : le compte passe
      // `isBlocked = true`, le mot de passe n'est plus vérifié, seul un code
      // reçu par mail permet de se reconnecter. Pas de blocage définitif levé
      // par un admin seul : un blocage par simple comptage est exploitable en
      // DoS (un attaquant sans accès à la boîte mail peut le déclencher juste
      // en échouant), d'où le code emailé comme voie de déblocage self-service.
      // Au moins 1 : à 0, aucun mot de passe ne serait plus vérifié et tous les
      // comptes passeraient en récupération dès la première tentative.
      LOGIN_RECOVERY_THRESHOLD: z
        .string()
        .regex(/^[1-9]\d*$/, 'LOGIN_RECOVERY_THRESHOLD must be at least 1')
        .default('3'),
      // Second facteur : durée pendant laquelle un appareil reste dispensé de
      // code après un code réussi, en heures (défauts : 18 pour un utilisateur,
      // 9 pour un administrateur).
      TWO_FACTOR_TRUST_HOURS: z
        .string()
        .regex(
          /^[1-9]\d*$/,
          'TWO_FACTOR_TRUST_HOURS must be a positive integer',
        )
        .optional(),
      TWO_FACTOR_ADMIN_TRUST_HOURS: z
        .string()
        .regex(
          /^[1-9]\d*$/,
          'TWO_FACTOR_ADMIN_TRUST_HOURS must be a positive integer',
        )
        .optional(),
      // Nom affiché par l'application d'authentification (TOTP) à côté du
      // compte (défaut : OD Project).
      TOTP_ISSUER: z.string().min(1).max(64).optional(),

      THROTTLE_GLOBAL_LIMIT: z.string().regex(/^\d+$/).optional(),
      THROTTLE_AUTH_LIMIT: z.string().regex(/^\d+$/).optional(),
      THROTTLE_REFRESH_LIMIT: z.string().regex(/^\d+$/).optional(),

      // Mailer (Brevo) — utilisés par MailerModule.forRoot dans AppModule.
      // En env test, MAILER_ADAPTER=in-memory permet de bypass Brevo (pas d'appel
      // réseau). En dev/staging/prod, l'adapter brevo est utilisé et BREVO_*
      // deviennent obligatoires.
      MAILER_ADAPTER: z.enum(['brevo', 'in-memory']).default('brevo'),
      BREVO_API_KEY: z.string().optional(),
      BREVO_FROM_EMAIL: z.email().optional(),
      BREVO_FROM_NAME: z.string().optional(),

      ACCESS_TOKEN_EXPIRATION: z
        .string()
        .regex(/^[1-9]\d*[smhdwy]$/, 'Format attendu: 15m, 1h, 7d, etc.')
        .optional(),
      REFRESH_TOKEN_EXPIRATION: z
        .string()
        .regex(/^[1-9]\d*[smhdwy]$/, 'Format attendu: 15m, 1h, 7d, etc.')
        .optional(),
      LOG_LEVEL: z.string().optional(),
    })
    .refine(
      (env) =>
        env.ENABLE_DATA_ENCRYPTION !== 'true' ||
        (env.ENCRYPTION_KEY !== undefined &&
          /^[0-9a-fA-F]{64}$/.test(env.ENCRYPTION_KEY)),
      {
        message:
          'ENCRYPTION_KEY must be 64 hexadecimal characters (32 bytes) when ENABLE_DATA_ENCRYPTION=true',
        path: ['ENCRYPTION_KEY'],
      },
    )
    .refine((env) => env.BLIND_INDEX_KEY !== env.ENCRYPTION_KEY, {
      message: 'BLIND_INDEX_KEY must differ from ENCRYPTION_KEY',
      path: ['BLIND_INDEX_KEY'],
    })
    .refine((env) => isValidPreviousKeys(env.ENCRYPTION_PREVIOUS_KEYS), {
      message:
        'ENCRYPTION_PREVIOUS_KEYS must be a comma-separated list of "version:64-hex-key"',
      path: ['ENCRYPTION_PREVIOUS_KEYS'],
    })
    .refine(
      (env) =>
        env.NODE_ENV !== 'production' ||
        (isStrongKey(env.ENCRYPTION_KEY) && isStrongKey(env.BLIND_INDEX_KEY)),
      {
        message:
          'ENCRYPTION_KEY and BLIND_INDEX_KEY must be random (generate with `openssl rand -hex 32`) in production',
        path: ['ENCRYPTION_KEY'],
      },
    )
    .refine(
      (env) =>
        env.NODE_ENV !== 'production' || env.ENABLE_DATA_ENCRYPTION === 'true',
      {
        message: 'ENABLE_DATA_ENCRYPTION must be true when NODE_ENV=production',
        path: ['ENABLE_DATA_ENCRYPTION'],
      },
    )
    .refine(
      // `in-memory` ne sert qu'aux tests : en production, les codes (second
      // facteur, récupération, vérification) seraient perdus en silence.
      (env) => env.NODE_ENV !== 'production' || env.MAILER_ADAPTER === 'brevo',
      {
        message: 'MAILER_ADAPTER must be brevo when NODE_ENV=production',
        path: ['MAILER_ADAPTER'],
      },
    )
    .refine(
      (env) =>
        env.MAILER_ADAPTER !== 'brevo' ||
        (env.BREVO_API_KEY && env.BREVO_FROM_EMAIL && env.BREVO_FROM_NAME),
      {
        message:
          'BREVO_API_KEY, BREVO_FROM_EMAIL and BREVO_FROM_NAME are required when MAILER_ADAPTER=brevo',
        path: ['BREVO_API_KEY'],
      },
    )
    .refine(
      (env) => env.NODE_ENV !== 'production' || env.FRONT_URL !== undefined,
      {
        message:
          'FRONT_URL is required in production (public origin of the web front, used in CORS and in mail links)',
        path: ['FRONT_URL'],
      },
    )
    .superRefine((env, ctx) => {
      if (env.NODE_ENV !== 'production') return;
      const values = env as Record<string, string | undefined>;
      for (const name of strongSecrets) {
        if (isStrongKey(values[name])) continue;
        ctx.addIssue({
          code: 'custom',
          path: [name],
          message: `${name} must be 64 random hexadecimal characters (\`openssl rand -hex 32\`) in production`,
        });
      }
    })
    .transform((env) => ({
      ...env,
      FRONT_URL: env.FRONT_URL ?? DEFAULT_FRONT_URL,
    }));

/**
 * Construit le `validateEnv()` d'une app, à appeler au démarrage avant tout le
 * reste : une variable invalide arrête le processus avec la liste des erreurs.
 *
 * - `extra` : variables propres à l'app ;
 * - `strongSecrets` : secrets qui doivent être aléatoires en production.
 *
 * Les valeurs par défaut du schéma sont recopiées dans `process.env` : le reste
 * du code les lit sans les redéfinir.
 */
export function createEnvValidator(options: {
  extra?: EnvShape;
  strongSecrets: string[];
}): () => void {
  const schema = buildSchema(options.extra ?? {}, options.strongSecrets);
  return () => {
    const result = schema.safeParse(process.env);
    if (!result.success) {
      const messages = result.error.issues.map(
        (issue) => `  - ${issue.path.join('.')}: ${issue.message}`,
      );
      console.error('❌ Invalid environment variables:');
      console.error(messages.join('\n'));
      process.exit(1);
    }
    Object.assign(process.env, result.data);
  };
}
