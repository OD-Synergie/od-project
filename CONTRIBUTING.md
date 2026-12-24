# Contribuer

> 🇬🇧 [English version below](#english-version)

Merci de votre intérêt. Le projet est un boilerplate : les contributions qui
le gardent simple, sûr et bien testé sont les bienvenues.

## Mise en place

Prérequis, installation et lancement de la stack : [README.md](README.md).
Les conventions d'architecture et de code (feature modules NestJS, Clean
Architecture front, nommage, tests) sont décrites dans [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) et dans le README
de chaque app ([web-back](apps/web-back/README.md),
[web-front](apps/web-front/README.md), [mobile-front](apps/mobile-front/README.md)).

## Avant d'ouvrir une pull request

```bash
pnpm install
pnpm build
pnpm check     # types
pnpm format    # Prettier (la CI lance pnpm format:check)
pnpm lint      # signale seulement ; pnpm lint:fix corrige
pnpm test      # tests unitaires
```

Pour un parcours utilisateur : ajoutez ou adaptez un test E2E
(`pnpm test:e2e:web`, Playwright).

## Règles

- **Discutez d'abord** d'un changement important (nouvelle feature, nouvelle
  dépendance) dans une issue.
- **Un sujet par PR**, commits au format `type(portée): message`
  (`feat`, `fix`, `docs`, `test`, `chore`, `ci`).
- **Tests** : une correction de bug ou une feature s'accompagne de tests
  unitaires.
- **Dépendances** : versions exactes (pas de `^` ni `~`), déclarées dans le
  catalogue de `pnpm-workspace.yaml` quand elles sont partagées.
- **Langue** : commentaires et messages utilisateur en français.
- **Sécurité** : une faille se signale en privé, cf. [SECURITY.md](SECURITY.md).

## Dépendances et veille sécurité

| Besoin | Outil | Déclencheur | Règle |
|---|---|---|---|
| Mises à jour | Dependabot (`.github/dependabot.yml`) | chaque lundi, 6 h (Paris) | une PR par mise à jour ou par groupe ; majeure proposée après 90 jours |
| Alertes et correctifs de sécurité | Dependabot alerts + security updates | dès qu'une CVE touche une dépendance | à activer dans Settings > Advanced Security |
| Audit des dépendances | `pnpm audit` (workflow `Security`) | chaque lundi 6 h UTC, à la demande, push sur `main` | échec dès une vulnérabilité `high` dans les dépendances livrées (`--prod`) ou `critical` dans tout le dépôt |
| Secrets dans le dépôt | gitleaks (workflow `CI`) | push sur `develop`/`main`, chaque PR | tout l'historique, config `.gitleaks.toml` |
| CVE des images Docker | Trivy | comme l'audit | `CRITICAL` corrigeable (`--ignore-unfixed`) |
| Analyse statique | CodeQL | push, PR, chaque lundi | Security > Code scanning |
| Inventaire | SBOM CycloneDX (Trivy) | chaque lundi | artifact `sbom-cyclonedx`, 90 jours |

`pnpm audit:monthly` (`tools/monthly-audit.ts`) lance à la main `pnpm audit --audit-level
moderate` et `pnpm outdated -r`, et résume les résultats. Il passe aussi en revue les
overrides de `pnpm-workspace.yaml` : pour chacun, les paquets qui dépendent du paquet visé,
la plage qu'ils déclarent et la version qu'ils reçoivent. Un override est « utile » tant
qu'un de ces paquets pourrait recevoir une version visée, « à retirer » sinon, et « hors
plage » quand il impose une version que le paquet ne déclare pas (version exacte montée,
majeure sautée) : ses tests sont alors le seul filet. Aucun secret n'est nécessaire pour la veille : les workflows
n'utilisent que le `GITHUB_TOKEN` en lecture seule.

**Réglages GitHub à faire une fois** : Settings > Advanced Security (Dependabot
alerts et security updates, Secret scanning avec push protection, Private
vulnerability reporting utilisé par [SECURITY.md](SECURITY.md)) ; Settings > Rules :
protéger `develop` (et `main`), PR obligatoire, jobs `Format, lint and types` et
`Unit tests (…)` requis.

**Dependabot** couvre `npm` (catalogue pnpm), `docker`, `docker-compose`,
`github-actions` et `bundler` (gems iOS). Une version majeure n'est proposée qu'après
90 jours, patch et minor après 3 jours ; `@babel/*`, `@testing-library/*` et `@types/*`
arrivent groupés. **Aucune fusion automatique** : l'E2E, seul test qui détecte un build
`standalone` Next cassé, ne tourne pas sur chaque PR. Les actions GitHub sont
**épinglées par SHA** (la version en commentaire) et les images Docker en version
exacte ; le job `Node version aligned` vérifie que les Dockerfiles suivent
`.nvmrc` : une PR Dependabot sur un Dockerfile met `.nvmrc` à jour dans le même geste.

