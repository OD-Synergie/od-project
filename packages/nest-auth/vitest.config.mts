import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: ['src/**/*.spec.ts'],
    // Clés de test publiques : `@od-project/nest-users` les exige à l'import.
    env: {
      BLIND_INDEX_KEY: 'a'.repeat(64),
      ENABLE_DATA_ENCRYPTION: 'false',
      ENCRYPTION_KEY: 'b'.repeat(64),
      LOGIN_RECOVERY_THRESHOLD: '3',
    },
  },
});
