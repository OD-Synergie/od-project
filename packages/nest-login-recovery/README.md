# @od-project/nest-login-recovery

> 🇬🇧 [English version below](#english-version)

Flow de **récupération de connexion par code email** (6 chiffres) après trop
d'échecs de mot de passe. Un blocage automatique par simple compteur d'échecs
serait une faille DoS : n'importe qui pourrait bloquer un compte tiers en
échouant volontairement, sans connaître le mot de passe. Ce flow l'évite.

## Usage

```ts
// AuthModule
import { LoginRecoveryModule } from '@od-project/nest-login-recovery';

@Module({
  imports: [LoginRecoveryModule.forRoot({ prismaProvider: PrismaService })],
})
export class AuthModule {}
```

```ts
// AppModule — brancher le handler dans l'outbox
OutboxModule.forRoot({
  prismaProvider: PrismaService,
  handlers: [UserEmailVerificationCodeHandler, UserPasswordResetHandler, UserLoginRecoveryCodeHandler],
})
```

Requis : `MailerModule.forRoot(...)` + `OutboxModule.forRoot(...)` globaux,
schéma Prisma avec `LoginRecoveryCode`.

## API exportée

- **`LoginRecoveryService`** — `issueCode(userId)`, `verifyCode(userId, code)`
  (atomique : consomme le code ET repasse `User.isBlocked = false`).
- **`LoginRecoveryCodeService`** — génération/hash/TTL/compteur d'échecs.
- **`LoginRecoveryRequestRateLimiter`** — in-memory, par email cible
  (`PerKeyRateLimiter` de `nest-mailer`).
- **`UserLoginRecoveryCodeHandler`** — handler outbox, mail HTML avec le
  **code en clair** (pas de lien cliquable).
- **`LoginRecoveryRequiredException`**, **`InvalidLoginRecoveryCodeException`**.

## Mécanisme anti-DoS (pourquoi ce flow existe)

`LOGIN_RECOVERY_THRESHOLD` (défaut **3**) fixe le seuil. Au
seuil, `User.isBlocked = true` est posé automatiquement (visible côté
admin) et **le mot de passe n'est plus du tout
vérifié** pour ce compte tant qu'un code valide n'a pas été saisi. Seul le
propriétaire de la boîte mail peut produire un code valide : n'importe qui peut
bloquer un compte en échouant le mot de passe, mais pas le garder bloqué.

Ce qui l'empêche de le garder bloqué : épuiser le quota de codes du compte (voir
ci-dessous) ne prive pas le titulaire de tout recours. Au quota, l'app envoie
à la place un **lien de réinitialisation du mot de passe** (256 bits, 1 h,
`PasswordResetService.requestReset` avec `reason: 'code-quota'`), qui débloque
aussi le compte. Un lien ne se devine pas, et un lien encore valide n'est
jamais annulé ni remplacé par une nouvelle demande.

- Code à **6 chiffres**, TTL **5 minutes**, hash SHA-256 dans
  `LoginRecoveryCode`. **`codeHash` n'est volontairement PAS unique en DB**
  (contrairement aux tokens 64 hex chars des autres flows) : l'espace à 6
  chiffres est trop petit pour une contrainte unique globale sans collision
  entre users — le lookup se fait toujours scopé par `userId`.
- Plafond de **3 mauvais essais par code** (`failedAttempts`) : au-delà, le
  code est traité comme invalide même non expiré.
- Plafond de **5 codes par compte sur 24 h** (`MAX_CODES_PER_DAY`, compté en
  base) : au-delà, `issueCode` n'émet rien et renvoie `false` (l'app envoie
  alors le lien de réinitialisation, cf. ci-dessus). Avec le plafond
  par code, cela borne à 15 essais par jour et par compte : c'est ce double
  plafond — pas le throttle IP, ni le délai d'une minute entre deux renvois —
  qui rend le brute force du code non viable, y compris depuis plusieurs IP.
