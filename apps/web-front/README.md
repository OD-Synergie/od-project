# 📚 Documentation Front-End Web (Next.js)

> 🇬🇧 [English version below](#english-version)

> Vue d'ensemble pratique de `apps/web-front/`. Pour l'architecture transverse
> du monorepo (flux auth complets, packages partagés, infra Docker/Traefik)
> voir [`docs/ARCHITECTURE.md`](../../docs/ARCHITECTURE.md) à la racine.

## Architecture

App **Next.js App Router**. Le *routing* vit dans `app/` (fichiers spéciaux à
export default imposé par Next) ; la logique applicative garde une Clean
Architecture (domain / infrastructure / presentation) sous `src/`.

```
apps/web-front/
├── app/                       # App Router — routing = arborescence de fichiers
│   ├── layout.tsx              # RootLayout (html/body, metadataBase) + <App> shell
│   ├── page.tsx                 # Landing `/` — STATIQUE (zone CSP 'unsafe-inline')
│   ├── globals.css              # Tailwind + variables CSS shadcn
│   ├── sitemap.ts / robots.ts   # SEO
│   ├── (public)/                # home/login/signup/verify-email/forgot-password/
│   │   │                        # reset-password/error — force-dynamic (nonce CSP), noindex
│   │   └── layout.tsx            # export const dynamic = 'force-dynamic'
│   └── (app)/                   # admin/user-infos — zone authentifiée
│       └── layout.tsx            # AuthGuard (validation /me côté client) + force-dynamic
├── middleware.ts              # CSP par zone (nonce strict dynamique / unsafe-inline statique)
├── next.config.ts             # output: 'standalone', transpilePackages @od-project/shared
└── src/
    ├── domain/ports/            # ErrorHandlerPort (interface pure)
    ├── infrastructure/api/      # Axios (baseURL '/api' relatif), CSRF, refresh interceptor
    ├── presentation/
    │   ├── app/                  # Shell applicatif (composition des providers)
    │   ├── pages/                 # Composants de page ('use client'), rendus par app/*/page.tsx
    │   ├── providers/              # AuthProvider, ErrorProvider, QueryProvider
    │   ├── guard/                  # AuthGuard (zone (app))
    │   ├── contexts/ hooks/
    ├── components/
    │   ├── forms/                 # LoginForm, SignupForm, ForgotPasswordForm, ResetPasswordForm
    │   ├── layout/                 # Header, Sidebar, BottomNavigation, Footer
    │   └── ui/                     # shadcn/base-ui (Button, Input, Alert, Card...)
    ├── schemas/                  # Zod, réexportent/composent @od-project/shared
    ├── types/ lib/ test/
```

### Deux zones de rendu / CSP

Une CSP scripts stricte (`script-src 'self'`, sans `'unsafe-inline'`) est
incompatible avec le rendu **statique** App Router (scripts inline du payload
RSC). Seule `/` a besoin de statique pour le SEO ; tout le reste
(home/login/signup/verify-email/forgot-password/reset-password/error + zone
authentifiée) est `noindex` et rendu **dynamique** avec nonce strict.

| Zone          | Routes                                          | Rendu    | `script-src`                          |
|---------------|--------------------------------------------------|----------|----------------------------------------|
| Publique SEO  | `/` (futures `company/[slug]`)                   | statique | `'self' 'unsafe-inline'`               |
| Tout le reste | `(public)` + `(app)`                              | dynamique| `'self' 'nonce-…' 'strict-dynamic'`    |

Le nonce n'est appliqué par Next que sur les routes `dynamic = 'force-dynamic'`
(cf. `app/(public)/layout.tsx`, `app/(app)/layout.tsx`). Détail complet et
rationale des pistes écartées (nonce seul, `experimental.sri`) : commentaire en
tête de [`middleware.ts`](./middleware.ts). En **dev**, CSP en mode
`Report-Only` permissif (HMR, outillage Next) — la policy stricte par zone
n'est vraiment exercée qu'en **build prod**.

### Routing

Navigation via `useRouter`/`redirect` de Next ; l'état transmis d'une page à l'autre
(ex. l'email à vérifier après l'inscription) passe par le **fragment** de l'URL, lu
côté navigateur par le hook `useHashParam` — par exemple `/verify-email#email=…` (le
signup y redirige, et le bloc « email non vérifié » du login y renvoie). Next n'a pas
de `state` de navigation. Les liens des mails suivent la même règle
(`/reset-password#token=…`, `/admin-invitation#email=…`) : le fragment n'est jamais
envoyé au serveur, donc ni jeton ni adresse dans les journaux d'accès. `?` reste
réservé aux paramètres dont le serveur a besoin pour construire la page.

### Protection des routes authentifiées

`/admin` et `/user-infos` sont protégées **uniquement par un `AuthGuard`
client** (spinner, `/me`, refresh transparent). `/home` est publique (groupe
`(public)`) : le header y propose Login et Signup aux visiteurs. **Aucun middleware Next ne
redirige selon la présence d'un cookie.**

- `app/(app)/layout.tsx` (serveur) monte `<AuthGuard>` autour des pages protégées.
- `AuthGuard` (`'use client'`) : spinner pendant le chargement, redirection vers
  `/` si non authentifié, sinon rend `{children}`. Aucun « flash » de contenu
  protégé : tant que `/me` n'a pas répondu, seul le spinner est rendu (il reste
  un flash d'URL, `/admin` puis `/`, sans gravité).

**Pourquoi pas un middleware** : un middleware qui redirige sur l'**absence** du
cookie `__session` (access JWT, 15 min, path `/`) casse le cas « inactif plus de
15 min » : le navigateur supprime `__session` expiré, mais `__refresh` (7 jours,
path `/api/auth`, donc **invisible du middleware**) est encore valide. Le
middleware éjecterait à tort un utilisateur que `AuthGuard` (`/me` → 401 →
refresh transparent) laisse connecté. Élargir le path du refresh pour le rendre
lisible romprait un compromis volontaire : ce path limite l'exposition du token le
plus sensible (le plus longue durée de vie) aux seules requêtes qui en ont besoin.

**Pistes écartées** : un cookie-indice non secret lu par le middleware, ou une
rotation du refresh à l'edge, donneraient une redirection serveur immédiate pour un
visiteur déconnecté sur une URL protégée. Le gain ne concerne que ce cas rare,
`/me` resterait indispensable pour la vraie vérification, et la rotation à l'edge
dupliquerait la logique de rotation et de révocation de NestJS. À revisiter
seulement si ce cas devient un problème mesuré.

**Session non vérifiable** : seul un refus du serveur (401) déconnecte. Si `/me` ou le
refresh échoue pour une autre raison (réseau, 5xx, `infrastructure/api/session-errors`),
`AuthProvider` expose `unavailable` et `AuthGuard` affiche un écran « Réessayer » au
lieu de renvoyer vers l'accueil.

### Changement de mot de passe

`pages/user/ChangePasswordSettings` (« Mes infos ») : mot de passe actuel, nouveau et
confirmation. Les autres sessions sont fermées, celle-ci continue, et un mail prévient le
titulaire du compte.

### Second facteur

- `components/forms/TwoFactorCodeForm` : écran de code affiché par `LoginForm`
  après le mot de passe (jeton de défi en mémoire seulement). Méthode `EMAIL` :
  code reçu par mail et lien de renvoi. Méthode `TOTP` (administrateur) : code de
  l'application d'authentification seulement, sans renvoi ni code de secours ; au
  5ᵉ échec (`LOGIN_RECOVERY_REQUIRED`), `LoginForm` ouvre la récupération de
  connexion.
- **Activation obligatoire** (`app/(app)/totp-setup`, `pages/admin/TotpSetupPage`) :
  `AuthGuard` y envoie tout administrateur dont `/me` répond
  `totpEnrollmentRequired` (première connexion, TOTP réinitialisé), et en fait
  sortir les autres (`requiredPath`). L'API refuse d'ici là les routes
  d'administration (`TOTP_ENROLLMENT_REQUIRED`).
- `pages/user/TotpEnrollmentSteps` : activation (`enroll`, mot de passe) ou
  remplacement (`replace`, mot de passe et code de l'application actuelle), puis
  QR code généré dans le navigateur (bibliothèque `qrcode`, image `data:` autorisée
  par la CSP ; le secret en texte n'apparaît que sur demande et ne quitte pas la
  mémoire du composant) et premier code. Utilisé par `/totp-setup` et par
  `TotpSection` (« Mes infos » d'un admin : « Remplacer l'application »).
- `AdminPage` : badges « Super admin » et « TOTP activé / à activer ». Un super
  admin crée, réinvite, débloque, révoque un admin et réinitialise son TOTP
  (`AdminParts.rightsOn`, jamais sur un super admin ni sur lui-même ; création,
  révocation et réinitialisation confirmées par son mot de passe, refus affiché dans
  le dialogue) ; un admin simple voit le panel en lecture
  seule. `UsersPage` : tout admin débloque un utilisateur.

### Mobile first

Breakpoints alignés Tailwind : `useIsTablet()` = 768px (`md`), `useIsDesktop()`
= 1024px (`lg`). `Header`/`Footer` visibles `md+`, `Sidebar` `lg+`,
`BottomNavigation` mobile uniquement. Pattern de padding responsive répandu :
`p-4 sm:p-6`.

## Configuration

Aucune variable d'environnement sensible côté front : `NODE_ENV` (fourni par
Next) est la seule lue (`process.env.NODE_ENV` dans `QueryProvider` pour
activer les devtools React Query hors prod). L'API backend est appelée en
relatif (`baseURL: '/api'`, cf. `src/infrastructure/api/axios.ts`) — c'est
Traefik qui route `/api/*` vers `web-back`, pas une URL absolue configurée ici.

## Développement

```bash
pnpm dev      # next dev -p 3002 -H 0.0.0.0
pnpm build    # next build (output: 'standalone')
pnpm start    # next start -p 3002 (après build)
pnpm lint     # eslint
pnpm check    # tsc --noEmit
```

**Rechargement à chaud** : le serveur de dev tourne avec `next dev --webpack`. Turbopack,
le bundler par défaut de Next 16, ne détecte pas dans le conteneur les fichiers modifiés sur
l'hôte ; webpack les détecte grâce au polling activé dans `docker-compose.yml`
(`WATCHPACK_POLLING`). Les modifications sont rechargées à chaud (Fast Refresh) et la page
s'hydrate derrière Traefik. Si un changement n'apparaît pas :
`docker compose restart web-front`. Le port `3002` n'est **pas publié** par le conteneur
Docker : pour lancer le front hors Docker (`pnpm dev`, puis `http://localhost:3002`), arrêter
d'abord le conteneur `web-front`.

## Tests

```bash
pnpm test              # Vitest (couche logique : hooks, providers, schémas, api client)
pnpm test:watch
pnpm test:coverage
pnpm test:mutation      # Stryker — cf. stryker.config.mjs (mute la couche « back-like »)
```

E2E : **`pnpm test:e2e:web`** (depuis la racine du monorepo) — bascule le
conteneur `web-front` en **build prod** le temps des tests (build déterministe, sans
compilation à la volée, et seul mode où la CSP par zone est stricte), lance
Playwright (`playwright/` à la racine, 1 worker séquentiel, cleanup DB entre
chaque test), puis remet le conteneur en dev. Le build de production est obtenu par la surcharge
[`docker-compose.e2e.yml`](../../docker-compose.e2e.yml) (cible `production` du Dockerfile, sans
bind mounts — cf. le README racine, « Les fichiers Docker Compose »). Prérequis : stack Docker de
base up (`pnpm start`).

## Storybook

```bash
pnpm storybook          # dev, port 6006
pnpm build-storybook
```

Couverture : `ui/` (Alert, Button, Card, Input), `forms/` (LoginForm, SignupForm,
ForgotPasswordForm, ResetPasswordForm, TwoFactorCodeForm), `layout/` (Header, Sidebar,
BottomNavigation, Footer), `components/ErrorBoundary`, `pages/` (LandingPage,
ErrorPage, Home, AdminPage, TotpSetupPage, UserInfos, TwoFactorSettings).

Aucune infra de mock réseau (MSW...) dans ce projet — `.storybook/decorators.tsx`
mocke à la place :
- **Contextes React** : `MockProviders`/`withMockProviders` (Auth/Error/Sidebar),
  factories `mockUser`/`mockAuthValue`.
- **Réseau** : `installApiMock(handler)` intercepte les réponses de l'instance
  axios partagée (`@api/axios`) — laisse passer l'échec réseau réel (pas de
  backend dans Storybook), ou renvoie une réponse synthétique / une promesse
  qui ne résout jamais (état loading). Pour les composants à fetch automatique
  (`useQuery`), l'installation doit se faire pendant le rendu (initialiseur
  paresseux de `useState`), pas dans un `useEffect` — les effets enfants
  (dont le fetch de la query) s'exécutent avant celui du wrapper de la story.
