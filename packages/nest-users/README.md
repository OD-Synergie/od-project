# @od-project/nest-users

> 🇬🇧 [English version below](#english-version)

Feature `users` mutualisée entre `apps/web-back` et `apps/mobile-back`.

## Usage

```ts
import { UsersModule, UsersService } from '@od-project/nest-users';

@Module({
  imports: [UsersModule.forRoot({ prismaProvider: PrismaService })],
  controllers: [UsersController],   // reste LOCAL à chaque app
  exports: [UsersService],
})
export class UsersModule {}
```

Module `global: true` : `UsersService` injectable partout sans réimport.

## Ce qui est mutualisé vs local

| Mutualisé (ce package) | Local à chaque app |
|---|---|
| `UsersService` | `users.controller.ts` (routes HTTP) |
| Adapters (`UserAdapter`, `UserInfosAdapter`, `UserEncryptionAdapter`) | `users.dto.ts` |
| Entités (`User`, `UserPublic`, `UserProfile`, `UserInfos`, `Role`, `Gender`) | |
| Exceptions (`UserNotFoundException`, `DuplicateEmailException`, `LastAdminException`, `LastSuperAdminException`) | |

**Décision volontaire** : le controller HTTP et les DTOs ne sont **pas**
mutualisés — pour ne pas forcer une réconciliation si web/mobile divergent
un jour.

## API exportée (`UsersService`)

`findUserById`, `findUserByEmail`, `findUserByEmailWithPassword`,
`listUsers({ page, email? })` (50 comptes par page, du plus récent au plus ancien ;
`email` = adresse exacte), `findAdmins`, `findUserInfosByUserId` (chiffrement email/nom via
`UserEncryptionAdapter`),
`createUserTx` et `createUserInfosTx` (participent à une transaction externe —
utilisés par `AuthCoreService.signup` ; `createUserInfosTx` est le seul chemin d'écriture
de `UserInfos` : date chiffrée + mois en clair), `deleteUser` (cascade
`outbox.deletePendingByUserId(userId, tx)` avant `user.delete`, pour éviter
d'envoyer un mail à un user supprimé ; refuse le dernier admin et le dernier super
admin), `updateRgpdConsent`,
`incrementTokenVersion`.

Aucun type Prisma ne sort du service — tout passe par les adapters.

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
pnpm test:mutation      # Stryker — cf. stryker.config.mjs
```

Les exceptions ont chacune leur spec dédié (`userMessage`, `getStatus()`,
`getResponse()`). `users.service.spec.ts` asserte les arguments Prisma
exacts (`tx.user.findUnique`/`create`, `tx.userInfos.findUnique`/`create`,
etc. — `ENABLE_DATA_ENCRYPTION` non défini en test → valeurs en clair).

---

# English version

## @od-project/nest-users

`users` feature shared between `apps/web-back` and `apps/mobile-back`.

### Usage

```ts
import { UsersModule, UsersService } from '@od-project/nest-users';

@Module({
  imports: [UsersModule.forRoot({ prismaProvider: PrismaService })],
  controllers: [UsersController],   // stays LOCAL to each app
  exports: [UsersService],
})
export class UsersModule {}
```

`global: true` module: `UsersService` is injectable anywhere without re-importing.

### Shared vs local

| Shared (this package) | Local to each app |
|---|---|
| `UsersService` | `users.controller.ts` (HTTP routes) |
| Adapters (`UserAdapter`, `UserInfosAdapter`, `UserEncryptionAdapter`) | `users.dto.ts` |
| Entities (`User`, `UserPublic`, `UserProfile`, `UserInfos`, `Role`, `Gender`) | |
| Exceptions (`UserNotFoundException`, `DuplicateEmailException`, `LastAdminException`, `LastSuperAdminException`) | |

**Deliberate decision**: the HTTP controller and the DTOs are **not** shared — so as not to force a reconciliation if web/mobile diverge one day.

### Exported API (`UsersService`)

`findUserById`, `findUserByEmail`, `findUserByEmailWithPassword`, `listUsers({ page, email? })` (50 accounts per page, newest first; `email` = exact address), `findAdmins`, `findUserInfosByUserId` (email/name encryption via `UserEncryptionAdapter`), `createUserTx` and `createUserInfosTx` (join an external transaction — used by `AuthCoreService.signup`; `createUserInfosTx` is the only write path for `UserInfos`: encrypted date + plaintext month), `deleteUser` (cascades `outbox.deletePendingByUserId(userId, tx)` before `user.delete`, to avoid sending an email to a deleted user; refuses the last admin and the last super admin), `updateRgpdConsent`, `incrementTokenVersion`.

No Prisma type leaves the service — everything goes through the adapters.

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
pnpm test:mutation      # Stryker — see stryker.config.mjs
```

Each exception has its own dedicated spec (`userMessage`, `getStatus()`, `getResponse()`). `users.service.spec.ts` asserts the exact Prisma arguments (`tx.user.findUnique`/`create`, `tx.userInfos.findUnique`/`create`, etc. — `ENABLE_DATA_ENCRYPTION` undefined in tests → plaintext values).
