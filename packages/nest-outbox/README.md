# @od-project/nest-outbox

> 🇬🇧 [English version below](#english-version)

Pattern **outbox** Postgres générique — garantit qu'un effet de bord externe
(envoi de mail, futur webhook, futur paiement) est déclenché **au moins une
fois** après qu'une mutation métier a committé, sans dépendre d'un broker de
message externe.

## Pourquoi Postgres plutôt que BullMQ/RabbitMQ

Aucune infra supplémentaire à opérer/monitorer ; l'événement est écrit dans
la **même transaction** que la mutation métier (atomicité garantie par
Postgres, pas de "mutation réussie mais event perdu"). Suffisant pour le
volume actuel du projet.

Alternatives écartées : RabbitMQ / Kafka (overkill pour un monolithe à faible
volume) ; BullMQ + Redis (valable, mais ajoute un service) ; `EventEmitter`
in-process (aucune durabilité, inadapté à un effet critique comme un mail).

**Signaux qui justifieraient de migrer vers BullMQ / RabbitMQ** : plus de
~10 000 événements par jour (le polling Postgres devient inefficace), besoin de
planification complexe (jobs différés, cron par événement), plusieurs services
consommateurs des mêmes événements, ou latence critique (le polling ajoute
~5 s, contre quelques ms avec un broker).

## Usage

```ts
import { OutboxModule } from '@od-project/nest-outbox';

@Module({
  imports: [
    OutboxModule.forRoot({
      prismaProvider: PrismaService,
      handlers: [UserEmailVerificationCodeHandler, UserPasswordResetHandler],
    }),
  ],
})
export class AppModule {}
```

`prismaProvider` : classe du `PrismaService` du consumer (injectée via
`useExisting`, partage la même connexion). `handlers` : classes
`@Injectable()` implémentant `OutboxHandler` — un handler par `type`
d'événement. Le module importe `ScheduleModule.forRoot()`
**automatiquement**. `global: true` : `OutboxService` injectable partout
sans réimport.

### Enqueue (transactionnel)

```ts
await this.prisma.$transaction(async (tx) => {
  const user = await tx.user.create({ data: { ... } });
  await this.outbox.enqueue('USER_EMAIL_VERIFICATION', { userId: user.id }, tx);
});
```

### Handler

```ts
@Injectable()
export class UserEmailVerificationCodeHandler implements OutboxHandler<{ userId: string }> {
  readonly type = 'USER_EMAIL_VERIFICATION';
  async handle(payload: { userId: string }): Promise<void> { /* ... */ }
}
```

**Idempotence** : un handler peut être rejoué (crash entre side-effect
réussi et marquage `DONE` → l'event reste `PENDING`). Le concevoir
idempotent, ou accepter le risque de doublon quand c'est acceptable (ex. un
mail de vérification envoyé deux fois au pire).

## Fonctionnement du processor

- Polling `@Interval(5000)`, claim batch via
  `UPDATE ... FOR UPDATE SKIP LOCKED` (pas de double-traitement concurrent).
- Retry avec backoff exponentiel, **5 essais max**. Une erreur qui porte
  `permanent: true` (`isPermanentFailure`, ex. une requête refusée par le
  provider : 4xx hors 429 côté Brevo) passe en `FAILED` tout de suite, sans
  nouvelle tentative.
- Visibility timeout **5 min** (un event `PROCESSING` bloqué plus longtemps
  est considéré abandonné et repris).
- Cleanup quotidien `@Cron('0 3 * * *')` : purge des events `DONE` **et
  `FAILED`** de plus de 30 jours.

## Payload chiffré

Le payload est chiffré en AES-GCM à l'enqueue (enveloppe `{ userId, __enc }`) et
déchiffré par le processor avant d'appeler le handler. `userId` reste lisible en
clair : il sert à la cascade ci-dessous. Le payload est conservé jusqu'à la
purge à 30 jours (jamais vidé avant) : chiffré en production
(`ENABLE_DATA_ENCRYPTION=true` imposé par la validation d'environnement), lisible
en dev quand le chiffrement est désactivé (les E2E relisent ainsi les codes émis).
Les payloads sont aussi couverts par la rotation de clé
([packages/reencryption](../reencryption/README.md)).

## Suppression d'un utilisateur

`OutboxService.deletePendingByUserId(userId, tx)` supprime les événements encore
en attente d'un utilisateur. L'appelant (`UsersService.deleteUser`) l'exécute
**avant** `user.delete`, dans la même transaction : sans cela, un mail serait
envoyé à un compte supprimé. La table `outbox` n'a pas de clé étrangère vers
`User`, c'est ce `userId` en clair qui permet cette purge.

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
pnpm test:mutation      # Stryker — cf. stryker.config.mjs, score 100%
```

Toute la logique de traitement est couverte (claim, dispatch, transitions
`DONE`/`FAILED`/`PENDING`, backoff, alertes ops, ciblage de ligne). Les
messages de log purs et la string SQL du `$queryRaw` du claim batch (Prisma
mocké en unitaire, correctness vérifiée par les E2E contre un vrai Postgres)
sont explicitement neutralisés via des `// Stryker disable next-line`
ciblés dans `outbox.processor.ts`.

## Ressources

- [docs/ARCHITECTURE.md](../../docs/ARCHITECTURE.md)

---

# English version

## @od-project/nest-outbox

Generic Postgres **outbox** pattern — guarantees that an external side effect (email sending, future webhook, future payment) is triggered **at least once** after a business mutation has committed, without depending on an external message broker.

### Why Postgres rather than BullMQ/RabbitMQ

No extra infrastructure to operate/monitor; the event is written in the **same transaction** as the business mutation (atomicity guaranteed by Postgres, no "mutation succeeded but event lost"). Enough for the project's current volume.

Alternatives ruled out: RabbitMQ / Kafka (overkill for a low-volume monolith); BullMQ + Redis (valid, but adds a service); in-process `EventEmitter` (no durability, unsuited to a critical effect like an email).

**Signals that would justify migrating to BullMQ / RabbitMQ**: more than ~10,000 events per day (Postgres polling becomes inefficient), need for complex scheduling (delayed jobs, cron per event), several services consuming the same events, or critical latency (polling adds ~5 s, versus a few ms with a broker).

### Usage

```ts
import { OutboxModule } from '@od-project/nest-outbox';

@Module({
  imports: [
    OutboxModule.forRoot({
      prismaProvider: PrismaService,
      handlers: [UserEmailVerificationCodeHandler, UserPasswordResetHandler],
    }),
  ],
})
export class AppModule {}
```

`prismaProvider`: the consumer's `PrismaService` class (injected via `useExisting`, shares the same connection). `handlers`: `@Injectable()` classes implementing `OutboxHandler` — one handler per event `type`. The module imports `ScheduleModule.forRoot()` **automatically**. `global: true`: `OutboxService` is injectable anywhere without re-importing.

#### Enqueue (transactional)

```ts
await this.prisma.$transaction(async (tx) => {
  const user = await tx.user.create({ data: { ... } });
  await this.outbox.enqueue('USER_EMAIL_VERIFICATION', { userId: user.id }, tx);
});
```

#### Handler

```ts
@Injectable()
export class UserEmailVerificationCodeHandler implements OutboxHandler<{ userId: string }> {
  readonly type = 'USER_EMAIL_VERIFICATION';
  async handle(payload: { userId: string }): Promise<void> { /* ... */ }
}
```

**Idempotence**: a handler can be replayed (crash between a successful side effect and the `DONE` marking → the event stays `PENDING`). Design it idempotent, or accept the risk of a duplicate when it is acceptable (e.g. a verification email sent twice at worst).

### How the processor works

- `@Interval(5000)` polling, batch claim via `UPDATE ... FOR UPDATE SKIP LOCKED` (no concurrent double-processing).
- Retry with exponential backoff, **5 attempts max**. An error carrying
  `permanent: true` (`isPermanentFailure`, e.g. a request refused by the provider:
  4xx except 429 for Brevo) goes to `FAILED` at once, without retrying.
- **5 min** visibility timeout (a `PROCESSING` event stuck longer is considered abandoned and picked up again).
- Daily cleanup `@Cron('0 3 * * *')`: purges `DONE` **and `FAILED`** events older than 30 days.

### Encrypted payload

The payload is AES-GCM encrypted at enqueue (envelope `{ userId, __enc }`) and decrypted by the processor before calling the handler. `userId` stays readable in plaintext: it is used for the cascade below. The payload is kept until the 30-day purge (never emptied before): encrypted in production (`ENABLE_DATA_ENCRYPTION=true` enforced by the environment validation), readable in dev when encryption is disabled (so E2E tests can read the issued codes). Payloads are also covered by key rotation ([packages/reencryption](../reencryption/README.md)).

### Deleting a user

`OutboxService.deletePendingByUserId(userId, tx)` deletes a user's still-pending events. The caller (`UsersService.deleteUser`) runs it **before** `user.delete`, in the same transaction: without it, an email would be sent to a deleted account. The `outbox` table has no foreign key to `User`; it is this plaintext `userId` that makes the purge possible.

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
pnpm test:mutation      # Stryker — see stryker.config.mjs, score 100%
```

All processing logic is covered (claim, dispatch, `DONE`/`FAILED`/`PENDING` transitions, backoff, ops alerts, row targeting). Pure log messages and the claim batch's `$queryRaw` SQL string (Prisma mocked in unit tests, correctness verified by E2E against a real Postgres) are explicitly neutralized through targeted `// Stryker disable next-line` comments in `outbox.processor.ts`.

### Resources

- [docs/ARCHITECTURE.md](../../docs/ARCHITECTURE.md)