- **Query client** : `MockQueryClientProvider` (client frais par story, sans
  retry) pour `AdminPage`/`UserInfos`.
- **Routeur Next** : mocké automatiquement par `@storybook/nextjs-vite` —
  ajouter `parameters: { nextjs: { appDirectory: true } }` sur toute story
  dont le composant appelle un hook de `next/navigation`.

## Docker

Le service s'appelle `web-front` (nom de container explicite).

```bash
pnpm restart:web-front          # depuis la racine : reconstruit l'image + recrée le conteneur
pnpm rebuild:web-front          # idem après suppression du conteneur ET de ses volumes anonymes
docker restart web-front        # restart sans rebuild
docker logs -f web-front
```

⚠️ Nouveau package workspace consommé (`@od-project/shared`, etc.) →
`restart:web-front` ne suffit pas, le volume anonyme `node_modules` reste périmé : utiliser
`pnpm rebuild:web-front`.

### Le Dockerfile (`apps/web-front/Dockerfile`)

**Contexte de build = la racine du monorepo** (`context: .`), comme pour les backs : les *catalogs* pnpm et
la dépendance workspace `@od-project/shared` l'exigent. Étapes (`node:24.22.1-alpine`) :

| Étape | Rôle |
|---|---|
| `base` | Alpine + pnpm |
| `dependencies` | Manifests + `packages/shared`, `pnpm install` |
| `development` | `next dev` avec hot reload ; code et cache en bind mount / volumes anonymes ; cible de `docker-compose.yml` et base de la surcharge E2E |
| `builder` | Construit le `dist/` de `@od-project/shared`, copie le code, `next build` |
| `production` | Image finale **minimale** (serveur Node autonome, sans pnpm ni outillage) |

