# @od-project/reencryption

> 🇬🇧 [English version below](#english-version)

Outil de **rotation de `ENCRYPTION_KEY`** : ré-chiffre avec la clé courante toutes
les valeurs encore chiffrées avec une ancienne version de clé.

## Usage

```bash
pnpm reencrypt --dry-run          # compte ce qui serait ré-chiffré, sans rien écrire
pnpm reencrypt                    # ré-chiffre
pnpm reencrypt --batch-size=200   # taille de page (défaut 500)
```

Depuis la racine, le script lance `dist/cjs/cli.js` **dans le conteneur
`web-back`**, qui seul embarque ce package. Il lit la configuration de chiffrement
dans l'environnement du conteneur (`encryptionOptionsFromEnv()` : `ENCRYPTION_KEY`
courante, `ENCRYPTION_PREVIOUS_KEYS`, `ENCRYPTION_KEY_VERSION`).

Si `ENABLE_DATA_ENCRYPTION` n'est pas `true`, l'outil n'a rien à faire et sort.

## Procédure de rotation de `ENCRYPTION_KEY`

Fréquence conseillée : 1 à 2 ans, ou immédiatement sur suspicion de fuite. Sans
coupure de service : les valeurs chiffrées portent la version de leur clé
(`v1:iv:tag:ct`), l'ancienne et la nouvelle clé coexistent pendant la migration.

1. **Sauvegarder** la base.
2. **Générer** la nouvelle clé : `openssl rand -hex 32` (jamais dérivée d'un mot de
   passe).
3. **Configurer les DEUX backs** (web-back et mobile-back, qui partagent la base) :
   - `ENCRYPTION_PREVIOUS_KEYS="<version_actuelle>:<ancienne_clé>"` (plusieurs
     entrées séparées par des virgules : `"1:hex,2:hex"`) ;
   - `ENCRYPTION_KEY=<nouvelle_clé>` ;
   - `ENCRYPTION_KEY_VERSION` incrémentée. Ne jamais la laisser vide : absente = 1.

   En production, ces variables vont dans le `.env` du serveur ;
   `docker-compose.prod.yml` les transmet aux deux backs.
4. **Redémarrer** les backs : les nouvelles écritures utilisent la nouvelle version,
   les anciennes valeurs restent lisibles.
5. **Ré-chiffrer** : `pnpm reencrypt --dry-run` (compte sans rien écrire), puis
   `pnpm reencrypt`.
6. **Relancer `pnpm reencrypt` tant qu'un passage signale des lignes modifiées
   entre-temps** (`conflicts`). Quand il affiche `0 re-encrypted` partout et aucune
   ligne ignorée, **retirer `ENCRYPTION_PREVIOUS_KEYS`** et redémarrer.

`BLIND_INDEX_KEY` est indépendante : tourner `ENCRYPTION_KEY` ne change **aucun**
index. Changer `BLIND_INDEX_KEY` imposerait au contraire de recalculer tous les
index (`emailHash`, `ipHash`) depuis les valeurs déchiffrées, ce qui rend tous les
comptes introuvables tant que ce n'est pas fait : à éviter.

## Ce qui est parcouru

| Table | Champs |
|---|---|
| `User` | `firstName`, `lastName`, `email` |
| `UserInfos` | `birthdate` |
| `Outbox` | `payload.__enc` |
| `AuditLog` | `ip` |
| `TotpCredential` | `secret`, `pendingSecret` |

Toute valeur au format `v<n>:…` d'une version **différente** de la version courante
est déchiffrée (avec la clé de sa version) puis ré-écrite avec la clé courante.

## Garanties

- **Idempotent** : un second passage n'écrit rien.
- **Reprenable** : parcours par pages avec curseur sur `id`, sans verrou long.
- **Sans perte en cas d'écriture concurrente** : chaque ligne est ré-écrite par un
  `updateMany` dont le `where` reprend les valeurs lues (mise à jour conditionnelle).
  Si l'application modifie la ligne entre sa lecture et son écriture (ex. un
  utilisateur change son nom), elle est laissée telle quelle et comptée dans
  `conflicts` (« N modified meanwhile, skipped ») au lieu d'être écrasée. **Relancer
  jusqu'à ce que `conflicts` soit à 0**, puis seulement retirer l'ancienne clé.
- Ignore les valeurs en clair, vides ou déjà à la version courante.
- **Échoue bruyamment** si la clé d'une ancienne version est absente du trousseau
  (`ENCRYPTION_PREVIOUS_KEYS`) : une valeur qu'on ne sait pas relire n'est jamais
  sautée silencieusement.
- Les blind index (`emailHash`, `ipHash`…) ne sont pas touchés : ils dépendent de
  `BLIND_INDEX_KEY`, indépendante de `ENCRYPTION_KEY`.

