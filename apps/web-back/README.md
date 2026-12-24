# 📚 Documentation Back-End Web (NestJS)

> 🇬🇧 [English version below](#english-version)

> Vue d'ensemble pratique de `apps/web-back/`. Pour l'architecture transverse du
> monorepo (flux auth complets, packages partagés, séparation web/mobile,
> infra Docker/Traefik) voir [`docs/ARCHITECTURE.md`](../../docs/ARCHITECTURE.md) à la racine.

## Architecture

### Feature modules NestJS

Pas de Clean Architecture en couches séparées (domain/application/infrastructure),
pas d'use cases ni d'orchestrators : **1 module NestJS par feature**, qui
consolide controller + service + DTO. Le service porte toute la logique métier
de la feature ; les ports ne sont créés que pour de vraies frontières I/O
(signature de token, hash de mot de passe, mailer...), pas pour du code interne
au monolithe.

```
apps/web-back/src/
├── features/          # Une feature = un module Nest autonome
│   ├── auth/          # signup/login/logout/refresh/verify-email-code/
│   │   │              # forgot-password/reset-password/login-with-code
│   │   ├── guards/    # AuthGuard (vérifie le JWT en cookie)
│   │   └── services/  # activation du TOTP, invitation d'administrateur
│   ├── admin/         # CRUD admin, unblock (filet de secours)
│   ├── csrf/          # GET /api/csrf-token
│   └── maintenance/   # purge quotidienne des codes et jetons périmés
├── shared/            # Transverse à toutes les features
│   ├── audit/         # IP et appareil de la requête, pour le journal
│   └── guards/        # RolesGuard (vérifie le rôle de l'utilisateur)
├── lib/
│   ├── csrf.ts        # csrf-csrf (double-submit)
│   └── env.ts         # variables propres au web (cf. `createEnvValidator`)
├── prisma/            # PrismaService (@Global, injecté partout)
└── main.ts            # bootstrap : Helmet/CSP, CORS, ZodValidationPipe, Swagger (hors prod)
```

Les parcours d'authentification communs aux deux backs (`AuthCoreService`, sessions,
gardes, suppression de compte) viennent de `@od-project/nest-auth` ; le journal, le
filtre d'erreurs, les sondes `/api/health*`, les limites de débit et la validation
des variables d'environnement, de `@od-project/nest-common`.

`features/users/` (controller + DTO uniquement) et la logique métier
`UsersService`/adapters/entités viennent du package partagé
`@od-project/nest-users`, consommé aussi par `apps/mobile-back/`. Idem pour
l'email de vérification (`@od-project/nest-email-verification`), le mailer
(`@od-project/nest-mailer`), l'outbox (`@od-project/nest-outbox`), le reset
mot de passe (`@od-project/nest-password-reset`), la récupération de
connexion par code (`@od-project/nest-login-recovery`) et le journal d'audit
(`@od-project/nest-audit`). L'outil de rotation de clé de chiffrement
(`@od-project/reencryption`, `pnpm reencrypt`) n'est embarqué que dans l'image de
`web-back`.

### Pattern d'une feature

```
controller → service (DI Nest standard) → adapter | port → Prisma | service externe
```

- **Controller** : décorateurs Swagger (`@ApiTags`, `@ApiOperation`...),
  `@UseGuards(AuthGuard)` sur les routes protégées, `@CurrentUser()` pour
  récupérer l'utilisateur, `@Throttle()` sur les endpoints sensibles.
- **Service** : `@Injectable()`, injection par constructeur, aucun type Prisma
  ne doit fuir (passer par un adapter pour les entités persistées).
- **DTO** : schémas Zod (souvent partagés via `@od-project/shared`), générés
  en classes Swagger-compatibles via `createZodDto()` (nestjs-zod),
  validés par le `ZodValidationPipe` global.
- **Exception** : `BusinessException(message, userMessage, status, errorCode?)`.
  `errorCode` est le seul canal de discrimination utilisable côté front —
  ne jamais dériver une condition front sur le texte de `userMessage`.

## Configuration

### Variables d'environnement

Copier `.env.example` vers `.env` et générer les secrets requis. Chaque commande
produit un secret de 32 octets (64 caractères hexadécimaux) — **à relancer pour
chaque variable**, ne jamais réutiliser une valeur d'une variable à l'autre :

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Variables obligatoires :

| Variable | Format | Remarque |
|---|---|---|
| `JWT_SECRET` | 32 caractères min. (64 hex conseillés) | signature des JWT |
| `COOKIE_SECRET` | 32 caractères min. (64 hex conseillés) | signature des jetons CSRF |
| `BLIND_INDEX_KEY` | 64 hex exactement | **toujours requise** (index de recherche de l'email et de l'IP), **différente** d'`ENCRYPTION_KEY`. Ne jamais la changer sans ré-indexer la base |
| `DATABASE_URL` | URL PostgreSQL | |
| `FRONT_URL` | Origine publique du front (`https://…`) | **Obligatoire en production** (le démarrage échoue sinon) : origine autorisée par le CORS et base des liens dans les mails (reset de mot de passe, code de récupération, alerte nouvelle connexion). En dev : défaut `https://mondomain.localhost` |
| `ENCRYPTION_KEY` | 64 hex exactement | requise si `ENABLE_DATA_ENCRYPTION=true` (obligatoire en production) |

Le reste a des défauts sensés en dev (voir le détail et les commentaires dans
`.env.example` : `LOGIN_RECOVERY_THRESHOLD`, `THROTTLE_*`,
`MAILER_ADAPTER`/`BREVO_*`, `ENABLE_DATA_ENCRYPTION`).
Validation stricte au boot via Zod (`src/lib/env.ts`) — crash immédiat si invalide.

⚠️ **`THROTTLE_*` sont ignorées en production** : au-delà de `NODE_ENV=production`,
les défauts sécurisés (100 global / 5 login-signup / 3 refresh) sont forcés en
dur dans `packages/nest-common/src/http/throttle.ts`, pour qu'un `.env` mal copié n'ouvre pas la porte
au brute force.

## Base de données (Prisma)

Le schéma est **centralisé** dans
[`packages/db-schema/prisma/schema.prisma`](../../packages/db-schema/prisma/schema.prisma)
— source unique, consommée aussi par `apps/mobile-back/` et `playwright/`.
**`web-back` est le seul exécuteur des migrations** en runtime (mobile-back ne
fait que `prisma generate`).

### Commandes (exécutent dans le container Docker)

```bash
pnpm prisma:migrate:create   # crée une migration sans l'appliquer
pnpm prisma:migrate:dev      # crée + applique une migration en dev
pnpm prisma:migrate:apply    # `prisma migrate deploy` dans le conteneur de dev (⚠️ ne marche pas en prod, cf. « Migrations en production »)
pnpm prisma:dbpush           # push direct sans migration (dev only)
```

### Workflow de migration

1. Modifier `packages/db-schema/prisma/schema.prisma`
2. `cd apps/web-back && pnpm prisma:migrate:dev --name <nom_explicite>`
3. Le fichier de migration atterrit dans `packages/db-schema/prisma/migrations/`
4. Committer le schéma **et** la migration ensemble

### Style du schéma

`id String @id @default(uuid())` (pas `cuid()`), champs en camelCase,
`DateTime @db.Timestamptz(3)` pour les timestamps réels. Exemple (`User`,
simplifié) :

```prisma
model User {
  id              String    @id @default(uuid())
  firstName       String
  lastName        String
  email           String    @unique
  password        String
  role            Role      @default(USER)
  isBlocked       Boolean   @default(false)
  tokenVersion    Int       @default(0)
  emailVerifiedAt DateTime? @db.Timestamptz(3)

  userInfos          UserInfos?
  loginAttempt       LoginAttempt?
  refreshTokens      RefreshToken[]
  loginRecoveryCodes LoginRecoveryCode[]
  // ...
}
```

### Transactions

Pas de repository ni d'orchestrator : le service appelle directement
`this.prisma.$transaction(async (tx) => { ... })`, et passe `tx` en paramètre
aux méthodes qui doivent participer à la même transaction (y compris celles
des packages partagés, ex. `usersService.createUserTx(tx, data, passwordHash)`).
Exemple réel (signup — création user + userInfos + code de vérification email
en une seule transaction, cf. `AuthCoreService` de `nest-auth`) :

```typescript
await this.prisma.$transaction(async (tx) => {
  const createdUser = await this.usersService.createUserTx(
    tx,
    { firstName, lastName, email, role: Role.USER, isBlocked: false },
    passwordHash,
  );
  await tx.userInfos.create({ data: UserInfosAdapter.toPrismaCreate({ userId: createdUser.id, gender, birthdate, rgpdConsent: false }) /* date chiffrée + mois en clair */ });
  await this.emailVerification.issueCode({ userId: createdUser.id, email, firstName, tx });
});
```

