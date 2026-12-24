# @od-project/encryption

> 🇬🇧 [English version below](#english-version)

Factory de chiffrement AES-256 sans dépendance à Nest — consommable par
n'importe quel service Node (backs, helpers E2E Playwright/Detox).

## API

```ts
import {
  createEncryption,
  encryptionOptionsFromEnv,
  type Encryption,
} from '@od-project/encryption';

// Lit ENABLE_DATA_ENCRYPTION, ENCRYPTION_KEY, ENCRYPTION_KEY_VERSION,
// ENCRYPTION_PREVIOUS_KEYS et BLIND_INDEX_KEY.
const encryption: Encryption = createEncryption(encryptionOptionsFromEnv());

encryption.encrypt(plaintext);              // AES-256-GCM, IV aléatoire, non déterministe
encryption.decrypt(encrypted);
encryption.keyVersionOf(encrypted);         // version de clé du chiffré (repérer ce qui reste à ré-chiffrer)
encryption.blindIndex(text, 'email');       // HMAC-SHA256 hex (clé BLIND_INDEX_KEY + HKDF par usage), déterministe, non réversible
```

- **GCM non déterministe** : pour toute valeur à chiffrer (noms, email).
  Format `v<version>:iv:authTag:ciphertext` hex, authentifié. Le préfixe
  désigne la clé (trousseau `key` + `previousKeys`) : rotation sans coupure.
  Le tag d'authentification doit faire 16 octets (`authTagLength` imposé au
  déchiffrement) : un tag tronqué, plus facile à falsifier, est refusé.
- **Blind index** : pour retrouver une ligne par égalité (ex. email) sans
  stocker la valeur en clair ni la rendre déterministe : HMAC-SHA256 de la
  valeur normalisée (`lowercase + trim`), avec la clé **dédiée**
  `BLIND_INDEX_KEY` (≠ clé de chiffrement) dérivée par HKDF avec un label par
  usage (`email`, `ip`). À stocker dans une colonne dédiée (`User.emailHash`).
- **`enabled: false`** : `encrypt`/`decrypt` deviennent pass-through (identité) et `blindIndex` se réduit à la normalisation — instancier avec `enabled: true` pour obtenir le vrai index,
  **aucune validation de clé** n'est faite — permet un boot dev en clair avec
  `ENCRYPTION_KEY=""`. **`enabled: true`** : la clé doit faire exactement 64
  caractères hex, sinon `createEncryption` throw immédiatement.

**Validation en production** : `validateEnv()` des backs impose
`ENABLE_DATA_ENCRYPTION=true`, refuse les clés manifestement faibles
(`assertStrongKey`) et exige `BLIND_INDEX_KEY` différente de `ENCRYPTION_KEY`.

**Rotation de `ENCRYPTION_KEY`** : trousseau `ENCRYPTION_KEY` (courante) +
`ENCRYPTION_PREVIOUS_KEYS` + `ENCRYPTION_KEY_VERSION`, puis ré-chiffrement par
[packages/reencryption](../reencryption/README.md) (procédure complète dans son README).

## ⚠️ Contrats LOAD-BEARING

Ne **jamais** changer sans plan de rotation des données déjà chiffrées en
DB :
- `BLIND_INDEX_KEY` et les labels HKDF des blind index
  (`od-project/email-blind-index/v1`, `od-project/ip-blind-index/v1`) — un
  changement rend tous les index existants introuvables.
- Le format versionné `v<n>:iv:authTag:ciphertext`.
- La normalisation `lowercase + trim` de `blindIndex` — un changement casse
  la recherche par égalité en DB.

## Qui consomme ce package

- `apps/web-back`, `apps/mobile-back` (via `UserEncryptionAdapter` dans
  `@od-project/nest-users`, qui instancie la factory avec `enabled: true` —
  le pass-through global est piloté par `ENABLE_DATA_ENCRYPTION`).
- `playwright/` (helpers crypto E2E, pour déchiffrer/comparer en DB).
- `mobile-front-e2e/` (helpers crypto Detox, même usage côté mobile).

## Développement

```bash
pnpm build      # dual CJS/ESM (dist/cjs + dist/esm)
pnpm dev         # tsc -p tsconfig.esm.json --watch
pnpm check
pnpm lint
```

## Tests

```bash
pnpm test              # Vitest
pnpm test:coverage
pnpm test:mutation      # Stryker — cf. stryker.config.mjs
```

