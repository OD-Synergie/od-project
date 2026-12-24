# 📚 Documentation Front-End Mobile (React Native + Expo)

> 🇬🇧 [English version below](#english-version)

> Vue d'ensemble pratique de `apps/mobile-front/`. Pour l'architecture
> transverse du monorepo (packages partagés, DB partagée, infra) voir
> [`docs/ARCHITECTURE.md`](../../docs/ARCHITECTURE.md) à la racine.

## Architecture

React Native 0.88 + Expo SDK 58 (Continuous Native Generation via
`expo prebuild`, `ios/`/`android/` regénérés et gitignorés). Clean
Architecture parallèle à `web-front`, adaptée à React Native + Expo :

```
apps/mobile-front/src/
├── domain/ports/           # SecureStoragePort, ErrorHandlerPort (interfaces pures)
├── application/usecases/
│   ├── auth/                 # login, signup, logout, login-with-code
│   └── user/                  # load-profile
├── infrastructure/
│   ├── api/                   # axios.ts — Bearer token, intercepteur refresh + retry-queue
│   ├── device-id.ts            # identifiant d'appareil (UUID) envoyé en `X-Device-Id`
│   ├── storage/                # expo-secure-store (Keychain iOS / Keystore Android)
│   └── navigation/              # navigation.tsx — React Navigation 7 stacks
├── presentation/
│   ├── screens/
│   │   ├── public/               # LoginScreen, SignupScreen, VerifyEmailCodeScreen, LoginRecoveryCodeScreen, ForgotPasswordScreen, ResetPasswordScreen
│   │   └── user/                  # HomeScreen, ProfileScreen
│   ├── providers/                # AuthProvider, ErrorProvider, StorageProvider
│   └── hooks/
├── schemas/                 # composent/réexportent @od-project/shared
└── types/
```

**Flux** : `Screen (presentation) → UseCase (application) → Port (domain) ← Implementation (infrastructure)`.

Les codes reçus par mail (vérification d'email, mot de passe oublié,
récupération après échecs de connexion) sont saisis dans des écrans natifs : le
parcours se termine sur l'appareil, sans passer par le front web.

### Auth (Bearer, expo-secure-store)

- Tokens stockés via `expo-secure-store` (`AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY`)
  — jamais en `AsyncStorage` ni en mémoire JS pure.
- Réinstallation : iOS conserve le trousseau après la désinstallation de l'app.
  Au premier lancement d'une installation neuve, `purgeTokensOnFreshInstall`
  (`src/infrastructure/storage/fresh-install.ts`, appelé par `AuthProvider` avant
  `getMe()`) efface les tokens restés dans le trousseau. Il s'appuie sur un
  marqueur dans `AsyncStorage`, effacé avec l'app : ce stockage non chiffré ne
  contient que ce booléen, jamais de token.
- Hors dev (`!__DEV__`), `EXPO_PUBLIC_API_URL` doit être en `https://`, sinon
  l'app refuse de démarrer (`infrastructure/api/axios.ts`).
- Intercepteur Axios : ajoute `Authorization: Bearer <token>` en requête,
  tente un refresh + rejoue la requête sur 401, avec file d'attente des
  requêtes concurrentes pendant le refresh.
- Login renvoie les tokens dans le body. **Signup ne renvoie pas de tokens**
  (vérification d'email par code obligatoire avant login) — `SignupScreen` ouvre
  `VerifyEmailCodeScreen` (code à 6 chiffres, 5 min, 3 essais, renvoi possible).
- **Session non vérifiable** : seul un refus du serveur déconnecte. Sans réseau ou si l'API est en panne au
  démarrage, les tokens sont conservés et `SessionUnavailableScreen` propose de réessayer.
- **Changement de mot de passe** : `ChangePasswordSection` dans le profil. Les autres sessions sont fermées, un
  mail prévient le titulaire.
- **Identifiant d'appareil** : `getDeviceId()` (`src/infrastructure/device-id.ts`) génère un UUID v4 à la
  première utilisation (`expo-crypto`, module natif → prebuild + rebuild iOS/Android à l'ajout), le stocke dans
  `expo-secure-store` (il **survit au logout**) et l'intercepteur Axios l'envoie dans `X-Device-Id`. Le back n'en
  garde que le blind index (journal d'audit, alerte « nouvelle connexion »).
- **Second facteur** (obligatoire pour un ADMIN, au choix d'un USER) : si `POST /auth/login`
  répond `twoFactorRequired`, `LoginScreen` ouvre `LoginTwoFactorScreen` (code reçu par mail ; le jeton de
  défi reste dans les paramètres de navigation, en mémoire). `verifyTwoFactorUseCase` stocke la session et le
  **jeton d'appareil de confiance** (`twoFactorTrust` dans `expo-secure-store`) : `loginUseCase` le renvoie au
  login, ce qui dispense du code pendant sa validité. Il **survit au logout** mais `purgeTokensOnFreshInstall`
  l'efface à la réinstallation. Réglage dans le profil (`TwoFactorSection`, désactivation par mot de passe,
  verrouillé pour un ADMIN). Un code de récupération sur un compte protégé ne fait que débloquer : retour au login.
  Un ADMIN saisit le code de son application d'authentification (TOTP obligatoire, activé depuis le site web ;
  `method` du login, passée à `LoginTwoFactorScreen` avec l'email) : pas de renvoi ni de code de secours, et au
  5ᵉ échec (`LOGIN_RECOVERY_REQUIRED`) l'écran ouvre `LoginRecoveryCodeScreen`. Un ADMIN qui ne l'a pas encore
  activée est refusé : `LoginScreen` affiche le message de `TOTP_ENROLLMENT_REQUIRED`
  (`login-totp-enrollment-message`). Le profil affiche sa méthode en lecture seule (« Se gère depuis le site
  web »).

## Configuration

Convention Expo `EXPO_PUBLIC_*` : variables inlinées **statiquement** par
Metro au build, lues depuis `.env.{development,production}`.

```bash
EXPO_PUBLIC_API_URL=http://localhost:3001/api   # cf. .env.example
```

- Android emulateur : `adb reverse tcp:3001 tcp:3001` pour atteindre le
  backend localhost.
- `APP_VARIANT` (lue par `app.config.ts` au prebuild, pas embarquée) : absente =
  build de dev, qui autorise le HTTP vers le réseau local
  (`NSAllowsLocalNetworking`, pour le back de dev) ; un build de production doit
  définir `APP_VARIANT=production`, ce qui l'interdit.
- Les secrets (clés privées...) ne doivent **jamais** être exposés en
  `EXPO_PUBLIC_*` — passer par EAS Secrets le jour où EAS Build est adopté.

## Prérequis natifs

### iOS
- Ruby 3.3 via Homebrew (Ruby 4.0 incompatible CocoaPods)
- Xcode 26+ (`sudo xcode-select -s /Applications/Xcode.app/Contents/Developer`)
- `.detoxrc.js` configuré pour iPhone 17 Pro / iOS 26.4

### Android
- Android Studio, SDK 36, émulateur `Pixel_7_API_36`
- Gradle : version fixée par Expo prebuild

### Variables d'environnement shell (`~/.zshrc`)

```bash
export PATH="/opt/homebrew/opt/ruby@3.3/bin:$PATH"
export ANDROID_HOME=~/Library/Android/sdk
export JAVA_HOME="/Applications/Android Studio.app/Contents/jbr/Contents/Home"
export PATH="$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:$PATH"
```

## Développement

Depuis ce dossier, ou depuis la racine : `pnpm start:metro`, `pnpm start:ios`, `pnpm start:android`.

```bash
pnpm start      # Lancer Metro (arrêt : Ctrl+C, ou `pnpm stop:mobile` depuis la racine)
pnpm ios        # expo run:ios
pnpm android    # expo run:android
pnpm prebuild   # expo prebuild --clean : régénère ios/ et android/
pnpm lint       # eslint src/ (signale ; pnpm lint:fix corrige)
pnpm check      # tsc --noEmit
```

**Pas de Dockerfile** : cette app React Native tourne sur un simulateur, un émulateur ou un appareil, pas dans
un conteneur. Elle est volontairement exclue du `.dockerignore` racine. Seul son backend (`mobile-back`) est
conteneurisé : voir [son README](../mobile-back/README.md#docker).

`ios/`/`android/` sont régénérés par `expo prebuild` (postinstall automatique
après `pnpm install`, cf. script `postinstall`). Tout patch natif passe par un
config plugin local dans `plugins/`, jamais par une édition directe de
`ios/`/`android/`.

## Tests unitaires (Jest/jest-expo + RNTL)

```bash
pnpm test               # = EXPO_JEST=1 jest (les scripts positionnent déjà la variable)
pnpm test:coverage
pnpm test:mutation      # Stryker — cf. stryker.config.mjs
```

`EXPO_JEST=1` bascule `babel.config.js` sur `babel-preset-expo` (sinon un preset TS minimal est utilisé,
pour Detox). Les scripts `pnpm test*` le positionnent eux-mêmes ; il n'est **à ajouter à la main** que si vous
appelez `jest` directement (`EXPO_JEST=1 pnpm exec jest <fichier>`).

Runner **Jest/jest-expo + React Native Testing Library 14** — pas Vitest
(web-front reste sur Vitest, un runner par app). Pièges connus :

- **`render`/`fireEvent` sont ASYNC en RNTL 14** → `await` partout, utiliser
  les queries destructurées de `await render(...)`, pas le `screen` global.
- **Hoisting `jest.mock()`** : la factory ne peut référencer que des
  variables préfixées `mock` (plus strict que Vitest).
- **`Alert` n'est pas pré-mocké** sous jest-expo →
  `jest.spyOn(Alert, 'alert').mockImplementation(() => {})` en `beforeEach`.
- **`<PaperProvider>` obligatoire** pour tout composant react-native-paper
  (+ `Portal.Host` pour les composants utilisant un `Portal`).
- `jest` pas sur le PATH direct → `pnpm exec jest` ou les scripts pnpm.

## Tests E2E (Detox)

Workspace **séparé** `mobile-front-e2e/` à la racine du monorepo (isole les
deps Node crypto/Prisma du bundle React Native). Le `.detoxrc.js` reste ici
(proche du natif) et pointe vers `../../mobile-front-e2e/jest.config.js`.

```bash
pnpm test:e2e:ios:build       # Build Detox iOS (xcodebuild)
pnpm test:e2e:ios             # lance Metro, Detox, puis arrête Metro (tools/test-e2e-mobile.ts)
pnpm test:e2e:android:build   # Build Detox Android (gradle)
pnpm test:e2e:android         # lance Metro, Detox, puis arrête Metro (tools/test-e2e-mobile.ts)
```

**Pourquoi le wrapper Metro** : en build Debug iOS, `SKIP_BUNDLING=1` est
forcé par le script standard RN → aucun bundle JS dans la `.app` → l'app
dépend de Metro à `localhost:8081` au runtime (sinon RedBox
"No script URL"). Idem Android (+ `adb reverse tcp:8081 tcp:8081` via
`mobile-front-e2e/helpers/network.ts`). Le wrapper démarre Metro en
background, attend `:8081`, lance Detox, kill Metro à la fin (trap
EXIT/INT/TERM).

⚠️ **Detox 20 boot le device depuis `.detoxrc.js`** : ne pas démarrer
simulateur/émulateur manuellement, lancer directement `pnpm test:e2e:*`.

Fixes connus : `tapReturnKey` avant les boutons submit, ciblage du bouton
back par `by.label('Accueil').and(by.traits(['button'])).atIndex(0)`,
`textContentType="oneTimeCode"` pour contourner la popup iOS "Enregistrer le
mot de passe", `mode="outlined"` sur react-native-paper `TextInput` (le
label flottant du mode `flat` couvre le champ), `device.launchApp({ delete: true })`
en `beforeEach` du signup pour vider le stockage sécurisé entre tests.

## Nommage

- Screens : `PascalCase.tsx` (`HomeScreen.tsx`, `LoginScreen.tsx`)
- Hooks : `camelCase.ts` (`useAuth.ts`, `useError.ts`)
- Use cases : `camelCase.usecase.ts` (`login.usecase.ts`)
- Tests : `PascalCase.test.tsx` ou `camelCase.spec.ts`

## Ressources

- [docs/ARCHITECTURE.md](../../docs/ARCHITECTURE.md)
- [Expo Documentation](https://docs.expo.dev/)
- [Detox Documentation](https://wix.github.io/Detox/)

---

# English version

## 📚 Mobile Front-End Documentation (React Native + Expo)

> Practical overview of `apps/mobile-front/`. For the monorepo's cross-cutting
> architecture (shared packages, shared DB, infra) see
> [`docs/ARCHITECTURE.md`](../../docs/ARCHITECTURE.md) at the root.

### Architecture

React Native 0.88 + Expo SDK 58 (Continuous Native Generation through
`expo prebuild`, `ios/`/`android/` regenerated and gitignored). Clean
Architecture parallel to `web-front`, adapted to React Native + Expo:

```
apps/mobile-front/src/
├── domain/ports/           # SecureStoragePort, ErrorHandlerPort (pure interfaces)
├── application/usecases/
│   ├── auth/                 # login, signup, logout, login-with-code
│   └── user/                  # load-profile
├── infrastructure/
│   ├── api/                   # axios.ts — Bearer token, refresh interceptor + retry queue
│   ├── device-id.ts            # device identifier (UUID) sent as `X-Device-Id`
│   ├── storage/                # expo-secure-store (iOS Keychain / Android Keystore)
│   └── navigation/              # navigation.tsx — React Navigation 7 stacks
├── presentation/
│   ├── screens/
│   │   ├── public/               # LoginScreen, SignupScreen, VerifyEmailCodeScreen, LoginRecoveryCodeScreen, ForgotPasswordScreen, ResetPasswordScreen
│   │   └── user/                  # HomeScreen, ProfileScreen
│   ├── providers/                # AuthProvider, ErrorProvider, StorageProvider
│   └── hooks/
├── schemas/                 # compose/re-export @od-project/shared
└── types/
```

**Flow**: `Screen (presentation) → UseCase (application) → Port (domain) ← Implementation (infrastructure)`.

Codes received by email (email verification, forgotten password, recovery
after login failures) are typed into native screens: the journey ends on the
device, without going through the web front end.

#### Auth (Bearer, expo-secure-store)

- Tokens stored through `expo-secure-store` (`AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY`)
  — never in `AsyncStorage` nor in plain JS memory.
- Reinstall: iOS keeps the Keychain after the app is uninstalled. On the first
  launch of a new install, `purgeTokensOnFreshInstall`
  (`src/infrastructure/storage/fresh-install.ts`, called by `AuthProvider` before
  `getMe()`) clears the tokens left in the Keychain. It relies on a marker in
  `AsyncStorage`, wiped with the app: this unencrypted storage only holds that
  boolean, never a token.
- Outside dev (`!__DEV__`), `EXPO_PUBLIC_API_URL` must be `https://`, otherwise
  the app refuses to start (`infrastructure/api/axios.ts`).
- Axios interceptor: adds `Authorization: Bearer <token>` to the request,
  attempts a refresh + replays the request on 401, with a queue of the
  concurrent requests during the refresh.
- Login returns the tokens in the body. **Signup does not return tokens**
  (email verification by code mandatory before login) — `SignupScreen` opens
  `VerifyEmailCodeScreen` (6-digit code, 5 min, 3 attempts, resend possible).
- **Session that cannot be checked**: only a refusal by the server logs the user out. With no network or an API
  outage at startup, the tokens are kept and `SessionUnavailableScreen` offers to retry.
- **Password change**: `ChangePasswordSection` in the profile. The other sessions are closed, an email warns the
  account holder.
- **Device identifier**: `getDeviceId()` (`src/infrastructure/device-id.ts`) generates a UUID v4 on first
  use (`expo-crypto`, native module → prebuild + iOS/Android rebuild when added), stores it in
  `expo-secure-store` (it **survives logout**) and the Axios interceptor sends it as `X-Device-Id`. The back end keeps
  only its blind index (audit log, "new login" alert).
- **Second factor** (mandatory for an ADMIN, optional for a USER): when `POST /auth/login` answers
  `twoFactorRequired`, `LoginScreen` opens `LoginTwoFactorScreen` (code received by email; the challenge token stays
  in the navigation params, in memory). `verifyTwoFactorUseCase` stores the session and the **trusted-device
  token** (`twoFactorTrust` in `expo-secure-store`): `loginUseCase` sends it back on login, which exempts from the
  code while it is valid. It **survives logout** but `purgeTokensOnFreshInstall` clears it on reinstall. Setting in
  the profile (`TwoFactorSection`, disabling requires the password, locked for an ADMIN). A recovery code on a
  protected account only unblocks it: back to login. An ADMIN enters the code of their authenticator app (TOTP
  required, enabled from the website; login `method`, passed to `LoginTwoFactorScreen` with the email): no resend,
  no backup code, and at the 5th failure (`LOGIN_RECOVERY_REQUIRED`) the screen opens `LoginRecoveryCodeScreen`. An
  ADMIN who has not enabled it yet is refused: `LoginScreen` shows the `TOTP_ENROLLMENT_REQUIRED` message
  (`login-totp-enrollment-message`). The profile shows their method read-only ("managed from the website").

### Configuration

Expo `EXPO_PUBLIC_*` convention: variables **statically** inlined by
Metro at build time, read from `.env.{development,production}`.

```bash
EXPO_PUBLIC_API_URL=http://localhost:3001/api   # see .env.example
```

- Android emulator: `adb reverse tcp:3001 tcp:3001` to reach the
  localhost backend.
- `APP_VARIANT` (read by `app.config.ts` at prebuild, not embedded): unset = dev
  build, which allows HTTP to the local network (`NSAllowsLocalNetworking`, for
  the dev back); a production build must set `APP_VARIANT=production`, which
  forbids it.
- Secrets (private keys...) must **never** be exposed as
  `EXPO_PUBLIC_*` — go through EAS Secrets the day EAS Build is adopted.

### Native prerequisites

#### iOS
- Ruby 3.3 via Homebrew (Ruby 4.0 incompatible with CocoaPods)
- Xcode 26+ (`sudo xcode-select -s /Applications/Xcode.app/Contents/Developer`)
- `.detoxrc.js` configured for iPhone 17 Pro / iOS 26.4

#### Android
- Android Studio, SDK 36, `Pixel_7_API_36` emulator
- Gradle: version set by Expo prebuild

#### Shell environment variables (`~/.zshrc`)

```bash
export PATH="/opt/homebrew/opt/ruby@3.3/bin:$PATH"
export ANDROID_HOME=~/Library/Android/sdk
export JAVA_HOME="/Applications/Android Studio.app/Contents/jbr/Contents/Home"
export PATH="$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:$PATH"
```

### Development

From this folder, or from the root: `pnpm start:metro`, `pnpm start:ios`, `pnpm start:android`.

```bash
pnpm start      # Start Metro (stop: Ctrl+C, or `pnpm stop:mobile` from the root)
pnpm ios        # expo run:ios
pnpm android    # expo run:android
pnpm prebuild   # expo prebuild --clean: regenerates ios/ and android/
pnpm lint       # eslint src/ (reports; pnpm lint:fix fixes)
pnpm check      # tsc --noEmit
```

**No Dockerfile**: this React Native app runs on a simulator, an emulator or a device, not in
a container. It is deliberately excluded from the root `.dockerignore`. Only its back end (`mobile-back`) is
containerized: see [its README](../mobile-back/README.md#docker).

`ios/`/`android/` are regenerated by `expo prebuild` (automatic postinstall
after `pnpm install`, see the `postinstall` script). Any native patch goes through a
local config plugin in `plugins/`, never through a direct edit of
`ios/`/`android/`.

### Unit tests (Jest/jest-expo + RNTL)

```bash
pnpm test               # = EXPO_JEST=1 jest (the scripts already set the variable)
pnpm test:coverage
pnpm test:mutation      # Stryker — see stryker.config.mjs
```

`EXPO_JEST=1` switches `babel.config.js` to `babel-preset-expo` (otherwise a minimal TS preset is used,
for Detox). The `pnpm test*` scripts set it themselves; it only needs to be **added by hand** if you
call `jest` directly (`EXPO_JEST=1 pnpm exec jest <file>`).

**Jest/jest-expo + React Native Testing Library 14** runner — not Vitest
(web-front stays on Vitest, one runner per app). Known pitfalls:

- **`render`/`fireEvent` are ASYNC in RNTL 14** → `await` everywhere, use
  the destructured queries from `await render(...)`, not the global `screen`.
- **`jest.mock()` hoisting**: the factory can only reference
  variables prefixed with `mock` (stricter than Vitest).
- **`Alert` is not pre-mocked** under jest-expo →
  `jest.spyOn(Alert, 'alert').mockImplementation(() => {})` in `beforeEach`.
- **`<PaperProvider>` mandatory** for any react-native-paper component
  (+ `Portal.Host` for components using a `Portal`).
- `jest` is not directly on the PATH → `pnpm exec jest` or the pnpm scripts.

### Detox E2E tests

**Separate** workspace `mobile-front-e2e/` at the monorepo root (isolates the
Node crypto/Prisma deps from the React Native bundle). The `.detoxrc.js` stays here
(close to the native code) and points to `../../mobile-front-e2e/jest.config.js`.

```bash
pnpm test:e2e:ios:build       # Detox iOS build (xcodebuild)
pnpm test:e2e:ios             # starts Metro, Detox, then stops Metro (tools/test-e2e-mobile.ts)
pnpm test:e2e:android:build   # Detox Android build (gradle)
pnpm test:e2e:android         # starts Metro, Detox, then stops Metro (tools/test-e2e-mobile.ts)
```

**Why the Metro wrapper**: in an iOS Debug build, `SKIP_BUNDLING=1` is
forced by the standard RN script → no JS bundle in the `.app` → the app
depends on Metro at `localhost:8081` at runtime (otherwise RedBox
"No script URL"). Same on Android (+ `adb reverse tcp:8081 tcp:8081` through
`mobile-front-e2e/helpers/network.ts`). The wrapper starts Metro in the
background, waits for `:8081`, runs Detox, kills Metro at the end (trap
EXIT/INT/TERM).

⚠️ **Detox 20 boots the device from `.detoxrc.js`**: do not start the
simulator/emulator manually, run `pnpm test:e2e:*` directly.

Known fixes: `tapReturnKey` before the submit buttons, targeting the back
button with `by.label('Accueil').and(by.traits(['button'])).atIndex(0)`,
`textContentType="oneTimeCode"` to work around the iOS "Save password"
popup, `mode="outlined"` on react-native-paper `TextInput` (the floating label
of `flat` mode covers the field), `device.launchApp({ delete: true })`
in the signup `beforeEach` to empty the secure storage between tests.

### Naming

- Screens: `PascalCase.tsx` (`HomeScreen.tsx`, `LoginScreen.tsx`)
- Hooks: `camelCase.ts` (`useAuth.ts`, `useError.ts`)
- Use cases: `camelCase.usecase.ts` (`login.usecase.ts`)
- Tests: `PascalCase.test.tsx` or `camelCase.spec.ts`

### Resources

- [docs/ARCHITECTURE.md](../../docs/ARCHITECTURE.md)
- [Expo Documentation](https://docs.expo.dev/)
- [Detox Documentation](https://wix.github.io/Detox/)
