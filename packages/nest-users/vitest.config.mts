import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: ['src/**/*.spec.ts'],
    // `user-encryption.adapter.ts` valide sa clé au chargement du module.
    // Défaut neutre pour les specs
    // qui n'ont pas besoin de tester le chiffrement lui-même (elles importent
    // `UserAdapter` statiquement, qui charge `UserEncryptionAdapter` en cascade).
    // `user-encryption.adapter.spec.ts` surcharge ces valeurs par test via
    // `vi.stubEnv` + import dynamique pour couvrir les autres configurations.
    env: {
      ENCRYPTION_KEY:
        '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef'.slice(
          0,
          64,
        ),
      BLIND_INDEX_KEY:
        'fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210',
      ENABLE_DATA_ENCRYPTION: 'false',
    },
  },
});
