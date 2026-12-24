# @od-project/nest-email-verification

> 🇬🇧 [English version below](#english-version)

Flow **vérification d'email obligatoire avant login**, mutualisé entre
`apps/web-back` et `apps/mobile-back`.

## Usage

```ts
// AuthModule
import { EmailVerificationModule } from '@od-project/nest-email-verification';

@Module({
  imports: [EmailVerificationModule.forRoot({ prismaProvider: PrismaService })],
})
export class AuthModule {}
```

```ts
// AppModule — brancher le handler dans l'outbox
OutboxModule.forRoot({
  prismaProvider: PrismaService,
  handlers: [UserEmailVerificationCodeHandler],
})
```

Requis côté consumer : `MailerModule.forRoot(...)` global (le handler
injecte `MAILER_PORT`), `OutboxModule.forRoot(...)` global (le service
injecte `OutboxService`), schéma Prisma avec `EmailVerificationCode` +
`User.emailVerifiedAt`.

## API exportée

- **`EmailVerificationService`** — `issueCode({ userId, email, firstName, tx })`
  (dans la transaction du signup), `verifyCode({ userId, code })`,
  `resendCode({ userId, email, firstName })`, `assertVerified(userId)` (throw
  `EmailNotVerifiedException` si non vérifié — appelé par `AuthService.login`).
- **`EmailVerificationCodeService`** — génération/hash/TTL des codes.
  `CODE_TTL_MS` (de `nest-common`) = **5 minutes**, `MAX_CODE_ATTEMPTS` = **3** mauvais essais par code,
  `MAX_CODES_PER_DAY` = **5** codes par compte sur 24 h (celui de l'inscription
  compris), soit au plus 15 essais par jour.
- **`EmailResendRateLimiter`** — in-memory, par email cible (`PerKeyRateLimiter`
  de `nest-mailer`).
- **`UserEmailVerificationCodeHandler`** — handler outbox
  (`type: 'USER_EMAIL_VERIFICATION_CODE'`), mail HTML avec le code (pas de lien).
- **`EmailNotVerifiedException`**, **`InvalidVerificationCodeException`**
  (`errorCode: 'INVALID_VERIFICATION_CODE'`).

## Flux (identique web et mobile)

1. `AuthService.signup` (dans **1 transaction**) : crée le user, `userInfos`,
   appelle `issueCode({ ..., tx })` ; le mail part via l'outbox.
2. L'utilisateur saisit le code à 6 chiffres → `POST /api/auth/verify-email-code`
   → `verifyCode`. Code expiré (5 min), épuisé (3 essais) ou faux :
   `InvalidVerificationCodeException` (même erreur pour un email inconnu).
3. `AuthService.login` appelle `assertVerified(userId)` **après** un mot de
   passe correct (et la remise à zéro de `failedAttempts`) — throw
   `EmailNotVerifiedException`. Sans le bon mot de passe, l'état du compte
   n'est pas révélé.
4. `POST /api/auth/resend-verification` (« Renvoyer un nouveau code ») :
   rate-limité par email + anti-énumération ; invalide les anciens codes.
   Au-delà de 5 codes sur 24 h, `resendCode` n'émet rien et renvoie `false`.
   Le no-op silencieux (email inconnu ou déjà vérifié) répond dans le **même
   temps** que le chemin réel, sinon un attaquant distinguerait les cas en
   mesurant la durée : côté app, la route porte `@EqualizedResponseTime()`
   (`nest-common`), qui retient toute
   réponse, succès ou erreur, jusqu'à 300 ms après le début de la requête.
   Même chose pour `verify-email-code`, `signup`, `login` et les autres routes
   anonymes qui reçoivent un email.

**Un seul mécanisme web + mobile** : le code se saisit là où l'utilisateur se
trouve (page `/verify-email` ou écran natif), sans dépendre d'un lien ni d'un site
web public.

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

Tests dédiés : plafond d'essais et expiration (bornes `<` strict),
contenu du mail (code avec zéro initial, « 5 minutes », aucun lien).

## Ressources

- [apps/web-back/README.md](../../apps/web-back/README.md)

---

# English version

## @od-project/nest-email-verification

**Mandatory email verification before login** flow, shared between `apps/web-back` and `apps/mobile-back`.

### Usage

```ts
// AuthModule
import { EmailVerificationModule } from '@od-project/nest-email-verification';

@Module({
  imports: [EmailVerificationModule.forRoot({ prismaProvider: PrismaService })],
})
export class AuthModule {}
```

```ts
// AppModule — plug the handler into the outbox
OutboxModule.forRoot({
  prismaProvider: PrismaService,
  handlers: [UserEmailVerificationCodeHandler],
})
```

Required on the consumer side: a global `MailerModule.forRoot(...)` (the handler injects `MAILER_PORT`), a global `OutboxModule.forRoot(...)` (the service injects `OutboxService`), a Prisma schema with `EmailVerificationCode` + `User.emailVerifiedAt`.

### Exported API

- **`EmailVerificationService`** — `issueCode({ userId, email, firstName, tx })` (in the signup transaction), `verifyCode({ userId, code })`, `resendCode({ userId, email, firstName })`, `assertVerified(userId)` (throws `EmailNotVerifiedException` if not verified — called by `AuthService.login`).
- **`EmailVerificationCodeService`** — code generation/hash/TTL. `CODE_TTL_MS` (from `nest-common`) = **5 minutes**, `MAX_CODE_ATTEMPTS` = **3** wrong attempts per code, `MAX_CODES_PER_DAY` = **5** codes per account per 24 h (the signup one included), i.e. at most 15 attempts a day.
- **`EmailResendRateLimiter`** — in-memory, per target email (`PerKeyRateLimiter` from `nest-mailer`).
- **`UserEmailVerificationCodeHandler`** — outbox handler (`type: 'USER_EMAIL_VERIFICATION_CODE'`), HTML email with the code (no link).
- **`EmailNotVerifiedException`**, **`InvalidVerificationCodeException`** (`errorCode: 'INVALID_VERIFICATION_CODE'`).

### Flow (identical on web and mobile)

1. `AuthService.signup` (in **1 transaction**): creates the user, `userInfos`, calls `issueCode({ ..., tx })`; the email is sent through the outbox.
2. The user enters the 6-digit code → `POST /api/auth/verify-email-code` → `verifyCode`. Expired (5 min), exhausted (3 attempts) or wrong code: `InvalidVerificationCodeException` (same error for an unknown email).
3. `AuthService.login` calls `assertVerified(userId)` **after** a correct password (and the `failedAttempts` reset) — throws `EmailNotVerifiedException`. Without the right password, the account state is not revealed.
4. `POST /api/auth/resend-verification` ("Send a new code"): rate-limited per email + anti-enumeration; invalidates the previous codes. Beyond 5 codes per 24 h, `resendCode` issues nothing and returns `false`. The silent no-op (unknown or already verified email) answers in the **same time** as the real path, otherwise an attacker could tell the cases apart by measuring duration: on the app side, the route carries `@EqualizedResponseTime()` (`nest-common`), which holds every response, success or error, until 300 ms after the request started. Same for `verify-email-code`, `signup`, `login` and the other anonymous routes that take an email.

**A single mechanism for web + mobile**: the code is entered wherever the user is (the `/verify-email` page or a native screen), without depending on a link or a public website.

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

Dedicated tests: attempt cap and expiry (strict `<` boundaries), email content (code with a leading zero, "5 minutes", no link).

### Resources

- [apps/web-back/README.md](../../apps/web-back/README.md)
