import { createEnvValidator } from '@od-project/nest-common';

/** Valide l'environnement au démarrage. */
export const validateEnv = createEnvValidator({
  strongSecrets: ['JWT_SECRET'],
});