Points importants :

- **`output: 'standalone'`** (cf. `next.config.ts`) : Next produit un serveur Node autonome. L'image de production ne
  copie que `.next/standalone` (serveur + `node_modules` tracé + packages workspace) et `.next/static` (assets hashés,
  non inclus dans standalone). Il n'y a pas de dossier `public/` dans l'app, donc rien à copier de ce côté.
- **`outputFileTracingRoot`** pointe sur la racine du monorepo : l'arborescence standalone est donc préfixée
  par `apps/web-front/`, d'où le démarrage `node apps/web-front/server.js`.
- Variables de l'image : `NODE_ENV=production`, `PORT=3002`, `HOSTNAME=0.0.0.0`. `.next/cache` est créé et
  donné à l'utilisateur `node` (cache de `fetch` de Next) ; le conteneur tourne en **utilisateur `node`**.
- Étape `development` : `.next` est **pré-créé avant le `chown`** pour que le volume anonyme hérite de
  l'utilisateur `node`. Sans cela, Docker l'initialise en root et Next échoue (`EACCES` sur `.next/dev`).
- **Aucune variable d'environnement applicative** n'est lue au runtime (l'API est appelée en relatif, cf.
  « Configuration »).
- **Sondes de santé** déclarées dans `docker-compose.prod.yml` (pas dans le Dockerfile) : `wget` sur
  `http://127.0.0.1:3002/` côté Docker (`127.0.0.1` et non `localhost` : Next écoute en IPv4 `0.0.0.0` et
  `localhost` se résout d'abord en `::1` dans Alpine), et sonde Traefik sur `/` (landing statique) qui retire un
  front bloqué du load balancer.

Comme web-back : pnpm via corepack (version = `packageManager` du `package.json` racine) et
`pnpm install --frozen-lockfile` (voir [le README web-back](../web-back/README.md#le-dockerfile-appsweb-backdockerfile)).
Next gère `SIGTERM` lui-même : le conteneur s'arrête en < 1 s.

## Bonnes pratiques

1. Pas de default export dans `src/` (imposé par Next uniquement pour les
   fichiers spéciaux de `app/`).
2. Erreurs gérées via `useError().handleError()` — jamais de `try/catch` +
   `alert()` ad hoc dans une page.
3. `data-testid` sur les éléments manipulés par les tests E2E Playwright.
4. Le front ne branche **jamais** sur le texte de `userMessage` : il lit
   `errorCode` renvoyé par le back (ex. `LOGIN_RECOVERY_REQUIRED` dans
   `LoginForm.tsx`).
5. Composants shadcn/ui + Tailwind pour le styling ; mobile first (cf.
   ci-dessus).

## Ressources

- [docs/ARCHITECTURE.md](../../docs/ARCHITECTURE.md) — vue d'ensemble transverse
- [Next.js Documentation](https://nextjs.org/docs)
- [shadcn/ui](https://ui.shadcn.com/)

---

# English version

## 📚 Web Front-End Documentation (Next.js)

> Practical overview of `apps/web-front/`. For the monorepo's cross-cutting architecture
> (full auth flows, shared packages, Docker/Traefik infra)
> see [`docs/ARCHITECTURE.md`](../../docs/ARCHITECTURE.md) at the root.

### Architecture

**Next.js App Router** app. *Routing* lives in `app/` (special files with a
default export required by Next); the application logic keeps a Clean
Architecture (domain / infrastructure / presentation) under `src/`.

```
apps/web-front/
├── app/                       # App Router — routing = file tree
│   ├── layout.tsx              # RootLayout (html/body, metadataBase) + <App> shell
│   ├── page.tsx                 # Landing `/` — STATIC (CSP zone 'unsafe-inline')
│   ├── globals.css              # Tailwind + shadcn CSS variables
│   ├── sitemap.ts / robots.ts   # SEO
│   ├── (public)/                # home/login/signup/verify-email/forgot-password/
│   │   │                        # reset-password/error — force-dynamic (CSP nonce), noindex
│   │   └── layout.tsx            # export const dynamic = 'force-dynamic'
│   └── (app)/                   # admin/user-infos — authenticated zone
│       └── layout.tsx            # AuthGuard (client-side /me validation) + force-dynamic
├── middleware.ts              # per-zone CSP (strict dynamic nonce / static unsafe-inline)
├── next.config.ts             # output: 'standalone', transpilePackages @od-project/shared
└── src/
    ├── domain/ports/            # ErrorHandlerPort (pure interface)
    ├── infrastructure/api/      # Axios (relative baseURL '/api'), CSRF, refresh interceptor
    ├── presentation/
    │   ├── app/                  # Application shell (provider composition)
    │   ├── pages/                 # Page components ('use client'), rendered by app/*/page.tsx
    │   ├── providers/              # AuthProvider, ErrorProvider, QueryProvider
    │   ├── guard/                  # AuthGuard ((app) zone)
    │   ├── contexts/ hooks/
    ├── components/
    │   ├── forms/                 # LoginForm, SignupForm, ForgotPasswordForm, ResetPasswordForm
    │   ├── layout/                 # Header, Sidebar, BottomNavigation, Footer
    │   └── ui/                     # shadcn/base-ui (Button, Input, Alert, Card...)
    ├── schemas/                  # Zod, re-export/compose @od-project/shared
    ├── types/ lib/ test/
```

#### Two rendering / CSP zones

A strict script CSP (`script-src 'self'`, without `'unsafe-inline'`) is
incompatible with App Router **static** rendering (inline scripts of the RSC
payload). Only `/` needs static rendering for SEO; everything else
(home/login/signup/verify-email/forgot-password/reset-password/error + authenticated
zone) is `noindex` and rendered **dynamically** with a strict nonce.

| Zone          | Routes                                          | Rendering | `script-src`                          |
|---------------|--------------------------------------------------|----------|----------------------------------------|
| Public SEO    | `/` (future `company/[slug]`)                    | static   | `'self' 'unsafe-inline'`               |
| Everything else | `(public)` + `(app)`                            | dynamic  | `'self' 'nonce-…' 'strict-dynamic'`    |

Next applies the nonce only on routes with `dynamic = 'force-dynamic'`
(see `app/(public)/layout.tsx`, `app/(app)/layout.tsx`). Full detail and
rationale of the discarded options (nonce alone, `experimental.sri`): comment at the
top of [`middleware.ts`](./middleware.ts). In **dev**, the CSP is in permissive
`Report-Only` mode (HMR, Next tooling) — the strict per-zone policy
is only really exercised in a **production build**.

#### Routing

Navigation through Next's `useRouter`/`redirect`; state passed from one page to another
(e.g. the email to verify after signup) goes through the URL **fragment**, read in the
browser by the `useHashParam` hook — for example `/verify-email#email=…` (signup
redirects there, and the login's "email not verified" block sends there too). Next has
no navigation `state`. Email links follow the same rule (`/reset-password#token=…`,
`/admin-invitation#email=…`): the fragment is never sent to the server, so no token
or address ends up in access logs. `?` stays reserved for parameters the server needs
to build the page.

#### Protection of authenticated routes

`/admin` and `/user-infos` are protected **only by a client-side
`AuthGuard`** (spinner, `/me`, transparent refresh). `/home` is public (`(public)`
group): the header offers Login and Signup to visitors there. **No Next middleware
redirects based on the presence of a cookie.**

- `app/(app)/layout.tsx` (server) mounts `<AuthGuard>` around the protected pages.
- `AuthGuard` (`'use client'`): spinner while loading, redirect to
  `/` if unauthenticated, otherwise renders `{children}`. No "flash" of protected
  content: until `/me` has answered, only the spinner is rendered (a URL
  flash remains, `/admin` then `/`, harmless).

**Why not a middleware**: a middleware that redirects on the **absence** of the
`__session` cookie (access JWT, 15 min, path `/`) breaks the "inactive for more than
15 min" case: the browser deletes the expired `__session`, but `__refresh` (7 days,
path `/api/auth`, hence **invisible to the middleware**) is still valid. The
middleware would wrongly eject a user that `AuthGuard` (`/me` → 401 →
transparent refresh) keeps logged in. Widening the refresh path to make it
readable would break a deliberate trade-off: this path limits the exposure of the
most sensitive token (the longest-lived) to the requests that need it only.

**Discarded options**: a non-secret hint cookie read by the middleware, or a
refresh rotation at the edge, would give an immediate server redirect for a
logged-out visitor on a protected URL. The gain only concerns that rare case,
`/me` would remain indispensable for the real check, and rotation at the edge
would duplicate NestJS's rotation and revocation logic. To revisit
only if this case becomes a measured problem.

**Session that cannot be checked**: only a refusal by the server (401) logs the user out.
When `/me` or the refresh fails for another reason (network, 5xx,
`infrastructure/api/session-errors`), `AuthProvider` exposes `unavailable` and
`AuthGuard` shows a "Retry" screen instead of sending the user to the home page.

#### Password change

`pages/user/ChangePasswordSettings` ("Mes infos"): current password, new one and
confirmation. The other sessions are closed, this one goes on, and an email warns the
account holder.

#### Second factor

- `components/forms/TwoFactorCodeForm`: code screen shown by `LoginForm` after the
  password (challenge token kept in memory only). `EMAIL` method: code received by
  email and resend link. `TOTP` method (administrator): authenticator app code only,
  no resend, no backup code; at the 5th failure (`LOGIN_RECOVERY_REQUIRED`),
  `LoginForm` opens login recovery.
- **Required enrollment** (`app/(app)/totp-setup`, `pages/admin/TotpSetupPage`):
  `AuthGuard` sends there every administrator whose `/me` answers
  `totpEnrollmentRequired` (first login, TOTP reset), and sends the others away
  (`requiredPath`). Until then the API refuses the administration routes
  (`TOTP_ENROLLMENT_REQUIRED`).
- `pages/user/TotpEnrollmentSteps`: enrollment (`enroll`, password) or replacement
  (`replace`, password and a code of the current app), then a QR code generated in
  the browser (`qrcode` library, `data:` image allowed by the CSP; the secret in
  text only appears on request and never leaves the component's memory) and a first
  code. Used by `/totp-setup` and by `TotpSection` (an admin's "Mes infos":
  "Replace the app").
- `AdminPage`: "Super admin" and "TOTP enabled / to enable" badges. A super admin
  creates, re-invites, unblocks, revokes an admin and resets their TOTP
  (`AdminParts.rightsOn`, never on a super admin nor on themselves; creating,
  revoking and resetting are confirmed by their password, a refusal is shown in the
  dialog); a regular admin sees the panel read-only.
  `UsersPage`: every admin unblocks a user.

#### Mobile first

Tailwind-aligned breakpoints: `useIsTablet()` = 768px (`md`), `useIsDesktop()`
= 1024px (`lg`). `Header`/`Footer` visible `md+`, `Sidebar` `lg+`,
`BottomNavigation` mobile only. Common responsive padding pattern:
`p-4 sm:p-6`.

### Configuration

No sensitive environment variable on the front-end side: `NODE_ENV` (provided by
Next) is the only one read (`process.env.NODE_ENV` in `QueryProvider` to
enable the React Query devtools outside prod). The backend API is called
relatively (`baseURL: '/api'`, see `src/infrastructure/api/axios.ts`) — it is
Traefik that routes `/api/*` to `web-back`, not an absolute URL configured here.

### Development

```bash
pnpm dev      # next dev -p 3002 -H 0.0.0.0
pnpm build    # next build (output: 'standalone')
pnpm start    # next start -p 3002 (after build)
pnpm lint     # eslint
pnpm check    # tsc --noEmit
```

**Hot reload**: the dev server runs `next dev --webpack`. Turbopack, the default
bundler of Next 16, does not detect inside the container the files modified on the
host; webpack does, thanks to the polling enabled in `docker-compose.yml`
(`WATCHPACK_POLLING`). Changes are hot-reloaded (Fast Refresh) and the page hydrates
behind Traefik. If a change does not show up: `docker compose restart web-front`.
Port `3002` is **not published** by the Docker container: to run the front end outside
Docker (`pnpm dev`, then `http://localhost:3002`), stop the `web-front` container first.

### Tests

```bash
pnpm test              # Vitest (logic layer: hooks, providers, schemas, api client)
pnpm test:watch
pnpm test:coverage
pnpm test:mutation      # Stryker — see stryker.config.mjs (mutates the "back-like" layer)
```

E2E: **`pnpm test:e2e:web`** (from the monorepo root) — switches the
`web-front` container to a **production build** for the duration of the tests (deterministic
build, no on-the-fly compilation, and the only mode where the per-zone CSP is strict), runs
Playwright (`playwright/` at the root, 1 sequential worker, DB cleanup between
each test), then puts the container back in dev. The production build is obtained through the
[`docker-compose.e2e.yml`](../../docker-compose.e2e.yml) override (`production` target of the Dockerfile, without
bind mounts — see the root README, "Docker Compose files"). Prerequisite: base Docker stack
up (`pnpm start`).

### Storybook

```bash
pnpm storybook          # dev, port 6006
pnpm build-storybook
```

Coverage: `ui/` (Alert, Button, Card, Input), `forms/` (LoginForm, SignupForm,
ForgotPasswordForm, ResetPasswordForm, TwoFactorCodeForm), `layout/` (Header, Sidebar,
BottomNavigation, Footer), `components/ErrorBoundary`, `pages/` (LandingPage,
ErrorPage, Home, AdminPage, TotpSetupPage, UserInfos, TwoFactorSettings).

No network mock infra (MSW...) in this project — `.storybook/decorators.tsx`
mocks instead:
- **React contexts**: `MockProviders`/`withMockProviders` (Auth/Error/Sidebar),
  factories `mockUser`/`mockAuthValue`.
- **Network**: `installApiMock(handler)` intercepts the responses of the shared
  axios instance (`@api/axios`) — lets the real network failure through (no
  backend in Storybook), or returns a synthetic response / a promise
  that never resolves (loading state). For auto-fetching components
  (`useQuery`), installation must happen during rendering (lazy
  `useState` initializer), not in a `useEffect` — child effects
  (including the query's fetch) run before the story wrapper's.
- **Query client**: `MockQueryClientProvider` (fresh client per story, no
  retry) for `AdminPage`/`UserInfos`.
- **Next router**: mocked automatically by `@storybook/nextjs-vite` —
  add `parameters: { nextjs: { appDirectory: true } }` on any story
  whose component calls a `next/navigation` hook.

### Docker

The service is called `web-front` (explicit container name).

```bash
pnpm restart:web-front          # from the root: rebuilds the image + recreates the container
pnpm rebuild:web-front          # same after removing the container AND its anonymous volumes
docker restart web-front        # restart without rebuild
docker logs -f web-front
```

⚠️ New workspace package consumed (`@od-project/shared`, etc.) →
`restart:web-front` is not enough, the anonymous `node_modules` volume stays stale: use
`pnpm rebuild:web-front`.

#### The web-front Dockerfile (`apps/web-front/Dockerfile`)

**Build context = the monorepo root** (`context: .`), as for the backs: the pnpm *catalogs* and
the `@od-project/shared` workspace dependency require it. Stages (`node:24.22.1-alpine`):

| Stage | Role |
|---|---|
| `base` | Alpine + pnpm |
| `dependencies` | Manifests + `packages/shared`, `pnpm install` |
| `development` | `next dev` with hot reload; code and cache in bind mount / anonymous volumes; target of `docker-compose.yml` and base of the E2E override |
| `builder` | Builds `@od-project/shared`'s `dist/`, copies the code, `next build` |
| `production` | **Minimal** final image (standalone Node server, no pnpm or tooling) |

Important points:

- **`output: 'standalone'`** (see `next.config.ts`): Next produces a standalone Node server. The production image
  copies only `.next/standalone` (server + traced `node_modules` + workspace packages) and `.next/static` (hashed assets,
  not included in standalone). There is no `public/` folder in the app, so nothing to copy on that side.
- **`outputFileTracingRoot`** points to the monorepo root: the standalone tree is therefore prefixed
  with `apps/web-front/`, hence the startup `node apps/web-front/server.js`.
- Image variables: `NODE_ENV=production`, `PORT=3002`, `HOSTNAME=0.0.0.0`. `.next/cache` is created and
  given to the `node` user (Next's `fetch` cache); the container runs as the **`node` user**.
- `development` stage: `.next` is **pre-created before the `chown`** so that the anonymous volume inherits the
  `node` user. Without this, Docker initializes it as root and Next fails (`EACCES` on `.next/dev`).
- **No application environment variable** is read at runtime (the API is called relatively, see
  "Configuration").
- **Health probes** declared in `docker-compose.prod.yml` (not in the Dockerfile): `wget` on
  `http://127.0.0.1:3002/` on the Docker side (`127.0.0.1` rather than `localhost`: Next listens on IPv4 `0.0.0.0` and
  `localhost` resolves to `::1` first in Alpine), and a Traefik probe on `/` (static landing) that removes a
  stuck front end from the load balancer.

Like web-back: pnpm via corepack (version = the root `package.json`'s `packageManager`) and
`pnpm install --frozen-lockfile` (see [the web-back README](../web-back/README.md#the-web-back-dockerfile-appsweb-backdockerfile)).
Next handles `SIGTERM` itself: the container stops in < 1 s.

### Good practices

1. No default export in `src/` (required by Next only for the
   special files of `app/`).
2. Errors handled through `useError().handleError()` — never an ad hoc `try/catch` +
   `alert()` in a page.
3. `data-testid` on the elements manipulated by the Playwright E2E tests.
4. The front end **never** branches on the text of `userMessage`: it reads
   the `errorCode` returned by the back end (e.g. `LOGIN_RECOVERY_REQUIRED` in
   `LoginForm.tsx`).
5. shadcn/ui components + Tailwind for styling; mobile first (see
   above).

### Resources

- [docs/ARCHITECTURE.md](../../docs/ARCHITECTURE.md) — cross-cutting overview
- [Next.js Documentation](https://nextjs.org/docs)
- [shadcn/ui](https://ui.shadcn.com/)
