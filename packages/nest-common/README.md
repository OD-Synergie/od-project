# @od-project/nest-common

> 🇬🇧 [English version below](#english-version)

Socle commun aux deux backs et aux packages `nest-*` : ce qui n'appartient à aucune
fonctionnalité.

## API exportée

| Export | Rôle |
|---|---|
| `logger` | Pino. Lève hors production, et masque en production, une clé sensible (`password`, `token`…) dans un meta |
| `BusinessException` | Erreur métier : statut, `userMessage` (français), `errorCode` stable |
| `GlobalExceptionFilter` | Réponse d'erreur unique ; une erreur inattendue porte un `errorId`, retrouvé dans le journal |
| `EqualizedResponseTime` | Durée minimale de réponse (anti-énumération) |
| `throttleLimit(name)` | Limite de débit : variable d'environnement en dev, valeur imposée en production |
| `HealthModule.forRoot({ prismaProvider })` | `/health`, `/health/ready` (base), `/health/live` |
| `createEnvValidator({ extra, strongSecrets })` | Validation des variables communes et propres à l'app ; arrête le démarrage si l'une est invalide |
| `OneTimeCodeService` | Classe de base des codes à 6 chiffres (hash, 5 min, 3 essais par code, 5 codes par compte sur 24 h) |

Les quatre packages à codes (`nest-email-verification`, `nest-password-reset`,
`nest-login-recovery`, `nest-two-factor`) étendent `OneTimeCodeService` en indiquant
leur table.

## Développement

```bash
pnpm build
pnpm check
pnpm lint
pnpm test
pnpm test:mutation      # Stryker
```

---

# English version

## @od-project/nest-common

Base shared by both backs and the `nest-*` packages: what belongs to no feature.

### Exported API

| Export | Purpose |
|---|---|
| `logger` | Pino. A sensitive key (`password`, `token`…) in a meta throws outside production and is masked in production |
| `BusinessException` | Business error: status, `userMessage` (French), stable `errorCode` |
| `GlobalExceptionFilter` | Single error response; an unexpected error carries an `errorId`, found in the logs |
| `EqualizedResponseTime` | Minimum response time (anti-enumeration) |
| `throttleLimit(name)` | Rate limit: environment variable in dev, forced value in production |
| `HealthModule.forRoot({ prismaProvider })` | `/health`, `/health/ready` (database), `/health/live` |
| `createEnvValidator({ extra, strongSecrets })` | Validates common and app-specific variables; stops the startup if one is invalid |
| `OneTimeCodeService` | Base class of the 6-digit codes (hash, 5 min, 3 attempts per code, 5 codes per account per 24 h) |

The four code packages (`nest-email-verification`, `nest-password-reset`,
`nest-login-recovery`, `nest-two-factor`) extend `OneTimeCodeService` by naming their table.

### Development

```bash
pnpm build
pnpm check
pnpm lint
pnpm test
pnpm test:mutation      # Stryker
```
