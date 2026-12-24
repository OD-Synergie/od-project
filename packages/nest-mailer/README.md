# @od-project/nest-mailer

> 🇬🇧 [English version below](#english-version)

Module Nest dynamique exposant un `MailerPort` — abstraction d'envoi d'email
derrière trois adapters interchangeables.

## Usage

```ts
import { MailerModule } from '@od-project/nest-mailer';

@Module({
  imports: [
    MailerModule.forRoot({
      adapter: 'brevo',
      apiKey: process.env.BREVO_API_KEY!,
      fromEmail: process.env.BREVO_FROM_EMAIL!,
      fromName: process.env.BREVO_FROM_NAME!,
    }),
  ],
})
export class AppModule {}
```

Le module est `global: true` — toute feature peut injecter
`@Inject(MAILER_PORT) mailer: MailerPort` sans réimporter le module.

## Adapters

| `adapter` | Usage | Détail |
|---|---|---|
| `'brevo'` | Production / staging | POST direct vers `https://api.brevo.com/v3/smtp/email` via `fetch` natif — **pas de SDK**. Options : `apiKey`, `fromEmail`, `fromName`, `baseUrl?`, `fetchImpl?` (injectable pour les tests), `timeoutMs?` (délai maximal d'un appel, défaut 10 s). `BrevoApiError.permanent` est vrai pour un 4xx hors 429 : l'outbox ne rejoue pas. |
| `'in-memory'` | Tests (Vitest, Playwright, Detox) | Collecte chaque envoi dans `sent`, expose `lastSent` + `reset()`, aucun appel réseau, déterministe. |
| `'custom'` | Tests fins, fakes spécifiques | `{ adapter: 'custom', instance: monMailerPort }` — injection directe d'une instance. |

```ts
// Test : récupérer l'InMemoryMailer pour asserter sur les envois
const mailer = app.get<MailerPort>(MAILER_PORT) as InMemoryMailer;
expect(mailer.sent).toHaveLength(1);
expect(mailer.lastSent?.to).toBe('user@example.com');
```

## API (`MailerPort`)

```ts
interface MailerPort {
  send(params: MailerSendParams): Promise<MailerSendResult>;
}
```

`MailerSendParams` : destinataire(s), sujet, HTML (les handlers outbox
consommateurs — `nest-email-verification`, `nest-password-reset`,
`nest-login-recovery` — construisent le HTML inline eux-mêmes).

## Limiteur de renvoi (`PerKeyRateLimiter`)

Une demande par minute et par clé, en mémoire (une seule instance) :
`tryAcquire(valeur)` renvoie `false` dans la fenêtre sans la décaler, `reset()`
vide les compteurs, au plus 10 000 clés (la plus ancienne est évincée). La clé
est la valeur reçue, ou celle que calcule la fonction passée au constructeur :
`hashedEmailKey` (SHA-256 de l'adresse en minuscules, sans espaces autour) pour
ne garder aucune adresse en clair. Base des limiteurs de
`nest-email-verification`, `nest-password-reset`, `nest-login-recovery` (par
email) et `nest-two-factor` (par compte).

## Qui consomme ce package

`apps/web-back`, `apps/mobile-back` — câblé une seule fois dans
`AppModule`, consommé ensuite par les handlers outbox de
`@od-project/nest-email-verification`, `@od-project/nest-password-reset`,
`@od-project/nest-login-recovery`.

## Développement

```bash
pnpm build      # dual CJS/ESM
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

---

# English version

## @od-project/nest-mailer

Dynamic Nest module exposing a `MailerPort` — an email-sending abstraction behind three interchangeable adapters.

### Usage

```ts
import { MailerModule } from '@od-project/nest-mailer';

@Module({
  imports: [
    MailerModule.forRoot({
      adapter: 'brevo',
      apiKey: process.env.BREVO_API_KEY!,
      fromEmail: process.env.BREVO_FROM_EMAIL!,
      fromName: process.env.BREVO_FROM_NAME!,
    }),
  ],
})
export class AppModule {}
```

The module is `global: true` — any feature can inject `@Inject(MAILER_PORT) mailer: MailerPort` without re-importing the module.

### Adapters

| `adapter` | Usage | Detail |
|---|---|---|
| `'brevo'` | Production / staging | Direct POST to `https://api.brevo.com/v3/smtp/email` via native `fetch` — **no SDK**. Options: `apiKey`, `fromEmail`, `fromName`, `baseUrl?`, `fetchImpl?` (injectable for tests), `timeoutMs?` (maximum duration of a call, default 10 s). `BrevoApiError.permanent` is true for a 4xx except 429: the outbox does not retry. |
| `'in-memory'` | Tests (Vitest, Playwright, Detox) | Collects every send in `sent`, exposes `lastSent` + `reset()`, no network call, deterministic. |
| `'custom'` | Fine-grained tests, specific fakes | `{ adapter: 'custom', instance: myMailerPort }` — direct injection of an instance. |

```ts
// Test: get the InMemoryMailer to assert on sends
const mailer = app.get<MailerPort>(MAILER_PORT) as InMemoryMailer;
expect(mailer.sent).toHaveLength(1);
expect(mailer.lastSent?.to).toBe('user@example.com');
```

### API (`MailerPort`)

```ts
interface MailerPort {
  send(params: MailerSendParams): Promise<MailerSendResult>;
}
```

`MailerSendParams`: recipient(s), subject, HTML (the consuming outbox handlers — `nest-email-verification`, `nest-password-reset`, `nest-login-recovery` — build the HTML inline themselves).

### Resend limiter (`PerKeyRateLimiter`)

One request per minute and per key, in memory (single instance): `tryAcquire(value)` returns `false` within the window without moving it, `reset()` clears the counters, at most 10,000 keys (the oldest is evicted). The key is the value received, or the one computed by the function given to the constructor: `hashedEmailKey` (SHA-256 of the lowercased, trimmed address) keeps no address in clear. Base of the limiters of `nest-email-verification`, `nest-password-reset`, `nest-login-recovery` (per email) and `nest-two-factor` (per account).

### Who consumes this package

`apps/web-back`, `apps/mobile-back` — wired once in `AppModule`, then consumed by the outbox handlers of `@od-project/nest-email-verification`, `@od-project/nest-password-reset`, `@od-project/nest-login-recovery`.

### Development

```bash
pnpm build      # dual CJS/ESM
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
