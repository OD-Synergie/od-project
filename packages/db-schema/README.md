# @od-project/db-schema

> 🇬🇧 [English version below](#english-version)

Schéma Prisma + migrations **centralisés**, source unique pour toute la DB
PostgreSQL partagée du monorepo. Re-exporte le client Prisma généré
(`PrismaClient`, tous les types de modèles) — les consumers importent depuis
`@od-project/db-schema`, **jamais** directement `@prisma/client`.

## Contenu

```
prisma/
├── schema.prisma        # source unique — User, UserInfos, LoginAttempt,
│                         # RefreshToken, EmailVerificationCode, PasswordResetToken,
│                         # PasswordResetCode, LoginRecoveryCode, outbox, Role, Gender...
└── migrations/           # historique des migrations (une seule timeline, partagée)
generated/client/          # client Prisma généré (gitignoré, régénéré par `pnpm generate`)
```

## Modèle de données

| Modèle | Champs clés | Relations / notes |
|---|---|---|
| **User** | `id` (uuid), `firstName`, `lastName`, `email` (GCM, non unique), `emailHash` (**@unique**, blind index : clé de recherche), `password` (Argon2id), `role` (USER\|ADMIN), `isBlocked`, `tokenVersion` (incrémenté au logout : invalide tous les access tokens), `emailVerifiedAt` (null tant que non vérifié) | 1-1 `userInfos`, `loginAttempt` ; 1-n `refreshTokens`, `emailVerificationCodes`, `passwordResetTokens`, `passwordResetCodes`, `loginRecoveryCodes` |
| **UserInfos** | `userId` (PK+FK), `gender` (MALE\|FEMALE), `birthdate` (TEXT **chiffré** : date complète `AAAA-MM-JJ`), `birthMonth` (DATE **en clair**, toujours le 1er du mois, pour les statistiques SQL), `rgpdConsent` | suppression en cascade |
| **RefreshToken** | `tokenHash` (**@unique**, SHA-256, jamais le token en clair), `userId`, `expiresAt`, `revokedAt?` | rotation + révocation ; le `jti` unique vit dans le JWT, pas en colonne |
| **LoginAttempt** | `userId` (PK+FK), `failedAttempts`, `lastAttemptAt` | bascule vers la récupération par code au seuil `LOGIN_RECOVERY_THRESHOLD` |
| **EmailVerificationCode** | `userId`, `codeHash` (SHA-256, **non unique**), `expiresAt` (5 min), `usedAt?`, `failedAttempts` (max 3) | index `userId` ; lookup toujours scopé par `userId` ; le code en clair n'existe que dans l'event outbox et le mail |
| **PasswordResetToken** | `userId`, `tokenHash` (**@unique**, SHA-256), `expiresAt` (1 h), `usedAt?` | index `userId` |
| **PasswordResetCode** | `userId`, `codeHash` (**non unique**), `expiresAt` (5 min), `usedAt?`, `failedAttempts` (max 3), `createdAt` (plafond de 5 codes par 24 h) | mot de passe oublié sur mobile ; index `userId` ; lookup toujours scopé par `userId` |
| **LoginRecoveryCode** | `userId`, `codeHash` (**non unique**), `expiresAt` (5 min), `usedAt?`, `failedAttempts` (max 3) | index `userId` ; lookup toujours scopé par `userId` |
| **AuditLog** | `action`, `source` (web\|mobile), `actorUserId?`, `targetUserId?`, `ip?` (GCM), `ipHash?` / `deviceHash?` (blind index) | **aucune clé étrangère vers `User`** : les lignes survivent à la suppression du compte jusqu'à la purge de rétention |
| **Outbox** (`outbox`) | `event_type`, `payload` (JSONB), `status` (PENDING\|PROCESSING\|DONE\|FAILED), `attempts`, `last_error?`, `locked_at?`, `scheduled_at`, `processed_at?` | index `(status, createdAt)` pour le polling ; pas de clé étrangère vers `User` |

Enums : `Role { ADMIN, USER }`, `Gender { MALE, FEMALE }`.

**Pourquoi `codeHash` n'est pas unique** : un code à 6 chiffres n'a que
1 000 000 de valeurs, une contrainte globale ferait collisionner deux
utilisateurs. Le lookup est donc toujours scopé par `userId`.

**Migrations** : une seule migration `init` contient tout le schéma courant. À partir
de la première mise en production, les évolutions passent par des migrations
incrémentales (on ne régénère plus `init`).

## Qui fait quoi

- **`apps/web-back`** est le **seul exécuteur des migrations** en runtime
  (`prisma migrate dev`/`deploy`) — voir
  [son README](../../apps/web-back/README.md#base-de-données-prisma).
- **`apps/mobile-back`** consomme la **même** base de données mais ne lance
  jamais de migration — uniquement `prisma generate`.
- **`playwright/`** génère aussi son propre client (`prisma.config.ts` pointe
  vers ce même schéma) pour ses helpers E2E (seed, cleanup, lecture directe
  de l'outbox pour récupérer tokens/codes envoyés par mail).

## Style du schéma

`id String @id @default(uuid())` (pas `cuid()`), champs en camelCase,
`DateTime @db.Timestamptz(3)` pour les timestamps réels.

## Usage

```ts
import { PrismaClient, Role, type User } from '@od-project/db-schema';
```

## Commandes

```bash
pnpm db:generate   # depuis la racine (alias de `pnpm --filter @od-project/db-schema generate`)
                   # régénère le client dans generated/client/
```

Workflow de migration complet (modification schéma → migration → commit) :
voir [`apps/web-back/README.md`](../../apps/web-back/README.md#workflow-de-migration).

## Statistiques SQL (sexe, âge, naissance)

`UserInfos.birthMonth` est un `DATE` en clair, **toujours le 1er du mois**
(`1990-05-01` = né en mai 1990), indexé. La date complète est chiffrée
(`birthdate`, illisible en SQL) : les statistiques n'utilisent que `birthMonth` et
`gender`. Le jour n'est jamais disponible.

```sql
-- 1. Par sexe et par décennie de naissance
SELECT gender, (EXTRACT(YEAR FROM "birthMonth")::int / 10) * 10 AS decennie, count(*)
FROM "UserInfos" GROUP BY 1, 2 ORDER BY 2, 1;

-- 2. Tranches d'âge par sexe (au mois près : l'âge peut différer d'1 an le mois d'anniversaire)
SELECT CASE WHEN a < 25 THEN '15-24' WHEN a < 35 THEN '25-34' WHEN a < 45 THEN '35-44'
            WHEN a < 55 THEN '45-54' WHEN a < 65 THEN '55-64' ELSE '65+' END AS tranche,
       gender, count(*)
FROM (SELECT gender, EXTRACT(YEAR FROM age(current_date, "birthMonth"))::int AS a
      FROM "UserInfos") t
GROUP BY 1, 2 ORDER BY 1, 2;

-- 3. Hommes nés entre 1990 et 1999 : plage directe, l'index sur birthMonth sert
SELECT count(*) FROM "UserInfos"
WHERE gender = 'MALE' AND "birthMonth" >= '1990-01-01' AND "birthMonth" < '2000-01-01';

-- 4. Naissances par mois de l'année
SELECT EXTRACT(MONTH FROM "birthMonth")::int AS mois, count(*)
FROM "UserInfos" GROUP BY 1 ORDER BY 1;
```

Règles : ne jamais publier une case de moins de 5 à 10 personnes (une tranche trop
fine permet de reconnaître quelqu'un) ; ne pas stocker les tranches (elles
vieillissent), les calculer à la requête.

## Seed de développement

```bash
pnpm db:seed                    # depuis la racine : 10 users + 10 admins
pnpm db:seed:reset              # vide la base de dev (comptes, outbox, audit) puis recrée
pnpm seed | seed:reset          # dans le package (reset = vide tout puis recrée)
pnpm seed:users                 # une table à la fois
pnpm seed:user-infos | seed:admins
```

Insertion directe en base (Prisma, jamais par l'API), idempotente. **Base locale
uniquement** : le script refuse la production et toute base distante.

| Commande | Effet |
|---|---|
| `pnpm db:seed` | users + leurs infos + admins (idempotent) |
| `pnpm db:seed:reset` | **vide** la base de dev (comptes, outbox, journal d'audit) puis recrée le seed |
| `pnpm db:seed:users` / `db:seed:admins` | une seule catégorie |
| `SEED_USERS=25 SEED_ADMINS=3 pnpm db:seed` | autres quantités |

Comptes `user1@seed.test` … et `admin1@seed.test` …, mot de passe
**`Admin-Password1!`** (la politique impose 12 caractères et de la complexité). Le
domaine `.test` est réservé : aucun mail ne peut partir vers une vraie boîte.

Prérequis : base démarrée (`docker compose up -d`, port 5432 publié sur
127.0.0.1) et `apps/web-back/.env` présent (clés de chiffrement). Les données sont
en clair si `ENABLE_DATA_ENCRYPTION` n'est pas `true`, chiffrées comme le backend
sinon ; `emailHash` est toujours calculé. Les tests E2E web vident les users :
relancer le seed ensuite.

## Ressources

- [apps/web-back/README.md](../../apps/web-back/README.md) — workflow de migration détaillé
- [Prisma Documentation](https://www.prisma.io/docs)

---

# English version

## @od-project/db-schema

**Centralized** Prisma schema + migrations, single source for the whole shared PostgreSQL database of the monorepo. Re-exports the generated Prisma client (`PrismaClient`, all model types) — consumers import from `@od-project/db-schema`, **never** directly from `@prisma/client`.

### Contents

```
prisma/
├── schema.prisma        # single source — User, UserInfos, LoginAttempt,
│                         # RefreshToken, EmailVerificationCode, PasswordResetToken,
│                         # PasswordResetCode, LoginRecoveryCode, outbox, Role, Gender...
└── migrations/           # migration history (a single shared timeline)
generated/client/          # generated Prisma client (gitignored, regenerated by `pnpm generate`)
```

### Data model

| Model | Key fields | Relations / notes |
|---|---|---|
| **User** | `id` (uuid), `firstName`, `lastName`, `email` (GCM, non-unique), `emailHash` (**@unique**, blind index: search key), `password` (Argon2id), `role` (USER\|ADMIN), `isBlocked`, `tokenVersion` (incremented at logout: invalidates all access tokens), `emailVerifiedAt` (null until verified) | 1-1 `userInfos`, `loginAttempt`; 1-n `refreshTokens`, `emailVerificationCodes`, `passwordResetTokens`, `passwordResetCodes`, `loginRecoveryCodes` |
| **UserInfos** | `userId` (PK+FK), `gender` (MALE\|FEMALE), `birthdate` (TEXT **encrypted**: full date `YYYY-MM-DD`), `birthMonth` (DATE **in plaintext**, always the 1st of the month, for SQL statistics), `rgpdConsent` | cascade delete |
| **RefreshToken** | `tokenHash` (**@unique**, SHA-256, never the plaintext token), `userId`, `expiresAt`, `revokedAt?` | rotation + revocation; the unique `jti` lives in the JWT, not in a column |
| **LoginAttempt** | `userId` (PK+FK), `failedAttempts`, `lastAttemptAt` | switches to recovery by code at the `LOGIN_RECOVERY_THRESHOLD` threshold |
| **EmailVerificationCode** | `userId`, `codeHash` (SHA-256, **non-unique**), `expiresAt` (5 min), `usedAt?`, `failedAttempts` (max 3) | `userId` index; lookup always scoped by `userId`; the plaintext code only exists in the outbox event and the email |
| **PasswordResetToken** | `userId`, `tokenHash` (**@unique**, SHA-256), `expiresAt` (1 h), `usedAt?` | `userId` index |
| **PasswordResetCode** | `userId`, `codeHash` (**non-unique**), `expiresAt` (5 min), `usedAt?`, `failedAttempts` (max 3), `createdAt` (cap of 5 codes per 24 h) | forgotten password on mobile; `userId` index; lookup always scoped by `userId` |
| **LoginRecoveryCode** | `userId`, `codeHash` (**non-unique**), `expiresAt` (5 min), `usedAt?`, `failedAttempts` (max 3) | `userId` index; lookup always scoped by `userId` |
| **AuditLog** | `action`, `source` (web\|mobile), `actorUserId?`, `targetUserId?`, `ip?` (GCM), `ipHash?` / `deviceHash?` (blind index) | **no foreign key to `User`**: rows survive account deletion until the retention purge |
| **Outbox** (`outbox`) | `event_type`, `payload` (JSONB), `status` (PENDING\|PROCESSING\|DONE\|FAILED), `attempts`, `last_error?`, `locked_at?`, `scheduled_at`, `processed_at?` | `(status, createdAt)` index for polling; no foreign key to `User` |

Enums: `Role { ADMIN, USER }`, `Gender { MALE, FEMALE }`.

**Why `codeHash` is not unique**: a 6-digit code only has 1,000,000 possible values; a global constraint would make two users collide. Lookup is therefore always scoped by `userId`.

**Migrations**: a single `init` migration contains the whole current schema. From the first production release on, changes go through incremental migrations (`init` is no longer regenerated).

### Who does what

- **`apps/web-back`** is the **only runner of migrations** at runtime (`prisma migrate dev`/`deploy`) — see [its README](../../apps/web-back/README.md#database-prisma).
- **`apps/mobile-back`** uses the **same** database but never runs a migration — only `prisma generate`.
- **`playwright/`** also generates its own client (`prisma.config.ts` points to this same schema) for its E2E helpers (seed, cleanup, direct reading of the outbox to retrieve tokens/codes sent by email).

### Schema style

`id String @id @default(uuid())` (not `cuid()`), camelCase fields, `DateTime @db.Timestamptz(3)` for real timestamps.

### Usage

```ts
import { PrismaClient, Role, type User } from '@od-project/db-schema';
```

### Commands

```bash
pnpm db:generate   # from the root (alias of `pnpm --filter @od-project/db-schema generate`)
                   # regenerates the client in generated/client/
```

Full migration workflow (schema change → migration → commit): see [`apps/web-back/README.md`](../../apps/web-back/README.md#migration-workflow).

### SQL statistics (gender, age, birth)

`UserInfos.birthMonth` is a plaintext `DATE`, **always the 1st of the month** (`1990-05-01` = born in May 1990), indexed. The full date is encrypted (`birthdate`, unreadable in SQL): statistics only use `birthMonth` and `gender`. The day is never available.

```sql
-- 1. By gender and decade of birth
SELECT gender, (EXTRACT(YEAR FROM "birthMonth")::int / 10) * 10 AS decade, count(*)
FROM "UserInfos" GROUP BY 1, 2 ORDER BY 2, 1;

-- 2. Age brackets by gender (month precision: age can differ by 1 year in the birthday month)
SELECT CASE WHEN a < 25 THEN '15-24' WHEN a < 35 THEN '25-34' WHEN a < 45 THEN '35-44'
            WHEN a < 55 THEN '45-54' WHEN a < 65 THEN '55-64' ELSE '65+' END AS bracket,
       gender, count(*)
FROM (SELECT gender, EXTRACT(YEAR FROM age(current_date, "birthMonth"))::int AS a
      FROM "UserInfos") t
GROUP BY 1, 2 ORDER BY 1, 2;

-- 3. Men born between 1990 and 1999: direct range, the birthMonth index is used
SELECT count(*) FROM "UserInfos"
WHERE gender = 'MALE' AND "birthMonth" >= '1990-01-01' AND "birthMonth" < '2000-01-01';

-- 4. Births per month of the year
SELECT EXTRACT(MONTH FROM "birthMonth")::int AS month, count(*)
FROM "UserInfos" GROUP BY 1 ORDER BY 1;
```

Rules: never publish a cell of fewer than 5 to 10 people (a bracket that is too fine makes someone recognizable); do not store the brackets (they age), compute them at query time.

### Development seed

```bash
pnpm db:seed                    # from the root: 10 users + 10 admins
pnpm db:seed:reset              # empties the dev database (accounts, outbox, audit) then recreates
pnpm seed | seed:reset          # inside the package (reset = empty everything then recreate)
pnpm seed:users                 # one table at a time
pnpm seed:user-infos | seed:admins
```

Direct database insertion (Prisma, never through the API), idempotent. **Local database only**: the script refuses production and any remote database.

| Command | Effect |
|---|---|
| `pnpm db:seed` | users + their infos + admins (idempotent) |
| `pnpm db:seed:reset` | **empties** the dev database (all accounts, the outbox, the audit log) then recreates the seed |
| `pnpm db:seed:users` / `db:seed:admins` | a single category |
| `SEED_USERS=25 SEED_ADMINS=3 pnpm db:seed` | other quantities |

Accounts `user1@seed.test` … and `admin1@seed.test` …, password **`Admin-Password1!`** (the policy requires 12 characters and complexity). The `.test` domain is reserved: no email can reach a real mailbox.

Prerequisites: database started (`docker compose up -d`, port 5432 published on 127.0.0.1) and `apps/web-back/.env` present (encryption keys). Data is in plaintext if `ENABLE_DATA_ENCRYPTION` is not `true`, encrypted like the backend otherwise; `emailHash` is always computed. Web E2E tests empty the users: re-run the seed afterwards.

### Resources

- [apps/web-back/README.md](../../apps/web-back/README.md) — detailed migration workflow
- [Prisma Documentation](https://www.prisma.io/docs)