**Paquets verrouillés** (ignorés par Dependabot, à migrer ensemble) :

| Paquets | Raison |
|---|---|
| `react`, `react-dom`, `react-native`, `@react-native/*` | `react-native` exige une version exacte de `react`, `jest-expo` exige `@react-native/jest-preset ^0.88` : migration Expo SDK / React Native |
| `jest`, `@jest/globals`, `@types/jest` (majeure) | `detox` exige `expect` 29 au plus |
| `@babel/core` (majeure) | le preset Jest de React Native refuse Babel 8 |
| `@nestjs/*`, `nestjs-zod` (majeure) | `nestjs-zod` déclare des peers `@nestjs/common ^10 \|\| ^11` ; `@nestjs/schedule` reste en 6.x |
| `typescript` (majeure) | TypeScript 7 volontairement différé |
| `activesupport` (majeure, gems) | `cocoapods-core` plafonne `activesupport` sous la version 8 |

**Risques acceptés.** L'audit des dépendances livrées (`pnpm audit --prod`) échoue au
seuil `high`, l'audit de tout le dépôt au seuil `critical` seulement : les `high`
restantes sont de l'outillage de développement (CLI Expo / React Native, shadcn,
Playwright, Vite, Jest, Storybook) absent des conteneurs et de l'app livrée, ou des
chemins jamais exécutés : `multer` (aucune route d'upload, à rouvrir si un endpoint
multipart apparaît), `mysql2` (le projet n'utilise que PostgreSQL). Le dossier
`playwright/` (paquet `@od-project/e2e-tests` 1.0.0) est pris à tort pour le paquet
npm homonyme : faux positif, ignoré dans `auditConfig.ignoreGhsas`
(`pnpm-workspace.yaml`, un commentaire par avis ignoré). Les dépendances natives mobile (`ios/`, `android/`) sont régénérées par
`expo prebuild` et aucun outil ne les analyse : risque accepté pour une app cliente
non distribuée sur les stores. **Trivy** ne voit pas le binaire Node.js lui-même :
suivre <https://nodejs.org/en/blog/vulnerability/>. `tar` embarqué dans les paquets
globaux `npm`/`pnpm` des images n'est jamais exécuté au runtime. `.gitleaks.toml`
écarte les `.env.test`, les `.env*.example`, les `*.spec.ts` et le SBOM.

**Choix de versions liés à la sécurité** : NestJS 11 + Express 5 (sort de `multer`,
`body-parser`, `js-yaml`, `lodash` épinglés par NestJS 10 ; syntaxe
`forRoutes('{*splat}')` et chemins exacts dans les `exclude`). `pnpm test:mutation`
tourne avec `--concurrency=1` pour éviter les timeouts de Stryker.

## Points ouverts connus

- **Premier déploiement réel** : valider `socket-proxy` (Traefik ne monte pas le
  socket Docker en production), le certificat Let's Encrypt et le flux de migration
  via `web-back-migrate`. Uptime Kuma : depuis l'extérieur, `curl http://<IP>:3001`
  doit échouer, et l'interface doit s'ouvrir par le tunnel SSH
  ([monitoring/README.md](monitoring/README.md)).
- **Rôle `app_runtime` en production** : à créer (cf. [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)).
- **Seuil de l'audit complet** : `pnpm audit` sur tout le dépôt (outillage compris) est
  à ramener à `high` quand le stock de `high` d'outillage aura disparu (prochaine
  montée de version Expo SDK / React Native).
- **CODEOWNERS** : à créer (`.github/CODEOWNERS`, chemins sensibles : `.github/`,
  Dockerfiles, compose, `scripts/`, `traefik/`, `.gitleaks.toml`) quand une deuxième
  personne rejoint le projet, avec l'option « Require review from Code Owners » du ruleset.

## Pistes d'évolution

À faire quand le besoin se présente, pas avant :

- **API mobile versionnée** : prioritaire avant la première release publique, les
  anciennes versions de l'app coexistent en production (`app.enableVersioning()`,
  `/api/v1/`). Pas nécessaire côté web tant qu'aucun client externe n'existe.
- **Suivi d'erreurs** : brancher Sentry (ou GlitchTip) ; l'Error Boundary front est
  en place.
- **Pagination** (curseur ou offset) sur les listes, quand le volume le justifiera.
- **Tests d'intégration HTTP** (Vitest + supertest contre une base de test) : cookies,
  throttling, guards ; surtout utile pour `mobile-back`, sans équivalent Playwright.