Les survivants du mutation testing ont tous été **vérifiés empiriquement
équivalents** (scripts `node -e` standalone comparant sortie mutée vs
correcte, byte-for-byte, sur HMAC blind index et AES-256-GCM) — pas juste supposés.

---

# English version

## @od-project/encryption

AES-256 encryption factory with no Nest dependency — usable by any Node service (backs, Playwright/Detox E2E helpers).

### API

```ts
import {
  createEncryption,
  encryptionOptionsFromEnv,
  type Encryption,
} from '@od-project/encryption';

// Reads ENABLE_DATA_ENCRYPTION, ENCRYPTION_KEY, ENCRYPTION_KEY_VERSION,
// ENCRYPTION_PREVIOUS_KEYS and BLIND_INDEX_KEY.
const encryption: Encryption = createEncryption(encryptionOptionsFromEnv());

encryption.encrypt(plaintext);              // AES-256-GCM, random IV, non-deterministic
encryption.decrypt(encrypted);
encryption.keyVersionOf(encrypted);         // key version of the ciphertext (spot what remains to re-encrypt)
encryption.blindIndex(text, 'email');       // HMAC-SHA256 hex (BLIND_INDEX_KEY + per-purpose HKDF), deterministic, irreversible
```

- **Non-deterministic GCM**: for any value to encrypt (names, email). Format `v<version>:iv:authTag:ciphertext` hex, authenticated. The prefix designates the key (keyring `key` + `previousKeys`): rotation without interruption. The authentication tag must be 16 bytes (`authTagLength` enforced on decryption): a truncated tag, easier to forge, is refused.
- **Blind index**: to find a row by equality (e.g. email) without storing the value in plaintext or making it deterministic: HMAC-SHA256 of the normalized value (`lowercase + trim`), with the **dedicated** key `BLIND_INDEX_KEY` (≠ encryption key) derived by HKDF with one label per purpose (`email`, `ip`). To store in a dedicated column (`User.emailHash`).
- **`enabled: false`**: `encrypt`/`decrypt` become pass-through (identity) and `blindIndex` is reduced to normalization — instantiate with `enabled: true` to get the real index; **no key validation** is done — this allows a plaintext dev boot with `ENCRYPTION_KEY=""`. **`enabled: true`**: the key must be exactly 64 hex characters, otherwise `createEncryption` throws immediately.

**Production validation**: the backs' `validateEnv()` requires `ENABLE_DATA_ENCRYPTION=true`, rejects obviously weak keys (`assertStrongKey`) and requires `BLIND_INDEX_KEY` to differ from `ENCRYPTION_KEY`.

**`ENCRYPTION_KEY` rotation**: keyring `ENCRYPTION_KEY` (current) + `ENCRYPTION_PREVIOUS_KEYS` + `ENCRYPTION_KEY_VERSION`, then re-encryption by [packages/reencryption](../reencryption/README.md) (full procedure in its README).

### ⚠️ LOAD-BEARING contracts

**Never** change without a rotation plan for data already encrypted in the database:
- `BLIND_INDEX_KEY` and the blind index HKDF labels (`od-project/email-blind-index/v1`, `od-project/ip-blind-index/v1`) — a change makes every existing index unfindable.
- The versioned format `v<n>:iv:authTag:ciphertext`.
- The `lowercase + trim` normalization of `blindIndex` — a change breaks equality search in the database.

### Who consumes this package

- `apps/web-back`, `apps/mobile-back` (via `UserEncryptionAdapter` in `@od-project/nest-users`, which instantiates the factory with `enabled: true` — the global pass-through is driven by `ENABLE_DATA_ENCRYPTION`).
- `playwright/` (E2E crypto helpers, to decrypt/compare in the database).
- `mobile-front-e2e/` (Detox crypto helpers, same usage on the mobile side).

### Development

```bash
pnpm build      # dual CJS/ESM (dist/cjs + dist/esm)
pnpm dev         # tsc -p tsconfig.esm.json --watch
pnpm check
pnpm lint
```

### Tests

```bash
pnpm test              # Vitest
pnpm test:coverage
pnpm test:mutation      # Stryker — see stryker.config.mjs
```

All mutation-testing survivors have been **empirically verified as equivalent** (standalone `node -e` scripts comparing mutated vs correct output, byte for byte, on the HMAC blind index and AES-256-GCM) — not just assumed.
