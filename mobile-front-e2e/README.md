# Tests E2E Mobile (Detox)

> 🇬🇧 [English version below](#english-version)

> Workspace **séparé** de `apps/mobile-front/` (isole les deps Node
> crypto/Prisma — `argon2`, `@prisma/adapter-pg` — du bundle React Native).
> Le `.detoxrc.js` reste dans `apps/mobile-front/` (proche du natif iOS/Android)
> et pointe vers `mobile-front-e2e/jest.config.js`. Pour l'architecture
> transverse du monorepo, voir [`docs/ARCHITECTURE.md`](../docs/ARCHITECTURE.md).

## Configuration

Copier `.env.example` vers `.env` (gitignoré) et y recopier `ENCRYPTION_KEY` et
`BLIND_INDEX_KEY` depuis `apps/mobile-back/.env` — `helpers/db.ts` et
`helpers/encryption.ts` accèdent **directement** à la DB partagée avec le
même chiffrement que le back (pas d'appel HTTP pour le seed/cleanup). Les deux
clés sont requises même avec `ENABLE_DATA_ENCRYPTION=false` : comme le back,
l'indexeur des helpers calcule toujours le blind index de l'email.

## Prérequis

- Xcode 26+ avec un runtime iOS (Settings > Components), simulateur
  configuré dans `.detoxrc.js` : iPhone 17 Pro / iOS 26.4
- Android Studio + SDK 36, émulateur `Pixel_7_API_36`
- `applesimutils` : `brew tap wix/brew && brew install applesimutils`
- Ruby 3.3 : `export PATH="/opt/homebrew/opt/ruby@3.3/bin:$PATH"` (Ruby 4.0 incompatible CocoaPods)
- Pods installés : `cd apps/mobile-front/ios && bundle exec pod install`
- Backend lancé : `pnpm start:mobile` depuis la racine (web stack + mobile-back, profile Docker `mobile`)

## Schéma Prisma

Centralisé dans
[`packages/db-schema/prisma/schema.prisma`](../packages/db-schema/prisma/schema.prisma)
— consommé directement via la dépendance workspace `@od-project/db-schema`
(pas `@prisma/client` en direct, pas de copie locale à synchroniser).

## Lancer les tests E2E

⚠️ **Ne pas démarrer le simulateur/émulateur manuellement** : Detox 20 boote
lui-même le device depuis `.detoxrc.js`. Lancer directement les commandes
`pnpm test:e2e:*` depuis la **racine** du monorepo :

```bash
pnpm test:e2e:ios:build       # Build Detox iOS (xcodebuild)
pnpm test:e2e:ios             # lance Metro, Detox, puis arrête Metro (tools/test-e2e-mobile.ts)
pnpm test:e2e:android:build   # Build Detox Android (gradle)
pnpm test:e2e:android         # idem Android
```

Ces scripts racine délèguent à ce workspace
(`pnpm --filter @od-project/mobile-front-e2e test:e2e:*`), qui appelle à son
tour `tools/test-e2e-mobile.ts ios|android` — le lanceur qui démarre Metro en
arrière-plan (l'app charge son bundle JS depuis Metro à runtime en build
Debug, `SKIP_BUNDLING=1`), attend qu'il soit prêt sur `:8081`, lance Detox,
puis arrête Metro et ses sous-processus dans tous les cas (échec de Detox, Ctrl+C).
Android ajoute `adb reverse tcp:8081 tcp:8081` via
`helpers/network.ts#setupAndroidPortForwarding`.

Lancer un seul fichier de test : passer le nom en argument, transmis à Detox —
`pnpm test:e2e:ios login.test.ts` (depuis la racine).

**Garde-fous** : avant de lancer Detox, le lanceur lit `MAILER_ADAPTER` dans le
conteneur `mobile-back` en cours et s'arrête s'il ne vaut pas `in-memory` (les
tests déclenchent des mails ; `tools/lib/mailer-guard.ts`). Les helpers de
`helpers/db.ts` refusent une base distante ou `NODE_ENV=production`
(`helpers/safe-target.ts`) : `cleanDatabase()` vide tous les comptes.

## Structure

```
mobile-front-e2e/
├── *.test.ts              # navigation, login, login-blocked, login-recovery-code,
│                           # signup, forgot-password, profile-delete, rgpd-banner, two-factor,
│                           # two-factor-totp
├── helpers/
│   ├── db.ts                 # cleanDatabase, createTestUser/createTestAdmin (emailVerified?: boolean,
│   │                          # défaut true — false pour tester le rejet "email non vérifié" ;
│   │                          # admin : totp?: boolean, défaut true = application activée),
│   │                          # getUserByEmail, getUserInfosByEmail, blockUser,
│   │                          # getLatestLoginRecoveryCodeFromOutbox, disconnectPrisma
│   ├── flows.ts               # loginAs(email, password) — flow UI réutilisé par plusieurs tests ;
│   │                          # enterTwoFactorCode : code par mail (outbox) ou code TOTP
│   ├── totp.ts                # calcul des codes TOTP (joue l'application d'authentification ;
│   │                          # enableTotpForAdmin, nextTotpCode dans db.ts)
│   ├── assert.ts               # assertTrue/assertEqual/assertNull (assertions Detox légères)
│   ├── network.ts               # setupAndroidPortForwarding (adb reverse)
│   └── encryption.ts             # miroir de @od-project/encryption pour lire les données en DB
├── jest.config.js          # testEnvironment/globalSetup/globalTeardown Detox, maxWorkers: 1
└── package.json
```

## Tester manuellement sur simulateur/émulateur

### iOS

```bash
pnpm start:ios   # depuis la racine : expo run:ios
```

### Android

```bash
pnpm start:android   # depuis la racine : expo run:android
```

`EXPO_PUBLIC_API_URL` est lu tel quel (statique, inliné par Metro au build,
pas de bascule automatique selon la plateforme) — sur l'émulateur Android,
`localhost` pointe vers l'émulateur lui-même, pas la machine hôte : soit
pointer `EXPO_PUBLIC_API_URL` sur `http://10.0.2.2:3001/api`, soit garder
`localhost` et faire `adb reverse tcp:3001 tcp:3001` pour rediriger le
trafic de l'émulateur vers l'hôte.

### Parcours de test manuel

1. **Login** (`LoginScreen`) — identifiants invalides → alerte d'erreur.
   Après login réussi → `HomeScreen`.
2. **Signup** (`SignupScreen`) — depuis Login, "Pas encore de compte ?
   S'inscrire". Après inscription → redirection vers l'écran de saisie du code
   (`VerifyEmailCodeScreen`, pas d'auto-login, vérification obligatoire).
3. **Navigation** — depuis `HomeScreen`, accès à `ProfileScreen` (infos user)
   (le bouton « Administration » n'existe pas : l'administration est dans l'app web).
4. **Mot de passe oublié** (`ForgotPasswordScreen`) — depuis Login, demande d'un
   code (lu dans l'outbox), saisi avec le nouveau mot de passe dans
   `ResetPasswordScreen`, puis connexion.
5. **Récupération par code** (`LoginRecoveryCodeScreen`) — après le seuil
   `LOGIN_RECOVERY_THRESHOLD` d'échecs de mot de passe, bascule automatique
   sur la saisie du code reçu par mail (lu dans l'outbox via
   `getLatestLoginRecoveryCodeFromOutbox`, pas de vrai mail envoyé en test).

### Créer un compte admin pour les tests manuels

`helpers/db.ts#createTestAdmin` (déjà utilisé par les tests automatisés,
gère le chiffrement et `emailVerifiedAt`) importe des modules ESM
(`@od-project/db-schema`...) — pas exécutable directement via `node -e` sans
transform, et les tests existants nettoient la DB en `afterAll`
(`cleanDatabase()`) donc un run Detox normal ne laisse rien derrière lui.
Le plus simple pour une session manuelle : commenter temporairement l'appel
`cleanDatabase()` en `afterAll` de `navigation.test.ts`, lancer ce seul fichier
(`pnpm test:e2e:ios navigation.test.ts`), puis se connecter
manuellement avec le compte créé par le test (voir les identifiants dans le
test lui-même). Ne pas committer le commentaire.

## Problèmes connus

- **Popup "Enregistrer le mot de passe"** (iOS/Android, après login/signup) :
  contournée dans les tests via `textContentType="oneTimeCode"` sur les
  champs email/password. En test manuel, tapper "Plus tard" / "Not now".
- **react-native-paper `TextInput`** : label flottant du mode `flat` couvre
  le champ → `mode="outlined"` sur le champ birthdate.
- **Navigation back** : cibler
  `by.label('Accueil').and(by.traits(['button'])).atIndex(0)`.
- **Clavier** : `tapReturnKey` avant les boutons submit dans les formulaires
  longs.
- **Signup `beforeEach`** : `device.launchApp({ delete: true })` pour vider
  le stockage sécurisé (expo-secure-store) entre les tests.

## Ressources

- [apps/mobile-front/README.md](../apps/mobile-front/README.md) — build natif, Jest/RNTL, structure Clean Architecture

---

# English version

## Mobile E2E tests (Detox)

> **Separate** workspace from `apps/mobile-front/` (isolates the Node crypto/Prisma deps — `argon2`, `@prisma/adapter-pg` — from the React Native bundle). The `.detoxrc.js` stays in `apps/mobile-front/` (close to the native iOS/Android code) and points to `mobile-front-e2e/jest.config.js`. For the monorepo's cross-cutting architecture, see [`docs/ARCHITECTURE.md`](../docs/ARCHITECTURE.md).

### Configuration

Copy `.env.example` to `.env` (gitignored) and copy `ENCRYPTION_KEY` and `BLIND_INDEX_KEY` into it from `apps/mobile-back/.env` — `helpers/db.ts` and `helpers/encryption.ts` access the shared database **directly** with the same encryption as the back (no HTTP call for seed/cleanup). Both keys are required even with `ENABLE_DATA_ENCRYPTION=false`: like the back, the helpers' indexer always computes the email's blind index.

### Prerequisites

- Xcode 26+ with an iOS runtime (Settings > Components), simulator configured in `.detoxrc.js`: iPhone 17 Pro / iOS 26.4
- Android Studio + SDK 36, emulator `Pixel_7_API_36`
- `applesimutils`: `brew tap wix/brew && brew install applesimutils`
- Ruby 3.3: `export PATH="/opt/homebrew/opt/ruby@3.3/bin:$PATH"` (Ruby 4.0 is incompatible with CocoaPods)
- Pods installed: `cd apps/mobile-front/ios && bundle exec pod install`
- Backend running: `pnpm start:mobile` from the root (web stack + mobile-back, Docker profile `mobile`)

### Prisma schema

Centralized in [`packages/db-schema/prisma/schema.prisma`](../packages/db-schema/prisma/schema.prisma) — consumed directly through the `@od-project/db-schema` workspace dependency (not `@prisma/client` directly, no local copy to keep in sync).

### Run the E2E tests

⚠️ **Do not start the simulator/emulator manually**: Detox 20 boots the device itself from `.detoxrc.js`. Run the `pnpm test:e2e:*` commands directly from the monorepo **root**:

```bash
pnpm test:e2e:ios:build       # Detox iOS build (xcodebuild)
pnpm test:e2e:ios             # starts Metro, Detox, then stops Metro (tools/test-e2e-mobile.ts)
pnpm test:e2e:android:build   # Detox Android build (gradle)
pnpm test:e2e:android         # same for Android
```

These root scripts delegate to this workspace (`pnpm --filter @od-project/mobile-front-e2e test:e2e:*`), which in turn calls `tools/test-e2e-mobile.ts ios|android` — the launcher that starts Metro in the background (the app loads its JS bundle from Metro at runtime in a Debug build, `SKIP_BUNDLING=1`), waits until it is ready on `:8081`, runs Detox, then stops Metro and its subprocesses in every case (Detox failure, Ctrl+C). Android adds `adb reverse tcp:8081 tcp:8081` through `helpers/network.ts#setupAndroidPortForwarding`.

To run a single test file: pass the name as an argument, forwarded to Detox — `pnpm test:e2e:ios login.test.ts` (from the root).

**Safeguards**: before running Detox, the launcher reads `MAILER_ADAPTER` in the running `mobile-back` container and stops if it is not `in-memory` (the tests trigger emails; `tools/lib/mailer-guard.ts`). The helpers in `helpers/db.ts` refuse a remote database or `NODE_ENV=production` (`helpers/safe-target.ts`): `cleanDatabase()` empties every account.

### Structure

```
mobile-front-e2e/
├── *.test.ts              # navigation, login, login-blocked, login-recovery-code,
│                           # signup, forgot-password, profile-delete, rgpd-banner, two-factor,
│                           # two-factor-totp
├── helpers/
│   ├── db.ts                 # cleanDatabase, createTestUser/createTestAdmin (emailVerified?: boolean,
│   │                          # default true — false to test the "email not verified" rejection;
│   │                          # admin: totp?: boolean, default true = app enrolled),
│   │                          # getUserByEmail, getUserInfosByEmail, blockUser,
│   │                          # getLatestLoginRecoveryCodeFromOutbox, disconnectPrisma
│   ├── flows.ts               # loginAs(email, password) — UI flow reused by several tests;
│   │                          # enterTwoFactorCode: email code (outbox) or TOTP code
│   ├── totp.ts                # TOTP code computation (plays the authenticator app;
│   │                          # enableTotpForAdmin, nextTotpCode in db.ts)
│   ├── assert.ts               # assertTrue/assertEqual/assertNull (light Detox assertions)
│   ├── network.ts               # setupAndroidPortForwarding (adb reverse)
│   └── encryption.ts             # mirror of @od-project/encryption to read data in the database
├── jest.config.js          # Detox testEnvironment/globalSetup/globalTeardown, maxWorkers: 1
└── package.json
```

### Test manually on a simulator/emulator

#### iOS

```bash
pnpm start:ios   # from the root: expo run:ios
```

#### Android

```bash
pnpm start:android   # from the root: expo run:android
```

`EXPO_PUBLIC_API_URL` is read as is (static, inlined by Metro at build time, no automatic switching depending on the platform) — on the Android emulator, `localhost` points to the emulator itself, not the host machine: either point `EXPO_PUBLIC_API_URL` to `http://10.0.2.2:3001/api`, or keep `localhost` and run `adb reverse tcp:3001 tcp:3001` to redirect the emulator's traffic to the host.

#### Manual test journeys

1. **Login** (`LoginScreen`) — invalid credentials → error alert. After a successful login → `HomeScreen`.
2. **Signup** (`SignupScreen`) — from Login, "Pas encore de compte ? S'inscrire". After signing up → redirect to the code entry screen (`VerifyEmailCodeScreen`, no auto-login, verification mandatory).
3. **Navigation** — from `HomeScreen`, access to `ProfileScreen` (user info). There is no admin console in the native app: administration lives in the web app.
4. **Forgot password** (`ForgotPasswordScreen`) — from Login, requests a code (read from the outbox), entered with the new password in `ResetPasswordScreen`, then logs in.
5. **Recovery by code** (`LoginRecoveryCodeScreen`) — after `LOGIN_RECOVERY_THRESHOLD` password failures, automatic switch to entering the code received by email (read from the outbox via `getLatestLoginRecoveryCodeFromOutbox`, no real email sent in tests).

#### Create an admin account for manual tests

`helpers/db.ts#createTestAdmin` (already used by the automated tests, handles encryption and `emailVerifiedAt`) imports ESM modules (`@od-project/db-schema`...) — it cannot be run directly via `node -e` without a transform, and the existing tests clean the database in `afterAll` (`cleanDatabase()`), so a normal Detox run leaves nothing behind. The simplest approach for a manual session: temporarily comment out the `cleanDatabase()` call in `navigation.test.ts`'s `afterAll`, run that single file (`pnpm test:e2e:ios navigation.test.ts`), then log in manually with the account created by the test (see the credentials in the test itself). Do not commit the comment.

### Known issues

- **"Save password" popup** (iOS/Android, after login/signup): worked around in tests via `textContentType="oneTimeCode"` on the email/password fields. In manual testing, tap "Plus tard" / "Not now".
- **react-native-paper `TextInput`**: the floating label of `flat` mode covers the field → `mode="outlined"` on the birthdate field.
- **Back navigation**: target `by.label('Accueil').and(by.traits(['button'])).atIndex(0)`.
- **Keyboard**: `tapReturnKey` before the submit buttons in long forms.
- **Signup `beforeEach`**: `device.launchApp({ delete: true })` to empty the secure storage (expo-secure-store) between tests.

### Resources

- [apps/mobile-front/README.md](../apps/mobile-front/README.md) — native build, Jest/RNTL, Clean Architecture structure
