# @od-project/nest-audit

> 🇬🇧 [English version below](#english-version)

**Journal d'audit** (qui a fait quoi, quand, depuis quelle IP) mutualisé entre
`apps/web-back` et `apps/mobile-back`, plus les mails d'alerte au titulaire :
« nouvelle connexion » et changements de sécurité.

## Usage

```ts
// AppModule (module global : AuditService / LoginTracker injectables partout)
AuditModule.forRoot({
  prismaProvider: PrismaService,
  source: 'web', // 'mobile' côté mobile-back
  encryption: encryptionOptionsFromEnv(),
  retentionDays: Number(process.env.AUDIT_RETENTION_DAYS ?? 365),
});

// brancher les handlers des alertes dans l'outbox, dans CHAQUE back (l'outbox
// est partagée : un événement sans handler passe en FAILED)
OutboxModule.forRoot({
  prismaProvider: PrismaService,
  handlers: [UserNewDeviceHandler, UserSecurityNoticeHandler /* , … */],
});
```

Requis côté consumer : schéma Prisma avec `AuditLog`, `BLIND_INDEX_KEY` (toujours
requise, pour l'index d'IP), `MailerModule` et `OutboxModule` globaux.

## API exportée

- **`AuditService`**
  - `record({ action, actorUserId?, targetUserId?, ip?, deviceId? })` : écrit une
    ligne. **Ne lève jamais** (une panne du journal ne doit pas bloquer une
    connexion ; l'erreur est loguée).
  - `ipHashFor(ip)` / `deviceHashFor(deviceId)` : blind index pour retrouver les
    lignes d'une IP ou d'un appareil.
  - `purgeExpired()` : purge de rétention, `@Cron('30 3 * * *')`.
- **`AuditAction`** : liste **fermée** des actions (SIGNUP, LOGIN_SUCCESS/FAILED,
  LOGOUT, EMAIL_VERIFIED, PASSWORD_RESET(_REQUESTED), LOGIN_RECOVERY_*,
  REFRESH_TOKEN_REUSE, ACCOUNT_DELETED, ADMIN_CREATED/ACTIVATED/REVOKED,
  ADMIN_INVITATION_RESENT, ACCOUNT_BLOCKED/UNBLOCKED, LOGIN_RECOVERY_FAILED,
  RGPD_CONSENT_UPDATED, NEW_DEVICE_ALERT_SENT,
  TWO_FACTOR_ENABLED/DISABLED/FAILED, TOTP_ENABLED/REPLACED/RESET_BY_ADMIN,
  SUPER_ADMIN_GRANTED/REVOKED). Jamais de chaîne libre dans les controllers.
- **`LoginTracker.recordLogin({ action, user, ip, deviceId })`** : remplace
  `audit.record` pour `LOGIN_SUCCESS` / `LOGIN_RECOVERY_SUCCESS`. Évalue **avant**
  d'écrire la ligne si ni l'appareil ni l'IP n'ont jamais servi à se connecter à
  ce compte ; si oui, journalise puis enqueue `USER_NEW_DEVICE_LOGIN` dans l'outbox.
  Jamais d'alerte à la toute première connexion, ni sans signal (ni IP ni
  appareil), et au plus **1 alerte par heure et par compte** (via
  `NEW_DEVICE_ALERT_SENT`). Ne lève jamais.
- **`UserNewDeviceHandler`** : handler outbox du mail « nouvelle connexion ».
- **`SecurityNotifier.notify(user, kind)`** : met dans l'outbox un mail d'alerte
  `USER_SECURITY_NOTICE` pour le titulaire du compte, après un changement de
  sécurité (`SecurityNoticeKind` : `TOTP_ENABLED`, `TOTP_REPLACED`, `TOTP_RESET`,
  `ACCOUNT_UNBLOCKED_BY_ADMIN`, `ADMIN_REVOKED`, `TWO_FACTOR_DISABLED`). Ne lève
  jamais ; à appeler après l'action, hors de sa transaction.
- **`UserSecurityNoticeHandler`** : handler outbox de ces mails (ce qui s'est
  passé, quand, depuis où, et quoi faire si ce n'est pas le titulaire ; pas de
  lien de réinitialisation pour un compte révoqué, qui n'existe plus).

## Choix de conception

- **IP chiffrée** (GCM, non déterministe) ; `ipHash` = blind index
  (`purpose: 'ip'`). IPv4-mappée (`::ffff:1.2.3.4`) normalisée avant index.
- **Appareil** : seul `deviceHash` (blind index `purpose: 'device'`) d'un jeton
  aléatoire fourni par le client est stocké — cookie `__device` HttpOnly (2 ans)
  côté web, en-tête `X-Device-Id` côté mobile. Falsifiable : sert à reconnaître un
  appareil habituel, jamais de preuve d'identité.
- **Pas de clé étrangère vers `User`, volontairement** : les lignes survivent à la
  suppression du compte (traçabilité) jusqu'à la purge de rétention
  (`AUDIT_RETENTION_DAYS`, défaut 365 j). Aucune identité (nom, email) dans le
  journal, seulement des `userId`.
- La rotation de `ENCRYPTION_KEY` est couverte par `@od-project/reencryption`
  (colonne `ip`).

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

## Ressources

- [docs/ARCHITECTURE.md](../../docs/ARCHITECTURE.md)

---

# English version

## @od-project/nest-audit

**Audit log** (who did what, when, from which IP) shared between `apps/web-back` and `apps/mobile-back`, plus the alert emails to the account holder: "new login" and security changes.

### Usage

```ts
// AppModule (global module: AuditService / LoginTracker injectable anywhere)
AuditModule.forRoot({
  prismaProvider: PrismaService,
  source: 'web', // 'mobile' on mobile-back
  encryption: encryptionOptionsFromEnv(),
  retentionDays: Number(process.env.AUDIT_RETENTION_DAYS ?? 365),
});

// plug the alert handlers into the outbox, in EACH back (the outbox is shared:
// an event without a handler goes FAILED)
OutboxModule.forRoot({
  prismaProvider: PrismaService,
  handlers: [UserNewDeviceHandler, UserSecurityNoticeHandler /* , … */],
});
```

Required on the consumer side: Prisma schema with `AuditLog`, `BLIND_INDEX_KEY` (always required, for the IP index), global `MailerModule` and `OutboxModule`.

### Exported API

- **`AuditService`**
  - `record({ action, actorUserId?, targetUserId?, ip?, deviceId? })`: writes a row. **Never throws** (a journal failure must not block a login; the error is logged).
  - `ipHashFor(ip)` / `deviceHashFor(deviceId)`: blind index to find the rows of an IP or a device.
  - `purgeExpired()`: retention purge, `@Cron('30 3 * * *')`.
- **`AuditAction`**: **closed** list of actions (SIGNUP, LOGIN_SUCCESS/FAILED, LOGOUT, EMAIL_VERIFIED, PASSWORD_RESET(_REQUESTED), LOGIN_RECOVERY_*, REFRESH_TOKEN_REUSE, ACCOUNT_DELETED, ADMIN_CREATED/ACTIVATED/REVOKED, ADMIN_INVITATION_RESENT, ACCOUNT_BLOCKED/UNBLOCKED, LOGIN_RECOVERY_FAILED, RGPD_CONSENT_UPDATED, NEW_DEVICE_ALERT_SENT, TWO_FACTOR_ENABLED/DISABLED/FAILED, TOTP_ENABLED/REPLACED/RESET_BY_ADMIN, SUPER_ADMIN_GRANTED/REVOKED). Never a free-form string in the controllers.
- **`LoginTracker.recordLogin({ action, user, ip, deviceId })`**: replaces `audit.record` for `LOGIN_SUCCESS` / `LOGIN_RECOVERY_SUCCESS`. Evaluates **before** writing the row whether neither the device nor the IP has ever been used to log in to this account; if so, it logs then enqueues `USER_NEW_DEVICE_LOGIN` in the outbox. Never an alert on the very first login, nor without a signal (neither IP nor device), and at most **1 alert per hour per account** (via `NEW_DEVICE_ALERT_SENT`). Never throws.
- **`UserNewDeviceHandler`**: outbox handler for the "new login" email.
- **`SecurityNotifier.notify(user, kind)`**: enqueues a `USER_SECURITY_NOTICE` alert email for the account holder after a security change (`SecurityNoticeKind`: `TOTP_ENABLED`, `TOTP_REPLACED`, `TOTP_RESET`, `ACCOUNT_UNBLOCKED_BY_ADMIN`, `ADMIN_REVOKED`, `TWO_FACTOR_DISABLED`). Never throws; call it after the action, outside its transaction.
- **`UserSecurityNoticeHandler`**: outbox handler for these emails (what happened, when, from where, and what to do if it was not the holder; no reset link for a revoked account, which no longer exists).

### Design choices

- **Encrypted IP** (GCM, non-deterministic); `ipHash` = blind index (`purpose: 'ip'`). IPv4-mapped addresses (`::ffff:1.2.3.4`) are normalized before indexing.
- **Device**: only the `deviceHash` (blind index `purpose: 'device'`) of a random token supplied by the client is stored — `__device` HttpOnly cookie (2 years) on web, `X-Device-Id` header on mobile. Forgeable: used to recognize a usual device, never as proof of identity.
- **No foreign key to `User`, deliberately**: rows survive account deletion (traceability) until the retention purge (`AUDIT_RETENTION_DAYS`, default 365 days). No identity (name, email) in the log, only `userId`s.
- `ENCRYPTION_KEY` rotation is covered by `@od-project/reencryption` (`ip` column).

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

### Resources

- [docs/ARCHITECTURE.md](../../docs/ARCHITECTURE.md)
