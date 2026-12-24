import { z } from 'zod';
import { createEnvValidator } from '@od-project/nest-common';

/** Valide l'environnement au démarrage : variables communes et cookies du web. */
export const validateEnv = createEnvValidator({
  extra: {
    COOKIE_SECRET: z
      .string()
      .min(32, 'COOKIE_SECRET must be at least 32 characters'),
    COOKIE_DOMAIN: z.string().optional(),
    THROTTLE_CSRF_LIMIT: z.string().regex(/^\d+$/).optional(),
  },
  strongSecrets: ['JWT_SECRET', 'COOKIE_SECRET'],
});