- **E2E parallélisables** : fixtures à UUID et plusieurs workers quand la suite
  deviendra trop longue (1 worker séquentiel aujourd'hui).
- **Hooks pre-commit** (Husky + lint-staged) si l'équipe grandit.
- **Notifications push** (APNs / FCM) : module dédié dans `mobile-back`, table
  `DeviceToken` liée à `User`, déclenchement via l'outbox.
- **Documentation d'API** : enrichir les `@ApiProperty` quand des clients externes
  consommeront l'API.
- **Changer `BLIND_INDEX_KEY` ou la normalisation** reste coûteux : ré-indexation
  complète (`emailHash`, index d'IP), avec recherche sur les deux index pendant la
  migration.
- Non prioritaire : WebSockets, file de jobs (BullMQ), multi-tenant, i18n, PWA.

En contribuant, vous acceptez que votre contribution soit publiée sous la
licence [MIT](LICENSE) du projet.

---

# English version

## Contributing

Thank you for your interest. The project is a boilerplate: contributions that keep it simple, secure and well tested are welcome.

### Setup

Prerequisites, installation and starting the stack: [README.md](README.md). Architecture and code conventions (NestJS feature modules, front-end Clean Architecture, naming, tests) are described in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and in the README of each app ([web-back](apps/web-back/README.md), [web-front](apps/web-front/README.md), [mobile-front](apps/mobile-front/README.md)).

### Before opening a pull request

```bash
pnpm install
pnpm build
pnpm check     # types
pnpm format    # Prettier (CI runs pnpm format:check)
pnpm lint      # reports only; pnpm lint:fix fixes
pnpm test      # unit tests
```

For a user journey: add or adapt an E2E test (`pnpm test:e2e:web`, Playwright).

### Rules

- **Discuss first** any significant change (new feature, new dependency) in an issue.
- **One topic per PR**, commits formatted as `type(scope): message` (`feat`, `fix`, `docs`, `test`, `chore`, `ci`).
- **Tests**: a bug fix or a feature comes with unit tests.
- **Dependencies**: exact versions (no `^` or `~`), declared in the `pnpm-workspace.yaml` catalog when shared.
- **Language**: code comments and user-facing messages are in French.
- **Security**: report a vulnerability privately, see [SECURITY.md](SECURITY.md).

### Dependencies and security monitoring

| Need | Tool | Trigger | Rule |
|---|---|---|---|
| Updates | Dependabot (`.github/dependabot.yml`) | every Monday, 6 am (Paris) | one PR per update or group; major versions proposed after 90 days |
| Security alerts and fixes | Dependabot alerts + security updates | as soon as a CVE affects a dependency | to enable in Settings > Advanced Security |
| Dependency audit | `pnpm audit` (`Security` workflow) | every Monday 6 am UTC, on demand, push to `main` | fails on any `high` vulnerability in shipped dependencies (`--prod`) or `critical` in the whole repository |
| Secrets in the repository | gitleaks (`CI` workflow) | push to `develop`/`main`, every PR | full history, `.gitleaks.toml` config |
| Docker image CVEs | Trivy | same as the audit | fixable `CRITICAL` (`--ignore-unfixed`) |
| Static analysis | CodeQL | push, PR, every Monday | Security > Code scanning |
| Inventory | CycloneDX SBOM (Trivy) | every Monday | `sbom-cyclonedx` artifact, 90 days |

`pnpm audit:monthly` (`tools/monthly-audit.ts`) manually runs `pnpm audit --audit-level moderate` and `pnpm outdated -r`, and summarizes the results. It also reviews the overrides of `pnpm-workspace.yaml`: for each one, the packages that depend on the targeted package, the range they declare and the version they receive. An override is "useful" as long as one of these packages could receive a targeted version, "removable" otherwise, and "out of range" when it forces a version the package does not declare (exact version bumped, major skipped): its tests are then the only safety net. No secret is needed for monitoring: the workflows only use the read-only `GITHUB_TOKEN`.

**GitHub settings to configure once**: Settings > Advanced Security (Dependabot alerts and security updates, Secret scanning with push protection, Private vulnerability reporting used by [SECURITY.md](SECURITY.md)); Settings > Rules: protect `develop` (and `main`), pull request required, `Format, lint and types` and `Unit tests (…)` jobs required.

**Dependabot** covers `npm` (pnpm catalog), `docker`, `docker-compose`, `github-actions` and `bundler` (iOS gems). A major version is only proposed after 90 days, patch and minor after 3 days; `@babel/*`, `@testing-library/*` and `@types/*` arrive grouped. **No automatic merge**: E2E, the only test that detects a broken Next `standalone` build, does not run on every PR. GitHub Actions are **pinned by SHA** (version in a comment) and Docker images use exact versions; the `Node version aligned` job checks that the Dockerfiles follow `.nvmrc`: a Dependabot PR on a Dockerfile updates `.nvmrc` in the same move.

**Locked packages** (ignored by Dependabot, to be migrated together):

| Packages | Reason |
|---|---|
| `react`, `react-dom`, `react-native`, `@react-native/*` | `react-native` requires an exact `react` version, `jest-expo` requires `@react-native/jest-preset ^0.88`: Expo SDK / React Native migration |
| `jest`, `@jest/globals`, `@types/jest` (major) | `detox` requires `expect` 29 at most |
| `@babel/core` (major) | the React Native Jest preset rejects Babel 8 |
| `@nestjs/*`, `nestjs-zod` (major) | `nestjs-zod` declares peers `@nestjs/common ^10 \|\| ^11`; `@nestjs/schedule` stays on 6.x |
| `typescript` (major) | TypeScript 7 deliberately deferred |
| `activesupport` (major, gems) | `cocoapods-core` caps `activesupport` below version 8 |

**Accepted risks.** The audit of shipped dependencies (`pnpm audit --prod`) fails at the `high` threshold, the audit of the whole repository only at `critical`: the remaining `high` findings are development tooling (Expo / React Native CLI, shadcn, Playwright, Vite, Jest, Storybook) absent from containers and from the shipped app, or code paths never executed: `multer` (no upload route; to reopen if a multipart endpoint appears), `mysql2` (the project only uses PostgreSQL). The `playwright/` folder (package `@od-project/e2e-tests` 1.0.0) is wrongly matched with the homonymous npm package: false positive, ignored in `auditConfig.ignoreGhsas` (`pnpm-workspace.yaml`, one comment per ignored advisory). Native mobile dependencies (`ios/`, `android/`) are regenerated by `expo prebuild` and no tool analyzes them: accepted risk for a client app not distributed on the stores. **Trivy** does not see the Node.js binary itself: follow <https://nodejs.org/en/blog/vulnerability/>. `tar` bundled in the images' global `npm`/`pnpm` packages is never executed at runtime. `.gitleaks.toml` excludes `.env.test`, `.env*.example`, `*.spec.ts` and the SBOM.

**Version choices related to security**: NestJS 11 + Express 5 (gets rid of `multer`, `body-parser`, `js-yaml`, `lodash` pinned by NestJS 10; `forRoutes('{*splat}')` syntax and exact paths in `exclude`). `pnpm test:mutation` runs with `--concurrency=1` to avoid Stryker timeouts.

### Known open points

- **First real deployment**: validate `socket-proxy` (Traefik does not mount the Docker socket in production), the Let's Encrypt certificate and the migration flow via `web-back-migrate`. Uptime Kuma: from outside, `curl http://<IP>:3001` must fail, and the interface must open through the SSH tunnel ([monitoring/README.md](monitoring/README.md)).
- **`app_runtime` role in production**: to be created (see [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)).
- **Full audit threshold**: `pnpm audit` on the whole repository (tooling included) is to be lowered to `high` once the stock of tooling `high` findings has disappeared (next Expo SDK / React Native upgrade).
- **CODEOWNERS**: to create (`.github/CODEOWNERS`, sensitive paths: `.github/`, Dockerfiles, compose, `scripts/`, `traefik/`, `.gitleaks.toml`) when a second person joins the project, with the ruleset's "Require review from Code Owners" option.

### Possible evolutions

To do when the need arises, not before:

- **Versioned mobile API**: a priority before the first public release, since older app versions coexist in production (`app.enableVersioning()`, `/api/v1/`). Not needed on the web side while no external client exists.
- **Error tracking**: plug in Sentry (or GlitchTip); the front Error Boundary is in place.
- **Pagination** (cursor or offset) on lists, when volume justifies it.
- **HTTP integration tests** (Vitest + supertest against a test database): cookies, throttling, guards; mostly useful for `mobile-back`, which has no Playwright equivalent.
- **Parallelizable E2E**: UUID fixtures and several workers when the suite becomes too long (1 sequential worker today).
- **Pre-commit hooks** (Husky + lint-staged) if the team grows.
- **Push notifications** (APNs / FCM): dedicated module in `mobile-back`, `DeviceToken` table linked to `User`, triggered through the outbox.
- **API documentation**: enrich `@ApiProperty` when external clients consume the API.
- **Changing `BLIND_INDEX_KEY` or the normalization** remains costly: full re-indexing (`emailHash`, IP index), with search on both indexes during the migration.
- Low priority: WebSockets, job queue (BullMQ), multi-tenancy, i18n, PWA.

By contributing, you agree that your contribution is published under the project's [MIT](LICENSE) license.
