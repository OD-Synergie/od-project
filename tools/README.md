# tools

> 🇬🇧 [English version below](#english-version)

Outils du dépôt écrits en TypeScript : démarrage et arrêt de la stack de
développement, lanceurs E2E, contrôles de la CI. Ils tournent sur le poste de
développement ou dans la CI, **jamais en production** ; les scripts qui
tournent sur le serveur restent en shell dans [`scripts/`](../scripts/README.md).

## Exécution

Node exécute ces fichiers directement, sans compilation ni `dist/` :

```bash
node tools/<outil>.ts
```

Il retire les annotations de type et lance le reste. D'où deux règles,
vérifiées par `tsconfig.json` (`erasableSyntaxOnly`) :

- pas de syntaxe TypeScript qui produit du code : `enum` (préférer une union de
  chaînes ou un objet `as const`), `namespace`, propriétés déclarées dans les
  paramètres du constructeur ;
- les imports relatifs portent l'extension `.ts`.

Node ne vérifie pas les types à l'exécution : `pnpm check` (et la CI) s'en charge.

## Outils

Chaque outil est un point d'entrée court ; sa logique est dans `lib/`, testée.

| Outil | Rôle | Où il tourne |
|---|---|---|
| `start-web.ts` | démarre db, web-back, web-front et traefik (`pnpm start`) : vérifie Docker et `.env.db`, compile les packages, attend la base avec les identifiants de `.env.db` | poste |
| `start-mobile.ts` | démarre db, applique les migrations par un web-back ponctuel, puis mobile-back (`pnpm start:mobile`) | poste |
| `stop-mobile.ts` | arrête mobile-back, Metro, simulateurs iOS, émulateurs Android et db (`pnpm stop:mobile`) ; ignore ce qui ne tourne pas | poste |
| `test-e2e-web.ts [--ui] [args]` | E2E Playwright contre le front en build de production (`pnpm test:e2e:web`, `pnpm test:e2e:web:ui`) : bascule web-front et web-back pour les tests, vérifie le mailer, puis les remet en dev, y compris après un échec ou un Ctrl+C | poste |
| `test-e2e-mobile.ts ios\|android [args]` | E2E Detox (`pnpm test:e2e:ios`, `pnpm test:e2e:android`) : vérifie `.env` et mailer, démarre Metro, lance Detox, arrête Metro dans tous les cas | poste |
| `check-ports.ts` | ports de la stack (3000, 3001, 5432, 80, 443, 8180, 8081) et processus qui les occupent (`pnpm check-ports`) | poste |
| `monthly-audit.ts` | audit mensuel : failles connues, paquets obsolètes ou abandonnés, overrides utiles, à retirer ou hors plage, nombre de dépendances, gestes de correction | poste |
| `health-check.ts <url>` | sondes de santé d'une instance déployée, puis page d'accueil ; code de sortie 1 à la première en échec | poste, vers un serveur |

## Bibliothèque (`lib/`)

| Module | Rôle |
|---|---|
| `exec.ts` | lance une commande sans shell (arguments passés tels quels), sortie affichée (`run`) ou récupérée (`capture`) |
| `env-file.ts` | lit un `.env` (`parseEnvFile`) et arrête l'outil avec une consigne s'il est absent, incomplet ou garde un `__REPLACE_…__` (`requireEnvFile`) |
| `mailer-guard.ts` | refuse de lancer des E2E si le conteneur du back n'a pas `MAILER_ADAPTER=in-memory` |
| `stack.ts` | étapes de démarrage communes : Docker, `.env.db`, compilation des packages, `docker compose`, attente de PostgreSQL, arrêt d'un service |
| `mobile-env.ts` | Metro, simulateurs iOS (`xcrun simctl`) et émulateurs Android (`adb`, chemin tiré d'`ANDROID_HOME`) |
| `e2e-web.ts` | bascule de web-front (build de production) et de web-back (override `docker-compose.e2e.yml`) pour les E2E, attente de Next et de la sonde, retour en dev |
| `metro.ts` | Metro en arrière-plan, dans son propre groupe de processus (arrêté avec ses sous-processus), journal privé, attente de `/status` ; configurations Detox |
| `interrupt.ts` | Ctrl+C : le premier déclenche la remise en état (`finally`) ; le doublon que pnpm relaie dans la foulée est ignoré ; un nouveau Ctrl+C, plus d'une seconde après, sort aussitôt ; attentes répétées qui s'arrêtent à l'interruption |
| `sbom.ts` | paquets d'un SBOM (purl), sans ce que Trivy change à chaque génération |
| `audit.ts` | lecture des sorties JSON de `pnpm audit` et `pnpm outdated` (sans `jq`) |
| `overrides.ts` | verdict de chaque override : parents du paquet visé (paquets du lockfile et workspaces), plage déclarée et version reçue ; utile, à retirer ou hors plage |
| `health-check.ts` | sondes interrogées et requête avec délai maximal |
| `ports.ts` | ports de la stack, lecture de `lsof` et de `ps` |
| `cli.ts` | `ToolError` (erreur prévue : message et consigne, sans pile d'appels) et `runMain` (point d'entrée, qui s'arrête aussi sans erreur quand la sortie est coupée, `… \| head`) |
| `paths.ts` | racine du dépôt |

Les garde-fous reçoivent `Exec` en paramètre : leurs tests remplacent Docker par
une fausse implémentation, `fake-exec.ts`, qui enregistre les commandes demandées
sans rien lancer.

## Commandes

```bash
pnpm --filter @od-project/tools check   # typage
pnpm --filter @od-project/tools lint
pnpm --filter @od-project/tools test    # Vitest
```

---

# English version

Repository tools written in TypeScript: starting and stopping the development
stack, E2E launchers, CI checks. They run on the development machine or in CI,
**never in production**; the scripts that run on the server stay in shell in
[`scripts/`](../scripts/README.md).

## Running

Node runs these files directly, without compilation or `dist/`: `node tools/<tool>.ts`. It strips the type annotations and runs the rest. Hence two rules, enforced by `tsconfig.json` (`erasableSyntaxOnly`):

- no TypeScript syntax that generates code: `enum` (use a string union or an `as const` object), `namespace`, parameter properties in constructors;
- relative imports carry the `.ts` extension.

Node does not check types at runtime: `pnpm check` (and CI) does.

## Tools

Each tool is a short entry point; its logic lives in `lib/`, tested.

| Tool | Role | Where it runs |
|---|---|---|
| `start-web.ts` | starts db, web-back, web-front and traefik (`pnpm start`): checks Docker and `.env.db`, builds the packages, waits for the database with the credentials of `.env.db` | workstation |
| `start-mobile.ts` | starts db, applies the migrations through a one-off web-back, then mobile-back (`pnpm start:mobile`) | workstation |
| `stop-mobile.ts` | stops mobile-back, Metro, iOS simulators, Android emulators and db (`pnpm stop:mobile`); skips what is not running | workstation |
| `test-e2e-web.ts [--ui] [args]` | Playwright E2E against the front end in production build (`pnpm test:e2e:web`, `pnpm test:e2e:web:ui`): switches web-front and web-back for the tests, checks the mailer, then puts them back in dev, also after a failure or a Ctrl+C | workstation |
| `test-e2e-mobile.ts ios\|android [args]` | Detox E2E (`pnpm test:e2e:ios`, `pnpm test:e2e:android`): checks `.env` and the mailer, starts Metro, runs Detox, stops Metro in every case | workstation |
| `check-ports.ts` | stack ports (3000, 3001, 5432, 80, 443, 8180, 8081) and the processes holding them (`pnpm check-ports`) | workstation |
| `monthly-audit.ts` | monthly audit: known vulnerabilities, outdated or deprecated packages, overrides still useful, removable or out of range, dependency count, fixing steps | workstation |
| `health-check.ts <url>` | health probes of a deployed instance, then the home page; exit code 1 on the first failure | workstation, towards a server |

## Library (`lib/`)

| Module | Role |
|---|---|
| `exec.ts` | runs a command without a shell (arguments passed as is), output shown (`run`) or captured (`capture`) |
| `env-file.ts` | reads a `.env` (`parseEnvFile`) and stops the tool with an instruction if it is missing, incomplete or still holds a `__REPLACE_…__` (`requireEnvFile`) |
| `mailer-guard.ts` | refuses to run E2E tests unless the back's container has `MAILER_ADAPTER=in-memory` |
| `stack.ts` | shared startup steps: Docker, `.env.db`, package build, `docker compose`, waiting for PostgreSQL, stopping a service |
| `mobile-env.ts` | Metro, iOS simulators (`xcrun simctl`) and Android emulators (`adb`, path taken from `ANDROID_HOME`) |
| `e2e-web.ts` | switches web-front (production build) and web-back (`docker-compose.e2e.yml` override) for the E2Es, waits for Next and the probe, back to dev |
| `metro.ts` | Metro in the background, in its own process group (stopped with its subprocesses), private log, waits for `/status`; Detox configurations |
| `interrupt.ts` | Ctrl+C: the first one triggers the cleanup (`finally`); the duplicate that pnpm relays right after is ignored; a new Ctrl+C, more than a second later, exits at once; repeated waits that stop on interruption |
| `sbom.ts` | packages of an SBOM (purl), without what Trivy changes on every generation |
| `audit.ts` | reads the JSON output of `pnpm audit` and `pnpm outdated` (no `jq`) |
| `overrides.ts` | verdict on each override: parents of the targeted package (lockfile packages and workspaces), declared range and received version; useful, removable or out of range |
| `health-check.ts` | probes and request with a timeout |
| `ports.ts` | stack ports, reading `lsof` and `ps` |
| `cli.ts` | `ToolError` (expected error: message and instruction, no stack trace) and `runMain` (entry point, which also stops without an error when the output is cut, `… \| head`) |
| `paths.ts` | repository root |

The safeguards receive `Exec` as a parameter: their tests replace Docker with a fake implementation, `fake-exec.ts`, which records the requested commands without running anything.

## Commands

```bash
pnpm --filter @od-project/tools check   # types
pnpm --filter @od-project/tools lint
pnpm --filter @od-project/tools test    # Vitest
```