- `isBlocked` repasse à `false` automatiquement dès qu'un code valide est
  saisi, ou après une réinitialisation de mot de passe réussie (qui prouve
  aussi l'accès à la boîte mail) — self-service, pas d'action admin
  nécessaire dans le cas nominal. Un code ne connecte qu'une fois, même
  envoyé par deux requêtes simultanées (consommation conditionnelle).
  L'endpoint admin `unblock` reste comme filet de secours manuel
  (utilisateur sans accès à sa boîte mail).

## Endpoints (identiques web/mobile)

```
POST /api/auth/login-with-code     # { email, code } → mêmes tokens qu'un login classique
POST /api/auth/resend-login-code   # anti-énumération, n'émet un code que si isBlocked=true
```

## Contrat d'erreur `errorCode`

`LoginRecoveryRequiredException` porte un `errorCode` optionnel
(`'LOGIN_RECOVERY_REQUIRED'`) propagé par le `GlobalExceptionFilter` puis
l'intercepteur axios du front. **Le front bascule sur `errorCode`, jamais
sur le texte de `userMessage`** (`LoginForm.tsx` côté web,
`LoginScreen.tsx` côté mobile).

Mobile-front a un **écran natif dédié** (`LoginRecoveryCodeScreen`) — le
code doit être saisi sur l'appareil où l'utilisateur se connecte,
contrairement à un lien cliquable ouvrable n'importe où.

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

Boundary test sur `isExpiredOrExhausted` (fake timers). Le rate-limiter a
des survivants structurellement équivalents documentés en détail dans
`stryker.config.mjs`.

## Ressources

- [nest-password-reset](../nest-password-reset/README.md) — pattern miroir

---

# English version

## @od-project/nest-login-recovery

**Login recovery by email code** (6 digits) after too many password failures. An automatic lock based on a simple failure counter would be a DoS vulnerability: anyone could lock a third party's account by failing on purpose, without knowing the password. This flow avoids that.

### Usage

```ts
// AuthModule
import { LoginRecoveryModule } from '@od-project/nest-login-recovery';

@Module({
  imports: [LoginRecoveryModule.forRoot({ prismaProvider: PrismaService })],
})
export class AuthModule {}
```

```ts
// AppModule — plug the handler into the outbox
OutboxModule.forRoot({
  prismaProvider: PrismaService,
  handlers: [UserEmailVerificationCodeHandler, UserPasswordResetHandler, UserLoginRecoveryCodeHandler],
})
```

Required: global `MailerModule.forRoot(...)` + `OutboxModule.forRoot(...)`, Prisma schema with `LoginRecoveryCode`.

### Exported API

- **`LoginRecoveryService`** — `issueCode(userId)`, `verifyCode(userId, code)` (atomic: consumes the code AND sets `User.isBlocked = false`).
- **`LoginRecoveryCodeService`** — generation/hash/TTL/failure counter.
- **`LoginRecoveryRequestRateLimiter`** — in-memory, per target email (`PerKeyRateLimiter` from `nest-mailer`).
- **`UserLoginRecoveryCodeHandler`** — outbox handler, HTML email with the **plaintext code** (no clickable link).
- **`LoginRecoveryRequiredException`**, **`InvalidLoginRecoveryCodeException`**.

### Anti-DoS mechanism (why this flow exists)

`LOGIN_RECOVERY_THRESHOLD` (default **3**) sets the threshold. When reached, `User.isBlocked = true` is set automatically (visible on the admin side) and **the password is no longer checked at all** for this account until a valid code has been entered. Only the owner of the mailbox can produce a valid code: anyone can block an account by failing the password, but not keep it blocked.

What prevents keeping it blocked: exhausting the account's code quota (see below) does not leave the holder without a way back. At the quota, the app sends a **password reset link** instead (256 bits, 1 h, `PasswordResetService.requestReset` with `reason: 'code-quota'`), which also unblocks the account. A link cannot be guessed, and a link still valid is never cancelled nor replaced by a new request.

- **6-digit** code, **5-minute** TTL, SHA-256 hash in `LoginRecoveryCode`. **`codeHash` is deliberately NOT unique in the database** (unlike the 64-hex-char tokens of the other flows): the 6-digit space is too small for a global unique constraint without collisions between users — lookup is always scoped by `userId`.
- Cap of **3 wrong attempts per code** (`failedAttempts`): beyond that, the code is treated as invalid even if not expired.
- Cap of **5 codes per account per 24 h** (`MAX_CODES_PER_DAY`, counted in the database): beyond that, `issueCode` issues nothing and returns `false` (the app then sends the reset link, see above). Together with the per-code cap, this bounds attempts to 15 a day per account: this double cap — not the IP throttle, nor the one-minute delay between resends — makes brute-forcing the code non-viable, even from several IPs.
- `isBlocked` goes back to `false` automatically as soon as a valid code is entered, or after a successful password reset (which also proves mailbox access) — self-service, no admin action needed in the nominal case. A code logs in only once, even when sent by two simultaneous requests (conditional consumption). The admin `unblock` endpoint remains as a manual safety net (user without access to their mailbox).

### Endpoints (identical web/mobile)

```
POST /api/auth/login-with-code     # { email, code } → same tokens as a regular login
POST /api/auth/resend-login-code   # anti-enumeration, only issues a code if isBlocked=true
```

### `errorCode` error contract

`LoginRecoveryRequiredException` carries an optional `errorCode` (`'LOGIN_RECOVERY_REQUIRED'`) propagated by the `GlobalExceptionFilter` then by the front's axios interceptor. **The front branches on `errorCode`, never on the text of `userMessage`** (`LoginForm.tsx` on web, `LoginScreen.tsx` on mobile).

Mobile-front has a **dedicated native screen** (`LoginRecoveryCodeScreen`) — the code must be entered on the device where the user is logging in, unlike a clickable link that can be opened anywhere.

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

Boundary test on `isExpiredOrExhausted` (fake timers). The rate limiter has structurally equivalent survivors documented in detail in `stryker.config.mjs`.

### Resources

- [nest-password-reset](../nest-password-reset/README.md) — mirror pattern
