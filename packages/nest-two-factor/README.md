# @od-project/nest-two-factor

> 🇬🇧 [English version below](#english-version)

**Second facteur de connexion**, mutualisé entre web-back et mobile-back. Après un
mot de passe correct, la session ne s'ouvre qu'une fois un second code saisi :

- **par mail** (méthode `EMAIL`) : un code à 6 chiffres est envoyé ;
- **par application d'authentification** (méthode `TOTP`, administrateurs) : le
  code affiché par Google Authenticator, Aegis, 1Password…

L'appareil est ensuite dispensé de code : **18 h** pour un utilisateur, **9 h**
pour un administrateur.

- **Administrateurs** : application d'authentification **obligatoire**. Le code par
  mail ne sert qu'à leur première connexion et après une réinitialisation de leur
  TOTP ; ils doivent alors activer une application avant d'accéder à
  l'administration (`requiresTotpEnrollment`, `TOTP_ENROLLMENT_REQUIRED`). Pas de
  retour au mail ni de code de secours.
- **Utilisateurs** : désactivé par défaut, activé par l'utilisateur depuis son
  espace (`User.twoFactorEnabled`), toujours par mail.

## Usage

```ts
// AuthModule
TwoFactorModule.forRoot({
  prismaProvider: PrismaService,
  trustHours: 18,
  adminTrustHours: 9,
  totpIssuer: 'OD Project',
  encryption: encryptionOptionsFromEnv(),
})

// AppModule — brancher le handler dans l'outbox
OutboxModule.forRoot({ prismaProvider: PrismaService, handlers: [..., UserTwoFactorCodeHandler] })
```

Requis : `MailerModule.forRoot(...)` et `OutboxModule.forRoot(...)` globaux, schéma
Prisma avec `TwoFactorCode`, `TrustedDevice`, `TotpCredential` et les colonnes
`User.twoFactorEnabled` / `User.twoFactorMethod`.

## API exportée

- **`TwoFactorService`** — `isRequired(user)` (admin, ou option activée),
  `isMandatory(user)` (admin), `methodFor(user)` (`TOTP` pour un admin qui a
  confirmé une application, `EMAIL` sinon), `requiresTotpEnrollment(user)` (admin
  qui n'a pas encore d'application confirmée), `issueLoginCode(recipient)` (code
  du login, méthode EMAIL : rend `sent`, `already-sent` quand un code encore
  utilisable existe, sans rien envoyer ni annuler ce code, ou `quota-reached`),
  `issueCode(recipient, tx?)` (renvoi demandé : nouveau code, les précédents
  invalidés ; renvoie `false` sans rien envoyer au-delà du plafond quotidien),
  `verify(user, otp)` (selon la méthode ; renvoie `valid` avec `via` `email` ou
  `totp`, `invalid` ou `locked`), `onAccountUnblocked(userId, tx?)` (remet à zéro
  les échecs TOTP).
- **`TotpService`** — `startEnrollment(user)` (admin seulement : nouveau secret,
  rendu une fois avec l'URI `otpauth://` du QR code ; relancer remplace le secret
  en attente), `confirmEnrollment(userId, otp)` (premier code ; passe le compte en
  TOTP), `startReplacement(user, otp)` (changement de téléphone : code de
  l'application ACTUELLE, puis nouveau secret en attente dans `pendingSecret`),
  `confirmReplacement(userId, otp)` (code de la NOUVELLE application, qui remplace
  l'ancienne), `verify(userId, otp)`, `remove(userId, tx?)` (sans code :
  réinitialisation par un super administrateur ou par la commande serveur),
  `isEnabled`, `resetFailures`.
- **`TwoFactorCodeService`** — codes par mail : génération, hash SHA-256,
  expiration, essais.
- **`TrustedDeviceService`** — `trust(user)` rend un jeton aléatoire de 256 bits
  (seul son hash est stocké) et sa durée (`ttlMsFor(role)`), `isTrusted(userId,
  token)`, `revokeAll(userId, tx?)`.
- **`TwoFactorResendRateLimiter`** — un renvoi par minute et par compte (en
  mémoire, `PerKeyRateLimiter` de `nest-mailer`).
- **`UserTwoFactorCodeHandler`** — handler outbox `USER_TWO_FACTOR_CODE`, mail HTML
  avec le code, sans lien.
- **Exceptions** (chacune avec un `errorCode` stable) :
  `InvalidTwoFactorCodeException` (`INVALID_TWO_FACTOR_CODE`, 400),
  `TwoFactorMandatoryException` (`TWO_FACTOR_MANDATORY`, 403),
  `InvalidTotpCodeException` (`INVALID_TOTP_CODE`, 400),
  `TotpAlreadyEnabledException` (`TOTP_ALREADY_ENABLED`, 409),
  `TotpNotEnabledException` (`TOTP_NOT_ENABLED`, 409),
  `TotpAdminOnlyException` (`TOTP_ADMIN_ONLY`, 403),
  `TotpEnrollmentRequiredException` (`TOTP_ENROLLMENT_REQUIRED`, 403),
  `TwoFactorResendUnavailableException` (`TWO_FACTOR_RESEND_UNAVAILABLE`, 400).

## Règles

### Code par mail

| Règle | Valeur |
|---|---|
| Durée de vie d'un code | 5 minutes |
| Essais par code | 3, décomptés **avant** la comparaison (écriture conditionnelle) |
| Codes par compte sur 24 h | 5 (soit 15 essais par jour au plus) |
| Consommation | conditionnelle : deux requêtes simultanées ne réussissent pas toutes les deux |

### Application d'authentification (TOTP)

| Règle | Valeur |
|---|---|
| Algorithme | RFC 6238 : HMAC-SHA1, 6 chiffres, pas de 30 s (implémenté avec `node:crypto`, vérifié sur les vecteurs des RFC 4226 et 6238) |
| Secret | 160 bits aléatoires, base32, **chiffré GCM** en base (`TotpCredential.secret` et `pendingSecret`, couverts par `pnpm reencrypt`) |
| Fenêtre | ±1 pas (±30 s de décalage d'horloge) |
| Anti-rejeu | dernier pas accepté enregistré par écriture conditionnelle : un code ne sert qu'une fois |
| Échecs | 5 consécutifs au plus, décomptés **avant** la comparaison par une écriture conditionnelle atomique ; au plafond, `locked` : l'app fait passer le compte en récupération de connexion |
| Activation | en deux temps : secret, puis premier code correct ; deux activations simultanées n'en créent jamais deux |
| Remplacement | mot de passe (vérifié par l'app) et code de l'application actuelle, puis code de la nouvelle ; l'ancienne reste valable jusqu'à la confirmation |
| Repli sur le mail | aucun une fois le TOTP actif (sinon la boîte mail suffirait à le contourner) |

### Appareils de confiance

| Règle | Valeur |
|---|---|
| Dispense d'un utilisateur | 18 h par défaut (`trustHours`) |
| Dispense d'un administrateur | 9 h par défaut (`adminTrustHours`) |

Le jeton d'appareil de confiance est dédié : l'identifiant d'appareil du journal
d'audit, falsifiable, ne dispense jamais du second facteur. Les dispenses expirées
d'un compte sont purgées à chaque nouvelle dispense ; celles des comptes inactifs
partent avec la purge quotidienne de web-back.

**Ce que le package ne fait pas** (rôle de l'app) : vérifier le mot de passe, signer
le jeton de défi qui relie le mot de passe à la saisie du code, ouvrir la session,
poser le jeton de confiance chez le client, refuser l'administration à un admin qui
doit activer son application, bloquer le compte quand `verify` répond `locked`,
révoquer les dispenses quand il le faut (mot de passe changé, déblocage,
désactivation, activation, remplacement ou retrait du TOTP, réutilisation d'un
refresh token), journaliser.

## Téléphone perdu

1. Un **super administrateur** réinitialise son TOTP depuis le panel, avec son
   propre mot de passe. Les sessions de l'admin sont fermées et il est prévenu par
   mail ; il se reconnecte par code mail, puis doit activer une nouvelle
   application.
2. Pour un super administrateur, ou s'il n'y en a pas d'autre : sur le serveur,
   `pnpm admin:reset-totp <email>` (mode commande de web-back,
   `apps/web-back/src/features/admin/admin.cli.ts`) fait la même chose et
   journalise `TOTP_RESET_BY_ADMIN`.

Changement de téléphone sans perte : l'administrateur remplace lui-même son
application (mot de passe et code de l'application actuelle).

Le second facteur par mail ne protège pas contre une boîte mail compromise : elle
permet déjà de réinitialiser le mot de passe. Il protège contre un mot de passe volé
ou réutilisé. Le TOTP protège aussi contre une boîte mail compromise, tant que le
téléphone ne l'est pas.

---

# English version

**Login second factor**, shared by web-back and mobile-back. After a correct
password, the session only opens once a second code is entered:

- **by email** (`EMAIL` method): a 6-digit code is sent;
- **by authenticator app** (`TOTP` method, administrators): the code shown by
  Google Authenticator, Aegis, 1Password…

The device is then exempted from the code: **18 h** for a user, **9 h** for an
administrator.

- **Administrators**: authenticator app **required**. The email code only serves
  for their first login and after their TOTP is reset; they must then enroll an app
  before reaching the administration (`requiresTotpEnrollment`,
  `TOTP_ENROLLMENT_REQUIRED`). No going back to email, no backup codes.
- **Users**: disabled by default, enabled by the user from their account
  (`User.twoFactorEnabled`), always by email.

## Usage

```ts
// AuthModule
TwoFactorModule.forRoot({
  prismaProvider: PrismaService,
  trustHours: 18,
  adminTrustHours: 9,
  totpIssuer: 'OD Project',
  encryption: encryptionOptionsFromEnv(),
})

// AppModule — register the handler in the outbox
OutboxModule.forRoot({ prismaProvider: PrismaService, handlers: [..., UserTwoFactorCodeHandler] })
```

Required: global `MailerModule.forRoot(...)` and `OutboxModule.forRoot(...)`, Prisma
schema with `TwoFactorCode`, `TrustedDevice`, `TotpCredential` and the
`User.twoFactorEnabled` / `User.twoFactorMethod` columns.

## Exported API

- **`TwoFactorService`** — `isRequired(user)` (admin, or option enabled),
  `isMandatory(user)` (admin), `methodFor(user)` (`TOTP` for an admin who confirmed
  an app, `EMAIL` otherwise), `requiresTotpEnrollment(user)` (admin without a
  confirmed app yet), `issueLoginCode(recipient)` (login code, EMAIL method:
  returns `sent`, `already-sent` when a still usable code exists, without sending
  anything or cancelling that code, or `quota-reached`), `issueCode(recipient,
  tx?)` (requested resend: new code, previous ones invalidated; returns `false`
  without sending anything past the daily cap), `verify(user, otp)` (according to
  the method; returns `valid` with `via` `email` or `totp`, `invalid` or `locked`),
  `onAccountUnblocked(userId, tx?)` (resets the TOTP failures).
- **`TotpService`** — `startEnrollment(user)` (admins only: new secret, returned
  once with the `otpauth://` URI of the QR code; starting again replaces the
  pending secret), `confirmEnrollment(userId, otp)` (first code; switches the
  account to TOTP), `startReplacement(user, otp)` (new phone: code of the CURRENT
  app, then a new secret pending in `pendingSecret`), `confirmReplacement(userId,
  otp)` (code of the NEW app, which replaces the old one), `verify(userId, otp)`,
  `remove(userId, tx?)` (no code: reset by a super administrator or by the server
  command), `isEnabled`, `resetFailures`.
- **`TwoFactorCodeService`** — email codes: generation, SHA-256 hash, expiry,
  attempts.
- **`TrustedDeviceService`** — `trust(user)` returns a random 256-bit token (only
  its hash is stored) and its lifetime (`ttlMsFor(role)`), `isTrusted(userId,
  token)`, `revokeAll(userId, tx?)`.
- **`TwoFactorResendRateLimiter`** — one resend per minute per account (in memory, `PerKeyRateLimiter` from `nest-mailer`).
- **`UserTwoFactorCodeHandler`** — `USER_TWO_FACTOR_CODE` outbox handler, HTML email
  with the code, no link.
- **Exceptions** (each with a stable `errorCode`):
  `InvalidTwoFactorCodeException` (`INVALID_TWO_FACTOR_CODE`, 400),
  `TwoFactorMandatoryException` (`TWO_FACTOR_MANDATORY`, 403),
  `InvalidTotpCodeException` (`INVALID_TOTP_CODE`, 400),
  `TotpAlreadyEnabledException` (`TOTP_ALREADY_ENABLED`, 409),
  `TotpNotEnabledException` (`TOTP_NOT_ENABLED`, 409),
  `TotpAdminOnlyException` (`TOTP_ADMIN_ONLY`, 403),
  `TotpEnrollmentRequiredException` (`TOTP_ENROLLMENT_REQUIRED`, 403),
  `TwoFactorResendUnavailableException` (`TWO_FACTOR_RESEND_UNAVAILABLE`, 400).

## Rules

### Email code

| Rule | Value |
|---|---|
| Code lifetime | 5 minutes |
| Attempts per code | 3, counted **before** the comparison (conditional write) |
| Codes per account over 24 h | 5 (at most 15 attempts a day) |
| Consumption | conditional: two concurrent requests never both succeed |

### Authenticator app (TOTP)

| Rule | Value |
|---|---|
| Algorithm | RFC 6238: HMAC-SHA1, 6 digits, 30 s step (implemented with `node:crypto`, checked against the RFC 4226 and 6238 vectors) |
| Secret | 160 random bits, base32, **GCM-encrypted** in the database (`TotpCredential.secret` and `pendingSecret`, covered by `pnpm reencrypt`) |
| Window | ±1 step (±30 s clock drift) |
| Replay protection | last accepted step stored by a conditional write: a code only works once |
| Failures | at most 5 in a row, counted **before** the comparison by an atomic conditional write; at the cap, `locked`: the app puts the account into login recovery |
| Enrollment | two steps: secret, then a first correct code; two concurrent enrollments never create two credentials |
| Replacement | password (checked by the app) and a code of the current app, then a code of the new one; the old app keeps working until the confirmation |
| Fallback to email | none once TOTP is on (otherwise the mailbox alone would bypass it) |

### Trusted devices

| Rule | Value |
|---|---|
| User exemption | 18 h by default (`trustHours`) |
| Administrator exemption | 9 h by default (`adminTrustHours`) |

The trusted-device token is dedicated: the audit log device id, which can be forged,
never exempts from the second factor. An account's expired exemptions are purged on
each new exemption; those of inactive accounts are removed by web-back's daily purge.

**What the package does not do** (the app's job): check the password, sign the
challenge token that ties the password to the code entry, open the session, hand the
trust token to the client, refuse the administration to an admin who must enroll an
app, block the account when `verify` answers `locked`, revoke exemptions when needed
(password changed, unblock, disabling, TOTP enabled, replaced or removed, refresh
token reuse), write the audit log.

## Lost phone

1. A **super administrator** resets their TOTP from the panel, with their own
   password. The admin's sessions are closed and they are warned by email; they
   log in again with an email code, then must enroll a new app.
2. For a super administrator, or when there is no other one: on the server,
   `pnpm admin:reset-totp <email>` (web-back command mode,
   `apps/web-back/src/features/admin/admin.cli.ts`) does the same and logs
   `TOTP_RESET_BY_ADMIN`.

Changing phones without losing the old one: the administrator replaces the app
themselves (password and a code of the current app).

An email second factor does not protect against a compromised mailbox: it already
allows resetting the password. It protects against a stolen or reused password.
TOTP also protects against a compromised mailbox, as long as the phone is not.