Règles : pas de transactions imbriquées, lectures hors transaction quand
possible (ex. vérifier qu'un email n'existe pas avant d'ouvrir la transaction).

Frontières transactionnelles principales :

| Opération | Contenu de la transaction | Pourquoi |
|---|---|---|
| `AuthService.signup` | User + UserInfos + code de vérification + **enqueue outbox** | Tout ou rien : pas de compte sans son mail de vérification en file |
| `UsersService.deleteUser` | `outbox.deletePendingByUserId` **puis** `user.delete` | Ne pas envoyer de mail à un compte supprimé (l'ordre est critique) |

Le refresh des tokens et le compteur d'échecs de connexion ne sont **pas**
transactionnels (des opérations isolées suffisent). Le mécanisme d'envoi des mails
(outbox, retries, idempotence) est décrit dans
[packages/nest-outbox](../../packages/nest-outbox/README.md).

## Sécurité

### Authentification (double token, cookies)

- **Access token** : JWT 15 min (`ACCESS_TOKEN_EXPIRATION`), HS256 (jose), cookie HttpOnly
  `__session` (path `/`, même durée). Payload : `{ sub: userId, tokenVersion }` — **ni
  email ni rôle dans le token** (relu en DB à chaque requête via `AuthGuard` →
  `SessionService.verifyAccessToken`, pour refléter un changement de rôle sans
  attendre l'expiration du token).
- **Refresh token** : JWT 7 jours (`REFRESH_TOKEN_EXPIRATION`), cookie HttpOnly `__refresh` (path
  `/api/auth`), hash SHA-256 stocké en DB, rotation à chaque `/auth/refresh`,
  détection de reuse (révoque toute la famille de tokens si un refresh rotaté
  depuis plus de 30 s est rejoué).
- **`tokenVersion`** : incrémenté au logout → invalide tous les access tokens
  déjà émis immédiatement (pas besoin d'attendre leur expiration).
- **Guards** : `AuthGuard` (vérifie le JWT, attache `req.user`) +
  `RolesGuard`/`@Roles(Role.ADMIN)` pour les routes admin.

### CSRF

Double-submit cookie via `csrf-csrf` (`src/lib/csrf.ts`) :
- Cookie `__Host-token` (non-HttpOnly — doit être lisible en JS côté front pour
  être renvoyé), `sameSite=lax`, `secure=true`, sans `Domain` (préfixe `__Host-`).
- Header `x-csrf-token` requis sur les requêtes mutantes.
- Chaque jeton est lié par HMAC à un identifiant aléatoire propre au navigateur,
  cookie `__Host-csrf-id` (HttpOnly) : un jeton présenté avec l'identifiant d'un
  autre navigateur, ou sans identifiant, est refusé.
- `GET /api/csrf-token` : pose l'identifiant s'il manque (`ensureCsrfSessionId`)
  puis émet le jeton ; le front l'appelle à chaque chargement de l'app.
- Jeton absent ou invalide : **403 `CSRF_INVALID`** (`GlobalExceptionFilter`).

### Durcissement de l'application (`main.ts`)

- Corps de requête limité à **10 ko** (anti-DoS), **Helmet** pour les en-têtes de
  sécurité (HSTS et les autres en-têtes posés par Traefik : cf.
  [traefik/README.md](../../traefik/README.md)).
- `trust proxy = 1` (un seul saut : Traefik) : `req.ip` est l'IP réelle du client,
  utilisée par le rate limiting et le journal d'audit.
- `GlobalExceptionFilter`, `ZodValidationPipe` global, **CORS** restreint à
  `FRONT_URL`, Swagger désactivé en production.
- **Rate limiting** (`throttleLimit` de `nest-common`) : 100 req/60 s global, 5 req/60 s
  login/signup/vérification, 3 req/60 s refresh. En production
  (`NODE_ENV=production`), ces valeurs sont **forcées en dur** : aucune variable
  d'environnement ne peut les affaiblir.
- **Validation des variables d'environnement au boot** (Zod, `lib/env.ts`), crash
  immédiat si invalide, avec des contrôles croisés (`ENABLE_DATA_ENCRYPTION=true`
  impose une `ENCRYPTION_KEY` valide, `MAILER_ADAPTER=brevo` impose les `BREVO_*`).

### Autres mesures du code

- **Purge quotidienne** (`features/maintenance`, 4 h) : codes à 6 chiffres et liens
  de réinitialisation créés il y a plus de 24 h (fenêtre des quotas), appareils de
  confiance et refresh tokens expirés. Les refresh tokens révoqués encore valides
  restent : la détection de réutilisation en a besoin.
- **Anti-énumération, et ses limites** : un email inconnu reçoit la même réponse, dans
  le même temps (`@EqualizedResponseTime`, 300 ms), qu'un compte existant pour
  l'inscription, un mauvais mot de passe sous le seuil, les codes, les renvois et le
  mot de passe oublié. **Limite assumée** : après `LOGIN_RECOVERY_THRESHOLD` mauvais
  mots de passe, `LOGIN_RECOVERY_REQUIRED` révèle que le compte existe (et le
  bloque), car le parcours de récupération en a besoin ; le throttle par IP ralentit
  l'énumération sans l'empêcher. Bloquer un compte ne suffit pas à en priver le
  titulaire : au quota de codes de récupération, un lien de réinitialisation part à
  la place (il débloque aussi le compte), et un lien valide n'est jamais annulé par
  une nouvelle demande.
- **Suppression de compte** : `DELETE /api/users/:id` exige le mot de passe de la
  personne qui supprime (corps `{ password }`, vérifié contre son propre hash, y compris
  quand un admin supprime un autre compte : 400 `INVALID_PASSWORD`). Un admin ne supprime
  par cette route que des comptes `USER` (403 `ADMIN_ACCOUNT_PROTECTED`) : un autre admin
  se révoque depuis le panel, par un super admin. Le **dernier admin** et le **dernier
  super admin** ne peuvent pas être supprimés (409 `LAST_ADMIN`, `LAST_SUPER_ADMIN`,
  comptage et suppression en transaction SERIALIZABLE).
- **Changement de mot de passe** : `POST /api/auth/change-password` exige l'actuel,
  annule les liens et codes de réinitialisation, ferme toutes les sessions sauf celle qui
  agit, retire les appareils de confiance et prévient le titulaire par mail.
- **Logs et erreurs** : seuls des `userId` sont journalisés (jamais d'email ni de token),
  le logger lève sur toute clé sensible, `GlobalExceptionFilter` masque la pile en
  production, et un conflit Prisma `P2002` ne révèle pas le nom du champ.
- **Emails** : toute valeur dynamique en texte est échappée ; les liens viennent de
  `FRONT_URL` + `encodeURIComponent(token)`.
- **Aléa** : tokens et codes via `randomBytes` / `randomInt` ; les limiteurs en mémoire
  (par email) sont bornés à 10 000 entrées, avec l'email normalisé comme le blind index.
- **Injection** : aucune requête SQL brute (`$queryRaw` / `$executeRaw`), tout passe par
  Prisma ; validation Zod globale.
- **`/api/health/ready`** est limitée comme le reste (100 requêtes/min par IP en
  production) derrière un simple `SELECT 1`.
- **Socket Docker** : en production, Traefik ne monte pas le socket ;
  `docker-compose.prod.yml` ajoute `socket-proxy` (`tecnativa/docker-socket-proxy`,
  `CONTAINERS=1`, tout le reste en 403) sur un réseau interne partagé avec Traefik
  seul. Le développement garde le montage direct.

### Données personnelles : ce qui est chiffré ou non

- **Chiffrés en AES-256-GCM** (`ENABLE_DATA_ENCRYPTION=true`) : `User.firstName`,
  `lastName`, `email`, `UserInfos.birthdate` (date complète) et le payload de l'outbox.
  `User.emailHash` est un blind index (HMAC), pas du chiffrement.
- **En clair, volontairement** : `UserInfos.gender` et `UserInfos.birthMonth`
  (mois et année, toujours le 1er du mois : le vrai jour n'existe jamais en clair).
  Rattachés à un `userId` aléatoire sans nom ni email lisibles, ils ne permettent pas
  d'identifier une personne, et servent aux statistiques SQL
  ([packages/db-schema](../../packages/db-schema/README.md)) qu'un chiffrement non
  déterministe empêcherait.
- **Un seul point d'écriture** : `UserInfosAdapter.toPrismaCreate` écrit `birthdate` et
  `birthMonth` ensemble ; ne jamais écrire `birthMonth` à la main.
- **Âge minimum 15 ans** (âge du consentement numérique en France), contrôle exact à
  la saisie (`ageFromBirthdate`, `packages/shared`) : années révolues, borne de 120 ans,
  date future refusée, calcul sur les composantes de la date (jamais sur un `Date`, à
  cause des fuseaux). À valider avec un juriste avant la production.
- **Tranches d'âge** : ne jamais les stocker, les calculer à la requête ; masquer les
  cases de moins de 5 à 10 personnes. Si un code postal ou une adresse est ajouté un
  jour, réévaluer : date de naissance + sexe + localisation permettent une
  ré-identification.
- **Pour que la protection ait un sens** : `ENABLE_DATA_ENCRYPTION=true` en production,
  et `ENCRYPTION_KEY` / `BLIND_INDEX_KEY` stockées à part des sauvegardes de la base.
  `validateEnv()` refuse une clé manifestement faible, mais la vraie garantie est de la
  générer avec `openssl rand -hex 32`.
- **Journal d'audit** ([packages/nest-audit](../../packages/nest-audit/README.md)) : IP
  chiffrée + blind index, appareil en blind index, lignes sans clé étrangère purgées
  après `AUDIT_RETENTION_DAYS` (365 jours par défaut). L'IP et l'appareil sont falsifiables
  ou éphémères : un signal, pas une preuve. La durée de conservation et la mention
  dans la politique de confidentialité sont à valider avec un juriste.

### Mots de passe et chiffrement

- **Argon2id** (`Argon2PasswordService`, implémente le port `PasswordService`).
- **Chiffrement optionnel** des données sensibles via le package
  `@od-project/encryption` (AES-256-GCM non-déterministe pour les noms et l'email ;
  recherche/unicité de l'email via un blind index HMAC, colonne `emailHash`). Activé via `ENABLE_DATA_ENCRYPTION=true` +
  `ENCRYPTION_KEY`. **Obligatoire en production** (validé au boot).

## API

Toutes les routes sont préfixées `/api` (`app.setGlobalPrefix('api')`).

```
# auth (features/auth/auth.controller.ts)
POST   /api/auth/signup
POST   /api/auth/login
POST   /api/auth/logout
POST   /api/auth/refresh
POST   /api/auth/verify-email-code
POST   /api/auth/resend-verification
POST   /api/auth/forgot-password
POST   /api/auth/reset-password
POST   /api/auth/change-password
POST   /api/auth/admin-invitation/verify-code
POST   /api/auth/admin-invitation/resend-code
POST   /api/auth/login-with-code
POST   /api/auth/resend-login-code
POST   /api/auth/login/verify-2fa
POST   /api/auth/login/resend-2fa
PATCH  /api/auth/two-factor
POST   /api/auth/two-factor/totp/setup
POST   /api/auth/two-factor/totp/confirm
POST   /api/auth/two-factor/totp/replace
POST   /api/auth/two-factor/totp/replace/confirm
GET    /api/auth/me

# admin (features/admin/admin.controller.ts, ADMIN avec TOTP actif)
GET    /api/admin/users
POST   /api/admin/users                  (super admin)
PATCH  /api/admin/users/:id/unblock      (cible admin : super admin seulement)
POST   /api/admin/users/:id/invitation   (super admin)
DELETE /api/admin/users/:id              (super admin)
DELETE /api/admin/users/:id/totp         (super admin)

# users (features/users/users.controller.ts, controller/DTO locaux, logique dans @od-project/nest-users)
GET    /api/users
POST   /api/users/search
DELETE /api/users/:id
PATCH  /api/users/me/rgpd-consent

# csrf / health
GET    /api/csrf-token
GET    /api/health
GET    /api/health/ready
GET    /api/health/live
```

### Flux d'authentification

Routes protégées par `AuthGuard` : `logout`, `me`, `change-password`, `two-factor*`,
`users/*`, `admin/*` (`GET /users` et `admin/*` aussi par `RolesGuard` ADMIN ; règles de
`DELETE /users/:id` : « Autres mesures du code »). Les routes d'`auth` sont limitées par le throttle « auth »
(`refresh` a le sien).

**Inscription, vérification, connexion**

1. `POST /auth/signup` : le mot de passe est toujours haché (Argon2id), même si
   l'email existe déjà (temps constant). Email déjà pris : retour silencieux
   identique (anti-énumération). Sinon, **une transaction** crée `User`,
   `UserInfos` (date chiffrée + mois en clair) et le code de vérification, et
   enfile le mail dans l'outbox. Réponse 201, **aucun token** (pas d'auto-login).
   Âge minimum : 15 ans révolus.
2. L'outbox envoie un mail avec un **code à 6 chiffres** (aucun lien, valable
   5 minutes).
3. `POST /auth/verify-email-code { email, code }` : email inconnu et mauvais code
   donnent la même erreur. Au 3ᵉ mauvais essai, le code est mort (même le bon est
   refusé) : il faut en redemander un (`POST /auth/resend-verification`, 1 par
   minute et par email).
4. `POST /auth/login` : recherche par `emailHash` ; email inconnu : vérification
   Argon2 contre un hash factice puis `Identifiants invalides` (même réponse, même
   temps qu'un mauvais mot de passe) ; si `isBlocked`, le mot de passe n'est **pas
   vérifié** et la réponse est `LOGIN_RECOVERY_REQUIRED` ; sinon `failedAttempts++`
   **avant** la comparaison (des requêtes simultanées ne peuvent pas dépasser le
   seuil) ; mauvais mot de passe : `Identifiants invalides`, et au seuil
   `LOGIN_RECOVERY_THRESHOLD` (défaut 3) le compte est bloqué et un code de
   récupération est envoyé ; bon mot de passe : compteur remis à zéro, puis
   `assertVerified` (sinon `EMAIL_NOT_VERIFIED`), access (15 min) et refresh
   (7 jours) signés, hash du refresh stocké en base, cookies `__session` et
   `__refresh` posés.

**Refresh** : signature et claims vérifiés, recherche du hash en base, puis rotation :
l'ancien hash est révoqué, un nouveau couple est émis. Un token rotaté depuis moins de
30 s est encore accepté (deux onglets, réponse perdue par le réseau). Au-delà, le
rejouer révoque **toute la famille** et incrémente `tokenVersion` (vol présumé). **Logout** :
`tokenVersion++` (invalide tous les access tokens) et révocation de tous les
refresh tokens.

**Mot de passe oublié** : `POST /auth/forgot-password` répond 200 dans tous les cas
(email inconnu ou demande limitée : no-op silencieux) ; le mail contient un lien
`FRONT_URL/reset-password#token=…` (1 h ; jeton dans le fragment, jamais envoyé au
serveur ni écrit dans les journaux). `POST /auth/reset-password` écrit le mot de
passe et consomme le token dans une transaction, puis invalide toutes les sessions
(`tokenVersion++`, révocation des refresh) et prévient le titulaire par mail. Un token
rejoué ou expiré est toujours refusé.

**Récupération par code** : après le blocage, le mail contient un code à 6 chiffres
(5 min, 3 essais). `POST /auth/login-with-code` le vérifie, **débloque le compte** et
renvoie les mêmes tokens qu'un login. `POST /auth/resend-login-code` n'émet un code que
si le compte est bloqué. L'endpoint admin `PATCH /admin/users/:id/unblock` reste un
secours manuel (utilisateur sans accès à sa boîte mail).

**Second facteur des administrateurs** ([packages/nest-two-factor](../../packages/nest-two-factor/README.md))
: application d'authentification (TOTP) **obligatoire**. Un admin sans application
(première connexion, TOTP réinitialisé) se connecte par code mail, puis toute route
`ADMIN` lui répond 403 `TOTP_ENROLLMENT_REQUIRED` (`RolesGuard`) tant qu'il ne l'a pas
activée (`two-factor/totp/setup` avec son mot de passe, puis `confirm` avec un premier
code). Pas de code de secours ni de retour au mail ; changement de téléphone :
`two-factor/totp/replace` (mot de passe et code de l'application actuelle), puis
`replace/confirm` (code de la nouvelle). `/me` expose `totpEnrollmentRequired` et
`isSuperAdmin`.

**Super administrateurs** (2 au plus, `User.isSuperAdmin`) : seuls à créer un admin,
renvoyer son invitation, le révoquer (suppression du compte), le débloquer et
réinitialiser son TOTP (`SuperAdminGuard`). Les autres admins voient le panel et
débloquent les utilisateurs. Personne n'agit sur un super admin depuis le panel. Le
statut se donne et se retire seulement sur le serveur (mode commande de `main.ts`,
`src/cli.ts`) : `pnpm admin:create-super <email> <prénom> <nom>` (crée le compte et
envoie le code d'activation) et `pnpm admin:super <email> on|off` (jamais au-delà de
2, jamais 0, transaction SERIALIZABLE). Audit : `ADMIN_CREATED`, `ADMIN_REVOKED`,
`SUPER_ADMIN_GRANTED`, `SUPER_ADMIN_REVOKED`.

**Actions sensibles du panel** : création, révocation et réinitialisation du TOTP
exigent `{ password }`, le mot de passe de l'admin qui agit (`INVALID_PASSWORD` en
400, throttle « auth »), vérifié avant tout effet. La réinitialisation du TOTP ferme
aussi toutes les sessions de l'admin visé (`tokenVersion` incrémenté, refresh
tokens révoqués). `pnpm admin:reset-totp <email>` fait la même chose depuis le
serveur, pour un super admin compris. **Mails d'alerte au titulaire**
(`SecurityNotifier` de `@od-project/nest-audit`) : application activée,
remplacée ou réinitialisée, compte débloqué depuis le panel, admin révoqué, second
facteur désactivé.

**Autres** : `GET /auth/me` renvoie le profil (avec `userInfos` pour un USER, `null`
pour un ADMIN). `DELETE /users/:id`
supprime d'abord les événements outbox en attente puis le compte, dans une
transaction ; la cascade supprime tokens, infos et codes. `GET /csrf-token` émet le
token CSRF ; toutes les routes mutantes y sont soumises, sauf lui-même et `/health*`.
`/health` (liveness), `/health/ready` (vérifie la base) et `/health/live` ont la limite
globale. `GET /users` rend 50 comptes par page, du plus récent au plus ancien
(`?page=`). `POST /users/search` cherche une adresse exacte (les emails sont chiffrés),
dans le corps pour ne pas l'écrire dans le journal d'accès du reverse proxy.

### Swagger

Accessible sur `/api/docs` — **désactivé en production** (gated par
`!isProd` dans `main.ts`).

## Tests

```bash
pnpm test              # Vitest (unitaire)
pnpm test:watch
pnpm test:ui
pnpm test:coverage
pnpm test:mutation     # Stryker (mutation testing) — cf. stryker.config.mjs
```

- **Unitaires** : à côté des fichiers source (`*.spec.ts`), mocks des
  dépendances (Prisma, ports, autres services) — pas de DB dans les tests
  unitaires.
- **Mutation testing** : Stryker (`pnpm test:mutation`) mesure si les tests
  détectent réellement des bugs injectés, pas juste s'ils exécutent les
  lignes. Seuil `break` posé juste sous le score atteint (cliquet
  anti-régression, cf. commentaire dans `stryker.config.mjs`).
- **E2E** : Playwright, dans `playwright/` à la racine du monorepo — lancer
  via `pnpm test:e2e:web` depuis la racine (bascule en build prod le temps
  des tests : build déterministe, CSP par zone stricte).

## Développement

```bash
pnpm dev            # nest start --watch (charge .env via dotenv)
pnpm start:debug    # idem + debugger sur le port 9229
pnpm lint            # eslint (signale ; pnpm lint:fix corrige)
pnpm check            # tsc --noEmit
pnpm build            # nest build
pnpm start:prod       # node dist/main (prod, sans watch)
```

### Debugging VSCode

1. `pnpm start:debug` (ou le container tourne déjà avec l'inspector actif en
   dev, cf. `start:docker:debug` dans `docker-compose.yml`)
2. Attacher le debugger VSCode sur le port 9229
3. Breakpoints fonctionnels

## Docker

Le service s'appelle `web-back` (nom de container explicite, pas le nom
compose par défaut).

```bash
pnpm restart:web-back                            # depuis la racine : reconstruit l'image + recrée le conteneur
pnpm rebuild:web-back                            # idem après suppression du conteneur ET de ses volumes anonymes
docker restart web-back                          # restart sans rebuild
docker logs -f web-back
docker exec -it web-back sh
docker exec -it web-back npx prisma migrate deploy   # dev uniquement (CLI Prisma présente dans l'image dev)
```

⚠️ Si un **nouveau package workspace** (`packages/nest-*`) est ajouté et
consommé par cette app, `restart:web-back` ne suffit pas : le volume anonyme
`node_modules` du container reste périmé. Utiliser `pnpm rebuild:web-back`.

### Le Dockerfile (`apps/web-back/Dockerfile`)

**Contexte de build = la racine du monorepo** (`context: .` dans les compose, `dockerfile:
apps/web-back/Dockerfile`) : les *catalogs* pnpm lisent `pnpm-workspace.yaml` et les packages
workspace (`packages/*`) doivent être résolubles. Le `.dockerignore` racine exclut
`node_modules`, `dist/`, `.env*`, les certificats et les suites E2E du contexte envoyé à Docker.

Build **multi-étapes** (`node:24.22.1-alpine`) :

| Étape | Rôle |
|---|---|
| `base` | Alpine + `bash`, `build-base` (compilation native, ex. argon2) et `openssl` (Prisma), pnpm |
| `dependencies` | Copie les manifests du monorepo et les packages workspace, `pnpm install`, puis **construit les `dist/` des packages** (`shared`, `encryption`, `nest-*`, `reencryption`) |
| `builder` | Copie le code de l'app, `prisma generate`, `pnpm build` (→ `dist/`) |
| `production` | Image finale (cible des déploiements, utilisée par la CI) |
| `development` | Hot reload : le code est **monté en bind mount** (pas copié) ; cible utilisée par `docker-compose.yml` |
| `migrate` | Image dédiée à `prisma migrate deploy` (cf. « Migrations en production ») ; jamais déployée comme service |

Points importants de l'image `production` :

- **Les `dist/` des packages viennent de l'étape `dependencies`** (`COPY --from=dependencies`), pas du
  contexte : le `.dockerignore` les exclut, ils n'existent que dans l'image où le build a tourné.
  Les copier depuis le contexte livrerait des packages sans `dist/` (erreur au `require()`).
- **Le client Prisma généré** (`packages/db-schema/generated/client`, gitignoré) est pris dans `builder`.
- `pnpm install --prod` puis **purge du cache pnpm** (`rm -rf /root/.local/share/pnpm/store`) : sans
  cela ~600 Mo de résidus de devDependencies (dont un binaire Go d'esbuild signalé par Trivy) restent
  dans l'image.
- Exécution en **utilisateur `node`** (pas root), `EXPOSE 3000`, `CMD ["node", "dist/main.js"]`. Aucun
  `HEALTHCHECK` dans le Dockerfile : il est déclaré dans `docker-compose.prod.yml` (`wget` sur `/api/health`).
- L'image dev, elle, démarre via `docker-entrypoint.sh` : attend la base (`nc db 5432`), `prisma generate`,
  `prisma migrate deploy`, puis lance la commande (`pnpm start:docker:debug`, inspector sur `9229`).
- **pnpm via corepack** : la version utilisée est celle du champ `packageManager` du `package.json` racine
  (source unique, mise à jour par Dependabot), plus d'épinglage séparé dans le Dockerfile.
- **`pnpm install --frozen-lockfile`** : le build échoue si le lockfile n'est pas à jour au lieu de le réécrire
  dans l'image — un build est reproductible à partir du dépôt.
- **Arrêt propre** : `app.enableShutdownHooks()` dans `main.ts`. `docker stop` ferme Prisma et les tâches
  planifiées en < 1 s (code 0) ; sans cela, Node étant PID 1, le conteneur était tué après 10 s (code 137).
- **Sonde de santé** (`docker-compose.prod.yml`) sur `http://127.0.0.1:3000/api/health` : `127.0.0.1` et non
  `localhost`, car l'app écoute en IPv4 (`0.0.0.0`) et `localhost` se résout d'abord en `::1` dans Alpine.

### Migrations en production

L'image `production` n'embarque **ni la CLI Prisma** (devDependency, retirée par `--prod`), **ni
`prisma.config.ts`**, ni `dotenv`. Les migrations utilisent donc une image dédiée, la cible **`migrate`** du
Dockerfile (construite et publiée par la CI : `web-back-migrate`), exposée dans `docker-compose.prod.yml` par
un service `migrate` réservé au profil du même nom (jamais démarré par `up`) :

```bash
docker compose -f docker-compose.prod.yml pull migrate
docker compose -f docker-compose.prod.yml run --rm migrate    # AVANT de redémarrer les services
```

- `DATABASE_URL` doit être le **rôle de migration** (DDL), pas `DATABASE_RUNTIME_URL`.
- L'image appelle `./node_modules/.bin/prisma migrate deploy` directement (pas via pnpm, qui serait téléchargé
  à chaque exécution) : aucun accès Internet nécessaire à l'exécution.
- Idempotent : sans migration en attente, elle affiche « No pending migrations to apply ».
- La CI n'exécute pas cette étape : elle reste **manuelle** au déploiement (cf. [docs/DEPLOYMENT.md](../../docs/DEPLOYMENT.md)).

## Troubleshooting

**Prisma Client non trouvé**
```bash
pnpm db:generate   # depuis la racine
```

**Migrations échouent (DEV ONLY)**
```bash
docker exec -it web-back npx prisma migrate reset
docker exec -it web-back npx prisma db push
```

**Port 3000 déjà utilisé**
```bash
lsof -ti:3000
kill -9 $(lsof -ti:3000)
```

**CORS / FRONT_URL**

Vérifier que `FRONT_URL` dans `.env` correspond bien à l'origine du front
(utilisé pour `app.enableCors()` dans `main.ts`).

## Bonnes pratiques

1. 1 service par feature consolide la logique métier — pas d'use case ni
   d'orchestrator séparé.
2. DTOs validés via Zod (`createZodDto`), `ZodValidationPipe` global.
3. Ports uniquement pour les vraies frontières I/O (token, password, mailer,
   chiffrement) — pas pour le code interne au monolithe.
4. Adapters convertissent les types Prisma vers les entités domain : aucun
   type Prisma ne sort des services.
5. `BusinessException` (avec `userMessage` en français + `errorCode` si le
   front doit brancher dessus) pour les erreurs métier ; exceptions NestJS
   standard sinon.
6. Logging via `logger` (Pino, `import { logger } from '@od-project/nest-common'`) — jamais
   de données sensibles (password/token/cookie/authorization), un garde-fou
   lève une exception si une clé sensible est détectée dans un meta de log.
7. Commits : format *conventional commits* recommandé (aucun outil ne le vérifie ; le dépôt mélange messages libres et `chore(...)`).

## Ressources

- [docs/ARCHITECTURE.md](../../docs/ARCHITECTURE.md) — vue d'ensemble transverse
- [NestJS Documentation](https://docs.nestjs.com/)
- [Prisma Documentation](https://www.prisma.io/docs)

---

# English version

## 📚 Web Back-End Documentation (NestJS)

> Practical overview of `apps/web-back/`. For the monorepo's cross-cutting architecture
> (full auth flows, shared packages, web/mobile separation,
> Docker/Traefik infra) see [`docs/ARCHITECTURE.md`](../../docs/ARCHITECTURE.md) at the root.

### Architecture

#### NestJS feature modules

No Clean Architecture in separate layers (domain/application/infrastructure),
no use cases nor orchestrators: **1 NestJS module per feature**, which
consolidates controller + service + DTO. The service carries all the business logic
of the feature; ports are created only for real I/O boundaries
(token signing, password hashing, mailer...), not for code internal
to the monolith.

```
apps/web-back/src/
├── features/          # One feature = one standalone Nest module
│   ├── auth/          # signup/login/logout/refresh/verify-email-code/
│   │   │              # forgot-password/reset-password/login-with-code
│   │   ├── guards/    # AuthGuard (checks the JWT in the cookie)
│   │   └── services/  # TOTP enrolment, administrator invitation
│   ├── admin/         # admin CRUD, unblock (safety net)
│   ├── csrf/          # GET /api/csrf-token
│   └── maintenance/   # daily purge of expired codes and tokens
├── shared/            # Cross-cutting to all features
│   ├── audit/         # IP and device of the request, for the audit log
│   └── guards/        # RolesGuard (checks the user's role)
├── lib/
│   ├── csrf.ts        # csrf-csrf (double-submit)
│   └── env.ts         # web-only variables (see `createEnvValidator`)
├── prisma/            # PrismaService (@Global, injected everywhere)
└── main.ts            # bootstrap: Helmet/CSP, CORS, ZodValidationPipe, Swagger (not in prod)
```

The authentication flows common to both backs (`AuthCoreService`, sessions, guards,
account deletion) come from `@od-project/nest-auth`; logging, the error filter, the
`/api/health*` probes, rate limits and environment validation come from
`@od-project/nest-common`.

`features/users/` (controller + DTO only) and the business logic
`UsersService`/adapters/entities come from the shared package
`@od-project/nest-users`, also consumed by `apps/mobile-back/`. Same for
email verification (`@od-project/nest-email-verification`), the mailer
(`@od-project/nest-mailer`), the outbox (`@od-project/nest-outbox`), password
reset (`@od-project/nest-password-reset`), login recovery
by code (`@od-project/nest-login-recovery`) and the audit log
(`@od-project/nest-audit`). The encryption key rotation tool
(`@od-project/reencryption`, `pnpm reencrypt`) is only embedded in the
`web-back` image.

#### Pattern of a feature

```
controller → service (standard Nest DI) → adapter | port → Prisma | external service
```

- **Controller**: Swagger decorators (`@ApiTags`, `@ApiOperation`...),
  `@UseGuards(AuthGuard)` on protected routes, `@CurrentUser()` to
  get the user, `@Throttle()` on sensitive endpoints.
- **Service**: `@Injectable()`, constructor injection, no Prisma type
  must leak (go through an adapter for persisted entities).
- **DTO**: Zod schemas (often shared via `@od-project/shared`), generated
  as Swagger-compatible classes through `createZodDto()` (nestjs-zod),
  validated by the global `ZodValidationPipe`.
- **Exception**: `BusinessException(message, userMessage, status, errorCode?)`.
  `errorCode` is the only discriminator usable on the front end —
  never derive a front-end condition from the text of `userMessage`.

### Environment configuration

#### Environment variables

Copy `.env.example` to `.env` and generate the required secrets. Each command
produces a 32-byte secret (64 hexadecimal characters) — **rerun it for
each variable**, never reuse a value from one variable to another:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Required variables:

| Variable | Format | Note |
|---|---|---|
| `JWT_SECRET` | 32 characters min. (64 hex recommended) | JWT signing |
| `COOKIE_SECRET` | 32 characters min. (64 hex recommended) | CSRF token signing |
| `BLIND_INDEX_KEY` | exactly 64 hex | **always required** (search index for email and IP), **different** from `ENCRYPTION_KEY`. Never change it without re-indexing the database |
| `DATABASE_URL` | PostgreSQL URL | |
| `FRONT_URL` | Public origin of the front end (`https://…`) | **Required in production** (startup fails otherwise): origin allowed by CORS and base of the links in emails (password reset, recovery code, new login alert). In dev: default `https://mondomain.localhost` |
| `ENCRYPTION_KEY` | exactly 64 hex | required if `ENABLE_DATA_ENCRYPTION=true` (mandatory in production) |

The rest has sensible defaults in dev (see the detail and comments in
`.env.example`: `LOGIN_RECOVERY_THRESHOLD`, `THROTTLE_*`,
`MAILER_ADAPTER`/`BREVO_*`, `ENABLE_DATA_ENCRYPTION`).
Strict validation at boot through Zod (`src/lib/env.ts`) — immediate crash if invalid.

⚠️ **`THROTTLE_*` are ignored in production**: beyond `NODE_ENV=production`,
the secure defaults (100 global / 5 login-signup / 3 refresh) are forced
hard in `packages/nest-common/src/http/throttle.ts`, so that a badly copied `.env` does not open the door
to brute force.

### Database (Prisma)

The schema is **centralized** in
[`packages/db-schema/prisma/schema.prisma`](../../packages/db-schema/prisma/schema.prisma)
— single source, also consumed by `apps/mobile-back/` and `playwright/`.
**`web-back` is the sole executor of the migrations** at runtime (mobile-back only
does `prisma generate`).

#### Commands (run in the Docker container)

```bash
pnpm prisma:migrate:create   # creates a migration without applying it
pnpm prisma:migrate:dev      # creates + applies a migration in dev
pnpm prisma:migrate:apply    # `prisma migrate deploy` in the dev container (⚠️ does not work in prod, see "Production migrations")
pnpm prisma:dbpush           # direct push without migration (dev only)
```

#### Migration workflow

1. Modify `packages/db-schema/prisma/schema.prisma`
2. `cd apps/web-back && pnpm prisma:migrate:dev --name <explicit_name>`
3. The migration file lands in `packages/db-schema/prisma/migrations/`
4. Commit the schema **and** the migration together

#### Schema style

`id String @id @default(uuid())` (not `cuid()`), camelCase fields,
`DateTime @db.Timestamptz(3)` for real timestamps. Example (`User`,
simplified):

```prisma
model User {
  id              String    @id @default(uuid())
  firstName       String
  lastName        String
  email           String    @unique
  password        String
  role            Role      @default(USER)
  isBlocked       Boolean   @default(false)
  tokenVersion    Int       @default(0)
  emailVerifiedAt DateTime? @db.Timestamptz(3)

  userInfos          UserInfos?
  loginAttempt       LoginAttempt?
  refreshTokens      RefreshToken[]
  loginRecoveryCodes LoginRecoveryCode[]
  // ...
}
```

#### Transactions

No repository nor orchestrator: the service directly calls
`this.prisma.$transaction(async (tx) => { ... })`, and passes `tx` as a parameter
to the methods that must take part in the same transaction (including those
of the shared packages, e.g. `usersService.createUserTx(tx, data, passwordHash)`).
Real example (signup — user + userInfos + email verification code creation
in a single transaction, see `AuthCoreService` in `nest-auth`):

```typescript
await this.prisma.$transaction(async (tx) => {
  const createdUser = await this.usersService.createUserTx(
    tx,
    { firstName, lastName, email, role: Role.USER, isBlocked: false },
    passwordHash,
  );
  await tx.userInfos.create({ data: UserInfosAdapter.toPrismaCreate({ userId: createdUser.id, gender, birthdate, rgpdConsent: false }) /* encrypted date + plain-text month */ });
  await this.emailVerification.issueCode({ userId: createdUser.id, email, firstName, tx });
});
```

Rules: no nested transactions, reads outside the transaction when
possible (e.g. check that an email does not exist before opening the transaction).

Main transactional boundaries:

| Operation | Transaction content | Why |
|---|---|---|
| `AuthService.signup` | User + UserInfos + verification code + **outbox enqueue** | All or nothing: no account without its verification email queued |
| `UsersService.deleteUser` | `outbox.deletePendingByUserId` **then** `user.delete` | Do not send an email to a deleted account (the order is critical) |

Token refresh and the login failure counter are **not**
transactional (isolated operations are enough). The email sending mechanism
(outbox, retries, idempotence) is described in
[packages/nest-outbox](../../packages/nest-outbox/README.md).

### Security

#### Authentication (double token, cookies)

- **Access token**: 15 min JWT (`ACCESS_TOKEN_EXPIRATION`), HS256 (jose), HttpOnly cookie
  `__session` (path `/`, same lifetime). Payload: `{ sub: userId, tokenVersion }` —
  **neither email nor role in the token** (re-read from the DB on every request through `AuthGuard` →
  `SessionService.verifyAccessToken`, to reflect a role change without
  waiting for the token to expire).
- **Refresh token**: 7-day JWT (`REFRESH_TOKEN_EXPIRATION`), HttpOnly cookie `__refresh` (path
  `/api/auth`), SHA-256 hash stored in DB, rotation on every `/auth/refresh`,
  reuse detection (revokes the whole token family if a refresh rotated
  more than 30 s ago is replayed).
- **`tokenVersion`**: incremented at logout → invalidates all access tokens
  already issued immediately (no need to wait for them to expire).
- **Guards**: `AuthGuard` (verifies the JWT, attaches `req.user`) +
  `RolesGuard`/`@Roles(Role.ADMIN)` for the admin routes.

#### CSRF

Double-submit cookie through `csrf-csrf` (`src/lib/csrf.ts`):
- `__Host-token` cookie (non-HttpOnly — must be readable in JS on the front end
  to be sent back), `sameSite=lax`, `secure=true`, no `Domain` (`__Host-` prefix).
- `x-csrf-token` header required on mutating requests.
- Each token is bound by HMAC to a random per-browser identifier, the
  `__Host-csrf-id` cookie (HttpOnly): a token presented with another browser's
  identifier, or with none, is refused.
- `GET /api/csrf-token`: sets the identifier if missing (`ensureCsrfSessionId`)
  then issues the token; the front end calls it on every app load.
- Missing or invalid token: **403 `CSRF_INVALID`** (`GlobalExceptionFilter`).

#### Application hardening (`main.ts`)

- Request body limited to **10 kb** (anti-DoS), **Helmet** for the security
  headers (HSTS and the other headers set by Traefik: see
  [traefik/README.md](../../traefik/README.md)).
- `trust proxy = 1` (a single hop: Traefik): `req.ip` is the client's real IP,
  used by rate limiting and the audit log.
- `GlobalExceptionFilter`, global `ZodValidationPipe`, **CORS** restricted to
  `FRONT_URL`, Swagger disabled in production.
- **Rate limiting** (`throttleLimit` from `nest-common`): 100 req/60 s global, 5 req/60 s
  login/signup/verification, 3 req/60 s refresh. In production
  (`NODE_ENV=production`), these values are **forced hard**: no environment
  variable can weaken them.
- **Environment variable validation at boot** (Zod, `lib/env.ts`), immediate
  crash if invalid, with cross-checks (`ENABLE_DATA_ENCRYPTION=true`
  requires a valid `ENCRYPTION_KEY`, `MAILER_ADAPTER=brevo` requires the `BREVO_*`).

#### Other measures in the code

- **Daily purge** (`features/maintenance`, 4 a.m.): 6-digit codes and reset links
  created more than 24 h ago (the quota window), expired trusted devices and refresh
  tokens. Revoked refresh tokens still valid stay: reuse detection needs them.
- **Anti-enumeration, and its limits**: an unknown email gets the same response, in
  the same time (`@EqualizedResponseTime`, 300 ms), as an existing account for
  signup, a wrong password below the threshold, codes, resends and forgot password.
  **Accepted limit**: after `LOGIN_RECOVERY_THRESHOLD` wrong passwords,
  `LOGIN_RECOVERY_REQUIRED` reveals that the account exists (and blocks it), because
  the recovery flow needs it; the per-IP throttle slows enumeration down without
  preventing it. Blocking an account is not enough to deprive its holder of it: at
  the quota of recovery codes, a reset link is sent instead (it also unblocks the
  account), and a valid link is never cancelled by a new request.
- **Account deletion**: `DELETE /api/users/:id` requires the password of the
  person deleting (`{ password }` body, verified against their own hash, including
  when an admin deletes another account: 400 `INVALID_PASSWORD`). Through this route an
  admin only deletes `USER` accounts (403 `ADMIN_ACCOUNT_PROTECTED`): another admin is
  revoked from the panel, by a super admin. The **last admin** and the **last super
  admin** cannot be deleted (409 `LAST_ADMIN`, `LAST_SUPER_ADMIN`, count and deletion in
  a SERIALIZABLE transaction).
- **Password change**: `POST /api/auth/change-password` requires the current one, cancels
  the reset links and codes, closes every session but the acting one, drops the trusted
  devices and warns the holder by email.
- **Logs and errors**: only `userId`s are logged (never an email or token),
  the logger throws on any sensitive key, `GlobalExceptionFilter` hides the stack in
  production, and a Prisma `P2002` conflict does not reveal the field name.
- **Emails**: every dynamic text value is escaped; links come from
  `FRONT_URL` + `encodeURIComponent(token)`.
- **Randomness**: tokens and codes through `randomBytes` / `randomInt`; the in-memory limiters
  (per email) are capped at 10,000 entries, with the email normalized like the blind index.
- **Injection**: no raw SQL query (`$queryRaw` / `$executeRaw`), everything goes through
  Prisma; global Zod validation.
- **`/api/health/ready`** is limited like the rest (100 requests/min per IP in
  production) behind a simple `SELECT 1`.
- **Docker socket**: in production, Traefik does not mount the socket;
  `docker-compose.prod.yml` adds `socket-proxy` (`tecnativa/docker-socket-proxy`,
  `CONTAINERS=1`, everything else 403) on an internal network shared with Traefik
  only. Development keeps the direct mount.

#### Personal data: what is encrypted or not

- **Encrypted with AES-256-GCM** (`ENABLE_DATA_ENCRYPTION=true`): `User.firstName`,
  `lastName`, `email`, `UserInfos.birthdate` (full date) and the outbox payload.
  `User.emailHash` is a blind index (HMAC), not encryption.
- **In plain text, deliberately**: `UserInfos.gender` and `UserInfos.birthMonth`
  (month and year, always the 1st of the month: the real day never exists in plain text).
  Attached to a random `userId` with no readable name or email, they do not allow
  identifying a person, and serve the SQL statistics
  ([packages/db-schema](../../packages/db-schema/README.md)) that non-deterministic
  encryption would prevent.
- **A single write point**: `UserInfosAdapter.toPrismaCreate` writes `birthdate` and
  `birthMonth` together; never write `birthMonth` by hand.
- **Minimum age 15** (age of digital consent in France), exact check at
  input (`ageFromBirthdate`, `packages/shared`): completed years, 120-year bound,
  future date rejected, computed on the date components (never on a `Date`, because
  of time zones). To be validated with a lawyer before production.
- **Age brackets**: never store them, compute them at query time; hide
  cells with fewer than 5 to 10 people. If a postal code or an address is added
  someday, reassess: birth date + gender + location allow
  re-identification.
- **For the protection to make sense**: `ENABLE_DATA_ENCRYPTION=true` in production,
  and `ENCRYPTION_KEY` / `BLIND_INDEX_KEY` stored apart from the database backups.
  `validateEnv()` refuses an obviously weak key, but the real guarantee is to
  generate it with `openssl rand -hex 32`.
- **Audit log** ([packages/nest-audit](../../packages/nest-audit/README.md)): encrypted
  IP + blind index, device as a blind index, rows with no foreign key purged
  after `AUDIT_RETENTION_DAYS` (365 days by default). The IP and the device are forgeable
  or ephemeral: a signal, not a proof. The retention period and the mention
  in the privacy policy are to be validated with a lawyer.

#### Passwords and encryption

- **Argon2id** (`Argon2PasswordService`, implements the `PasswordService` port).
- **Optional encryption** of sensitive data through the
  `@od-project/encryption` package (non-deterministic AES-256-GCM for names and email;
  email search/uniqueness through an HMAC blind index, `emailHash` column). Enabled via `ENABLE_DATA_ENCRYPTION=true` +
  `ENCRYPTION_KEY`. **Mandatory in production** (validated at boot).

### API

All routes are prefixed with `/api` (`app.setGlobalPrefix('api')`).

```
# auth (features/auth/auth.controller.ts)
POST   /api/auth/signup
POST   /api/auth/login
POST   /api/auth/logout
POST   /api/auth/refresh
POST   /api/auth/verify-email-code
POST   /api/auth/resend-verification
POST   /api/auth/forgot-password
POST   /api/auth/reset-password
POST   /api/auth/change-password
POST   /api/auth/admin-invitation/verify-code
POST   /api/auth/admin-invitation/resend-code
POST   /api/auth/login-with-code
POST   /api/auth/resend-login-code
POST   /api/auth/login/verify-2fa
POST   /api/auth/login/resend-2fa
PATCH  /api/auth/two-factor
POST   /api/auth/two-factor/totp/setup
POST   /api/auth/two-factor/totp/confirm
POST   /api/auth/two-factor/totp/replace
POST   /api/auth/two-factor/totp/replace/confirm
GET    /api/auth/me

# admin (features/admin/admin.controller.ts, ADMIN with an active TOTP)
GET    /api/admin/users
POST   /api/admin/users                  (super admin)
PATCH  /api/admin/users/:id/unblock      (admin target: super admin only)
POST   /api/admin/users/:id/invitation   (super admin)
DELETE /api/admin/users/:id              (super admin)
DELETE /api/admin/users/:id/totp         (super admin)

# users (features/users/users.controller.ts, local controller/DTO, logic in @od-project/nest-users)
GET    /api/users
POST   /api/users/search
DELETE /api/users/:id
PATCH  /api/users/me/rgpd-consent

# csrf / health
GET    /api/csrf-token
GET    /api/health
GET    /api/health/ready
GET    /api/health/live
```

#### Authentication flow

Routes protected by `AuthGuard`: `logout`, `me`, `change-password`, `two-factor*`,
`users/*`, `admin/*` (`GET /users` and `admin/*` also by the ADMIN `RolesGuard`; rules of
`DELETE /users/:id`: "Other measures in the code"). The `auth` routes are limited by the "auth" throttle
(`refresh` has its own).

**Signup, verification, login**

1. `POST /auth/signup`: the password is always hashed (Argon2id), even if
   the email already exists (constant time). Email already taken: identical silent
   return (anti-enumeration). Otherwise, **one transaction** creates `User`,
   `UserInfos` (encrypted date + plain-text month) and the verification code, and
   enqueues the email in the outbox. 201 response, **no token** (no auto-login).
   Minimum age: 15 completed years.
2. The outbox sends an email with a **6-digit code** (no link, valid for
   5 minutes).
3. `POST /auth/verify-email-code { email, code }`: unknown email and wrong code
   give the same error. On the 3rd wrong attempt, the code is dead (even the right one is
   refused): a new one must be requested (`POST /auth/resend-verification`, 1 per
   minute and per email).
4. `POST /auth/login`: lookup by `emailHash`; unknown email: Argon2 check against
   a dummy hash, then `Identifiants invalides` (same response, same timing as a wrong
   password); if `isBlocked`, the password is **not verified** and the response is
   `LOGIN_RECOVERY_REQUIRED`; otherwise `failedAttempts++` **before** the comparison
   (simultaneous requests cannot exceed the threshold); wrong password:
   `Identifiants invalides`, and at the `LOGIN_RECOVERY_THRESHOLD` threshold (default 3)
   the account is blocked and a recovery code is sent; right password: counter reset to
   zero, then `assertVerified` (otherwise `EMAIL_NOT_VERIFIED`), access (15 min) and
   refresh (7 days) signed, refresh hash stored in the database, `__session` and
   `__refresh` cookies set.

**Refresh**: signature and claims verified, hash looked up in the database, then
rotation: the old hash is revoked, a new pair is issued. A token rotated less than 30 s
ago is still accepted (two tabs, response lost by the network). Beyond that, replaying it
revokes the **whole family** and increments `tokenVersion` (presumed theft). **Logout**:
`tokenVersion++` (invalidates all access tokens) and revocation of all
refresh tokens.

**Forgot password**: `POST /auth/forgot-password` answers 200 in all cases
(unknown email or limited request: silent no-op); the email contains a link
`FRONT_URL/reset-password#token=…` (1 h; token in the fragment, never sent to the
server nor written to logs). `POST /auth/reset-password` writes the
password and consumes the token in one transaction, then invalidates all sessions
(`tokenVersion++`, refresh revocation) and warns the holder by email. A replayed or
expired token is always refused.

**Recovery by code**: after the block, the email contains a 6-digit code
(5 min, 3 attempts). `POST /auth/login-with-code` verifies it, **unblocks the account** and
returns the same tokens as a login. `POST /auth/resend-login-code` only issues a code if
the account is blocked. The admin endpoint `PATCH /admin/users/:id/unblock` remains a
manual fallback (user without access to their mailbox).

**Administrators' second factor** ([packages/nest-two-factor](../../packages/nest-two-factor/README.md)):
authenticator app (TOTP) **required**. An admin without an app (first login, TOTP
reset) logs in with an email code, then every `ADMIN` route answers 403
`TOTP_ENROLLMENT_REQUIRED` (`RolesGuard`) until they enroll one
(`two-factor/totp/setup` with their password, then `confirm` with a first code). No
backup codes, no going back to email; new phone: `two-factor/totp/replace` (password
and a code of the current app), then `replace/confirm` (code of the new one). `/me`
exposes `totpEnrollmentRequired` and `isSuperAdmin`.

**Super administrators** (at most 2, `User.isSuperAdmin`): the only ones who create an
admin, resend their invitation, revoke them (account deletion), unblock them and reset
their TOTP (`SuperAdminGuard`). The other admins see the panel and unblock users.
Nobody acts on a super admin from the panel. The status is only granted and removed
on the server (command mode of `main.ts`, `src/cli.ts`): `pnpm admin:create-super
<email> <first name> <last name>` (creates the account and sends the activation code)
and `pnpm admin:super <email> on|off` (never more than 2, never 0, SERIALIZABLE
transaction). Audit: `ADMIN_CREATED`, `ADMIN_REVOKED`, `SUPER_ADMIN_GRANTED`,
`SUPER_ADMIN_REVOKED`.

**Sensitive panel actions**: creating, revoking and resetting the TOTP require
`{ password }`, the password of the acting admin (`INVALID_PASSWORD` as a 400,
"auth" throttle), checked before any effect. Resetting the TOTP also closes every
session of the target admin (`tokenVersion` incremented, refresh tokens revoked).
`pnpm admin:reset-totp <email>` does the same from the server, super admins
included. **Alert emails to the account holder** (`SecurityNotifier` from
`@od-project/nest-audit`): app enabled, replaced or reset, account unblocked
from the panel, admin revoked, second factor disabled.

**Others**: `GET /auth/me` returns the profile (with `userInfos` for a USER, `null`
for an ADMIN). `DELETE /users/:id`
first deletes the pending outbox events then the account, in a
transaction; the cascade deletes tokens, infos and codes. `GET /csrf-token` issues the
CSRF token; all mutating routes are subject to it, except itself and `/health*`.
`/health` (liveness), `/health/ready` (checks the database) and `/health/live` have the
global limit. `GET /users` returns 50 accounts per page, newest first (`?page=`).
`POST /users/search` looks for an exact address (emails are encrypted), in the body so
that it stays out of the reverse proxy access log.

#### Swagger

Available at `/api/docs` — **disabled in production** (gated by
`!isProd` in `main.ts`).

### Tests

```bash
pnpm test              # Vitest (unit)
pnpm test:watch
pnpm test:ui
pnpm test:coverage
pnpm test:mutation     # Stryker (mutation testing) — see stryker.config.mjs
```

- **Unit**: next to the source files (`*.spec.ts`), dependencies mocked
  (Prisma, ports, other services) — no DB in the unit
  tests.
- **Mutation testing**: Stryker (`pnpm test:mutation`) measures whether the tests
  really detect injected bugs, not just whether they execute the
  lines. `break` threshold set just under the score reached (anti-regression
  ratchet, see the comment in `stryker.config.mjs`).
- **E2E**: Playwright, in `playwright/` at the monorepo root — run
  through `pnpm test:e2e:web` from the root (switches to a production build for the duration
  of the tests: deterministic build, strict per-zone CSP).

### Development

```bash
pnpm dev            # nest start --watch (loads .env via dotenv)
pnpm start:debug    # same + debugger on port 9229
pnpm lint            # eslint (reports; pnpm lint:fix fixes)
pnpm check            # tsc --noEmit
pnpm build            # nest build
pnpm start:prod       # node dist/main (prod, no watch)
```

#### VSCode debugging

1. `pnpm start:debug` (or the container is already running with the inspector active in
   dev, see `start:docker:debug` in `docker-compose.yml`)
2. Attach the VSCode debugger to port 9229
3. Breakpoints work

### Docker

The service is called `web-back` (explicit container name, not the default
compose name).

```bash
pnpm restart:web-back                            # from the root: rebuilds the image + recreates the container
pnpm rebuild:web-back                            # same after removing the container AND its anonymous volumes
docker restart web-back                          # restart without rebuild
docker logs -f web-back
docker exec -it web-back sh
docker exec -it web-back npx prisma migrate deploy   # dev only (Prisma CLI present in the dev image)
```

⚠️ If a **new workspace package** (`packages/nest-*`) is added and
consumed by this app, `restart:web-back` is not enough: the container's anonymous
`node_modules` volume stays stale. Use `pnpm rebuild:web-back`.

#### The web-back Dockerfile (`apps/web-back/Dockerfile`)

**Build context = the monorepo root** (`context: .` in the compose files, `dockerfile:
apps/web-back/Dockerfile`): the pnpm *catalogs* read `pnpm-workspace.yaml` and the workspace
packages (`packages/*`) must be resolvable. The root `.dockerignore` excludes
`node_modules`, `dist/`, `.env*`, certificates and the E2E suites from the context sent to Docker.

**Multi-stage** build (`node:24.22.1-alpine`):

| Stage | Role |
|---|---|
| `base` | Alpine + `bash`, `build-base` (native compilation, e.g. argon2) and `openssl` (Prisma), pnpm |
| `dependencies` | Copies the monorepo manifests and the workspace packages, `pnpm install`, then **builds the packages' `dist/`** (`shared`, `encryption`, `nest-*`, `reencryption`) |
| `builder` | Copies the app code, `prisma generate`, `pnpm build` (→ `dist/`) |
| `production` | Final image (deployment target, used by the CI) |
| `development` | Hot reload: the code is **bind-mounted** (not copied); target used by `docker-compose.yml` |
| `migrate` | Image dedicated to `prisma migrate deploy` (see "Production migrations"); never deployed as a service |

Important points of the `production` image:

- **The packages' `dist/` come from the `dependencies` stage** (`COPY --from=dependencies`), not from the
  context: the `.dockerignore` excludes them, they only exist in the image where the build ran.
  Copying them from the context would ship packages without `dist/` (error at `require()`).
- **The generated Prisma client** (`packages/db-schema/generated/client`, gitignored) is taken from `builder`.
- `pnpm install --prod` then **pnpm cache purge** (`rm -rf /root/.local/share/pnpm/store`): without
  it ~600 MB of devDependencies leftovers (including an esbuild Go binary flagged by Trivy) stay
  in the image.
- Runs as the **`node` user** (not root), `EXPOSE 3000`, `CMD ["node", "dist/main.js"]`. No
  `HEALTHCHECK` in the Dockerfile: it is declared in `docker-compose.prod.yml` (`wget` on `/api/health`).
- The dev image starts through `docker-entrypoint.sh`: waits for the database (`nc db 5432`), `prisma generate`,
  `prisma migrate deploy`, then runs the command (`pnpm start:docker:debug`, inspector on `9229`).
- **pnpm via corepack**: the version used is that of the root `package.json`'s `packageManager` field
  (single source, updated by Dependabot), no separate pinning in the Dockerfile.
- **`pnpm install --frozen-lockfile`**: the build fails if the lockfile is not up to date instead of rewriting it
  in the image — a build is reproducible from the repository.
- **Graceful shutdown**: `app.enableShutdownHooks()` in `main.ts`. `docker stop` closes Prisma and the scheduled
  tasks in < 1 s (code 0); without it, Node being PID 1, the container was killed after 10 s (code 137).
- **Health probe** (`docker-compose.prod.yml`) on `http://127.0.0.1:3000/api/health`: `127.0.0.1` and not
  `localhost`, because the app listens on IPv4 (`0.0.0.0`) and `localhost` resolves to `::1` first in Alpine.

#### Production migrations

The `production` image embeds **neither the Prisma CLI** (devDependency, removed by `--prod`), **nor
`prisma.config.ts`**, nor `dotenv`. Migrations therefore use a dedicated image, the Dockerfile's **`migrate`**
target (built and published by the CI: `web-back-migrate`), exposed in `docker-compose.prod.yml` by
a `migrate` service reserved to the profile of the same name (never started by `up`):

```bash
docker compose -f docker-compose.prod.yml pull migrate
docker compose -f docker-compose.prod.yml run --rm migrate    # BEFORE restarting the services
```

- `DATABASE_URL` must be the **migration role** (DDL), not `DATABASE_RUNTIME_URL`.
- The image calls `./node_modules/.bin/prisma migrate deploy` directly (not through pnpm, which would be downloaded
  on every run): no Internet access needed at execution.
- Idempotent: with no pending migration, it prints "No pending migrations to apply".
- The CI does not run this step: it remains **manual** at deployment (see [docs/DEPLOYMENT.md](../../docs/DEPLOYMENT.md)).

### Troubleshooting

**Prisma Client not found**
```bash
pnpm db:generate   # from the root
```

**Migrations fail (DEV ONLY)**
```bash
docker exec -it web-back npx prisma migrate reset
docker exec -it web-back npx prisma db push
```

**Port 3000 already in use**
```bash
lsof -ti:3000
kill -9 $(lsof -ti:3000)
```

**CORS / FRONT_URL**

Check that `FRONT_URL` in `.env` matches the front end's origin
(used for `app.enableCors()` in `main.ts`).

### Good practices

1. 1 service per feature consolidates the business logic — no separate use case or
   orchestrator.
2. DTOs validated through Zod (`createZodDto`), global `ZodValidationPipe`.
3. Ports only for real I/O boundaries (token, password, mailer,
   encryption) — not for code internal to the monolith.
4. Adapters convert Prisma types to domain entities: no Prisma
   type leaves the services.
5. `BusinessException` (with a French `userMessage` + `errorCode` if the
   front end must branch on it) for business errors; standard NestJS exceptions
   otherwise.
6. Logging through `logger` (Pino, `import { logger } from '@od-project/nest-common'`) — never
   sensitive data (password/token/cookie/authorization), a safeguard
   throws an exception if a sensitive key is detected in a log meta.
7. Commits: *conventional commits* format recommended (no tool checks it; the repository mixes free-form messages and `chore(...)`).

### Resources

- [docs/ARCHITECTURE.md](../../docs/ARCHITECTURE.md) — cross-cutting overview
- [NestJS Documentation](https://docs.nestjs.com/)
- [Prisma Documentation](https://www.prisma.io/docs)
