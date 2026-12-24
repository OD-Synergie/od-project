# @od-project/nest-password-reset

> 🇬🇧 [English version below](#english-version)

Flow **mot de passe oublié**, construit directement en package partagé
(pas de duplication app-locale intermédiaire), en miroir du pattern
[`nest-email-verification`](../nest-email-verification/README.md).

## Usage

```ts
// AuthModule
import { PasswordResetModule } from '@od-project/nest-password-reset';

@Module({
  imports: [PasswordResetModule.forRoot({ prismaProvider: PrismaService })],
})
export class AuthModule {}
```

```ts
// AppModule — brancher le handler dans l'outbox
OutboxModule.forRoot({
  prismaProvider: PrismaService,
  handlers: [
    UserEmailVerificationCodeHandler,
    UserPasswordResetHandler,
    UserPasswordResetCodeHandler,
    UserAdminInvitationHandler,
  ],
})
```

Requis : `MailerModule.forRoot(...)` + `OutboxModule.forRoot(...)` globaux,
schéma Prisma avec `PasswordResetToken` et `PasswordResetCode`. Les trois
handlers sont à enregistrer dans chaque app : les backs partagent l'outbox.

## API exportée

- **`PasswordResetService`** — `requestReset({ userId, email, firstName,
  reason? }, tx?)` (lien de 1 h ; rend `none` sans rien envoyer si un lien
  encore valide est en circulation : il n'est **jamais annulé ni remplacé**,
  sinon qui redemanderait sans cesse annulerait celui du titulaire ; l'app ne
  l'appelle pas pour un email inconnu ou throttlé, anti-énumération),
  `requestCode` (code à 6 chiffres ; **au quota de 5 codes par jour, envoie un
  lien à la place**, `reason: 'code-quota'`, expliqué dans le mail ; rend
  `code`, `link` ou `none`),
  `resetPassword(token, newPassword)` (**pas idempotent** — contrairement à
  `verify()` d'email-verification, un token rejoué/expiré/inconnu lève
  toujours `InvalidPasswordResetTokenException`).
- **`PasswordResetTokenService`** — génération/hash/TTL.
- **`PasswordResetRequestRateLimiter`** — in-memory, par email cible
  (`PerKeyRateLimiter` de `nest-mailer`).
- **`UserPasswordResetHandler`** — handler outbox (mail HTML avec le lien).
- **`InvalidPasswordResetTokenException`**.
- Variante par code : `requestCode`, `resetPasswordWithCode`,
  `PasswordResetCodeService`, `UserPasswordResetCodeHandler`,
  `InvalidPasswordResetCodeException`
  (`errorCode: INVALID_PASSWORD_RESET_CODE`).
- Invitation d'un administrateur : `sendInvitationCode`, `exchangeCodeForToken`,
  `UserAdminInvitationHandler` (mail avec le code et le lien
  `/admin-invitation`).

## Détails

- **TTL du token : 1h** (vs 5 min pour le code de verify-email) — hash SHA-256 stocké
  dans `PasswordResetToken`. `usedAt` + invalidation de **tous** les
  tokens existants du user à chaque nouvelle demande.
- `resetPassword` écrit `User.password` **atomiquement** avec la
  consommation du token (transaction Prisma, écriture conditionnelle : deux
  requêtes simultanées avec le même lien ne réussissent pas toutes les deux).
  Dans la même transaction, le blocage anti-essais est levé
  (`isBlocked = false`, `LoginAttempt.failedAttempts = 0`) : le reset prouve
  l'accès à la boîte mail, comme un code de récupération de connexion. Même
  chose pour `resetPasswordWithCode`. L'app orchestre ensuite l'invalidation
  de session (`incrementTokenVersion` + `revokeAllByUserId`) — même geste
  qu'au logout.

## Endpoints

```
# web-back : lien par mail
POST /api/auth/forgot-password   # { email } → 200 systématique
POST /api/auth/reset-password    # { token, newPassword }

# mobile-back : code saisi dans l'application
POST /api/auth/forgot-password   # { email } → 200 systématique
POST /api/auth/reset-password    # { email, code, newPassword }
```

Le code est valable 5 minutes, 3 essais, avec au plus 5 codes par compte sur
24h. Un reset réussi invalide les liens et les codes du compte. Web :
`/forgot-password` puis `/reset-password#token=...` (jeton dans le fragment, jamais
envoyé au serveur). Mobile : écrans
`ForgotPasswordScreen` puis `ResetPasswordScreen`.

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

Boundary test sur l'expiration du token (fake timers, `<` strict vs `<=`).

## Ressources

- [nest-email-verification](../nest-email-verification/README.md) — pattern miroir

---

# English version

## @od-project/nest-password-reset

**Forgot password** flow, built directly as a shared package (no intermediate app-local duplication), mirroring the [`nest-email-verification`](../nest-email-verification/README.md) pattern.

### Usage

```ts
// AuthModule
import { PasswordResetModule } from '@od-project/nest-password-reset';

@Module({
  imports: [PasswordResetModule.forRoot({ prismaProvider: PrismaService })],
})
export class AuthModule {}
```

```ts
// AppModule — plug the handler into the outbox
OutboxModule.forRoot({
  prismaProvider: PrismaService,
  handlers: [
    UserEmailVerificationCodeHandler,
    UserPasswordResetHandler,
    UserPasswordResetCodeHandler,
    UserAdminInvitationHandler,
  ],
})
```

Required: global `MailerModule.forRoot(...)` + `OutboxModule.forRoot(...)`, Prisma schema with `PasswordResetToken` and `PasswordResetCode`. Register all three handlers in every app: the backends share the outbox.

### Exported API

- **`PasswordResetService`** — `requestReset({ userId, email, firstName, reason? }, tx?)` (1-hour link; returns `none` without sending anything when a link still valid is in circulation: it is **never cancelled nor replaced**, otherwise anyone requesting again and again would cancel the holder's link; the app does not call it for an unknown or throttled email, anti-enumeration), `requestCode` (6-digit code; **at the quota of 5 codes a day, sends a link instead**, `reason: 'code-quota'`, explained in the email; returns `code`, `link` or `none`), `resetPassword(token, newPassword)` (**not idempotent** — unlike email-verification's `verify()`, a replayed/expired/unknown token always throws `InvalidPasswordResetTokenException`).
- **`PasswordResetTokenService`** — generation/hash/TTL.
- **`PasswordResetRequestRateLimiter`** — in-memory, per target email (`PerKeyRateLimiter` from `nest-mailer`).
- **`UserPasswordResetHandler`** — outbox handler (HTML email with the link).
- **`InvalidPasswordResetTokenException`**.
- Code variant: `requestCode`, `resetPasswordWithCode`, `PasswordResetCodeService`, `UserPasswordResetCodeHandler`, `InvalidPasswordResetCodeException` (`errorCode: INVALID_PASSWORD_RESET_CODE`).
- Administrator invitation: `sendInvitationCode`, `exchangeCodeForToken`, `UserAdminInvitationHandler` (email with the code and the `/admin-invitation` link).

### Details

- **Token TTL: 1h** (vs 5 min for the verify-email code) — SHA-256 hash stored in `PasswordResetToken`. `usedAt` + invalidation of **all** the user's existing tokens on each new request.
- `resetPassword` writes `User.password` **atomically** with the token's consumption (Prisma transaction, conditional write: two simultaneous requests with the same link cannot both succeed). In the same transaction, the anti-guessing block is lifted (`isBlocked = false`, `LoginAttempt.failedAttempts = 0`): the reset proves mailbox access, like a login recovery code. Same for `resetPasswordWithCode`. The app then orchestrates session invalidation (`incrementTokenVersion` + `revokeAllByUserId`) — same gesture as logout.

### Endpoints

```
# web-back: emailed link
POST /api/auth/forgot-password   # { email } → always 200
POST /api/auth/reset-password    # { token, newPassword }

# mobile-back: code typed in the app
POST /api/auth/forgot-password   # { email } → always 200
POST /api/auth/reset-password    # { email, code, newPassword }
```

The code is valid for 5 minutes, 3 attempts, with at most 5 codes per account per 24h. A successful reset invalidates the account's links and codes. Web: `/forgot-password` then `/reset-password#token=...` (token in the fragment, never sent to the server). Mobile: `ForgotPasswordScreen` then `ResetPasswordScreen`.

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

Boundary test on token expiry (fake timers, strict `<` vs `<=`).

### Resources

- [nest-email-verification](../nest-email-verification/README.md) — mirror pattern