## API exportée

`runReencryption(db, encryption, { currentVersion, batchSize?, dryRun? })` →
`TargetResult[]` (`{ target, scanned, reencrypted, conflicts }` par table). Utilisable
depuis du code (tests, scripts), le CLI n'en est qu'une enveloppe.

## Développement

```bash
pnpm build
pnpm dev
pnpm check
pnpm lint
```

## Tests

```bash
pnpm test
pnpm test:coverage
```

---

# English version

## @od-project/reencryption

Tool for **`ENCRYPTION_KEY` rotation**: re-encrypts with the current key every value still encrypted with an older key version.

### Usage

```bash
pnpm reencrypt --dry-run          # counts what would be re-encrypted, writes nothing
pnpm reencrypt                    # re-encrypts
pnpm reencrypt --batch-size=200   # page size (default 500)
```

From the root, the script runs `dist/cjs/cli.js` **inside the `web-back` container**, the only one that embeds this package. It reads the encryption configuration from the container's environment (`encryptionOptionsFromEnv()`: current `ENCRYPTION_KEY`, `ENCRYPTION_PREVIOUS_KEYS`, `ENCRYPTION_KEY_VERSION`).

If `ENABLE_DATA_ENCRYPTION` is not `true`, the tool has nothing to do and exits.

### `ENCRYPTION_KEY` rotation procedure

Recommended frequency: every 1 to 2 years, or immediately if a leak is suspected. No service interruption: encrypted values carry their key version (`v1:iv:tag:ct`), and the old and new keys coexist during the migration.

1. **Back up** the database.
2. **Generate** the new key: `openssl rand -hex 32` (never derived from a password).
3. **Configure BOTH backs** (web-back and mobile-back, which share the database):
   - `ENCRYPTION_PREVIOUS_KEYS="<current_version>:<old_key>"` (several entries separated by commas: `"1:hex,2:hex"`);
   - `ENCRYPTION_KEY=<new_key>`;
   - `ENCRYPTION_KEY_VERSION` incremented. Never leave it empty: absent = 1.

   In production, these variables go in the server's `.env`; `docker-compose.prod.yml` passes them to both backs.
4. **Restart** the backs: new writes use the new version, old values remain readable.
5. **Re-encrypt**: `pnpm reencrypt --dry-run` (counts without writing), then `pnpm reencrypt`.
6. **Re-run `pnpm reencrypt` as long as a pass reports rows modified in the meantime** (`conflicts`). When it shows `0 re-encrypted` everywhere and no skipped row, **remove `ENCRYPTION_PREVIOUS_KEYS`** and restart.

`BLIND_INDEX_KEY` is independent: rotating `ENCRYPTION_KEY` changes **no** index. Changing `BLIND_INDEX_KEY`, on the other hand, would require recomputing all indexes (`emailHash`, `ipHash`) from the decrypted values, which makes every account unfindable until it is done: avoid.

### What is scanned

| Table | Fields |
|---|---|
| `User` | `firstName`, `lastName`, `email` |
| `UserInfos` | `birthdate` |
| `Outbox` | `payload.__enc` |
| `AuditLog` | `ip` |
| `TotpCredential` | `secret`, `pendingSecret` |

Any value in `v<n>:…` format with a version **different** from the current one is decrypted (with the key of its version) then rewritten with the current key.

### Guarantees

- **Idempotent**: a second pass writes nothing.
- **Resumable**: paged scan with a cursor on `id`, no long lock.
- **No loss on concurrent writes**: each row is rewritten by an `updateMany` whose `where` repeats the values read (conditional update). If the application modifies the row between its read and its write (e.g. a user changes their name), it is left as is and counted in `conflicts` ("N modified meanwhile, skipped") instead of being overwritten. **Re-run until `conflicts` is 0**, and only then remove the old key.
- Ignores plaintext, empty values and values already at the current version.
- **Fails loudly** if the key of an older version is missing from the keyring (`ENCRYPTION_PREVIOUS_KEYS`): a value that cannot be read back is never silently skipped.
- Blind indexes (`emailHash`, `ipHash`…) are not touched: they depend on `BLIND_INDEX_KEY`, independent of `ENCRYPTION_KEY`.

### Exported API

`runReencryption(db, encryption, { currentVersion, batchSize?, dryRun? })` → `TargetResult[]` (`{ target, scanned, reencrypted, conflicts }` per table). Usable from code (tests, scripts); the CLI is only a wrapper.

### Development

```bash
pnpm build
pnpm dev
pnpm check
pnpm lint
```

### Tests

```bash
pnpm test
pnpm test:coverage
```
