# Déploiement en production

> 🇬🇧 [English version below](#english-version)

Guide indépendant de l'hébergeur : il suppose un **serveur Linux avec Docker**, une
**base PostgreSQL** (managée ou non) et un **registre d'images** (Docker Hub, GHCR,
registre privé…). Le build, le push et le déploiement sont **manuels** : les workflows
GitHub Actions ne font que valider (tests, sécurité).

## 1. Vue d'ensemble

| Fichier | Rôle |
|---|---|
| `docker-compose.prod.yml` | Orchestration de production |
| `.env.prod.example` | Modèle des variables d'environnement (commité) |
| `apps/<app>/Dockerfile` (cible `production`) | Images multi-étapes, contexte = racine du monorepo (~150-200 Mo) ; `web-front` est un serveur Next `standalone`, sans Nginx |
| `apps/web-back/Dockerfile` (cible `migrate`) | Image dédiée aux migrations Prisma |

```
Internet
   │
   ▼
Traefik (TLS Let's Encrypt, routage, en-têtes de sécurité)
   ├─ mondomaine.com               → web-front
   ├─ mondomaine.com/api           → web-back  (NestJS, port 3000)
   └─ mobile-api.mondomaine.com    → mobile-back (NestJS, port 3000)
   │
   ▼
PostgreSQL (partagée web + mobile)
```

Les deux backs partagent la même base ; **web-back est seul propriétaire des
migrations**. En dev, `docker-entrypoint.sh` lance `prisma migrate deploy` au boot ;
l'image de production n'embarque ni ce script ni la CLI Prisma : les migrations
s'appliquent par une étape manuelle avec l'image `web-back-migrate` (§4).

| Aspect | Dev | Production |
|---|---|---|
| Base | PostgreSQL locale (service `db`) | PostgreSQL externe (`DATABASE_URL`) |
| Certificats | mkcert | Let's Encrypt |
| Images | construites en local | tirées du registre |
| Tableau de bord Traefik | actif | désactivé |
| Utilisateur du conteneur | root | non-root |
| Sondes de santé | non | actives |
| Politique de redémarrage | aucune | `unless-stopped` |

## 2. Préparer l'infrastructure

1. **Serveur** Linux (3 vCPU / 4 Go de RAM suffisent pour démarrer), avec une IP
   publique.
2. **Base PostgreSQL** (version 18) ; récupérer l'URL de connexion du rôle de migration
   (droits DDL).
3. **Registre d'images**, avec un espace de noms pour le projet.
4. **DNS** : un enregistrement `A` vers l'IP du serveur pour `DOMAIN`, et pour
   `MOBILE_API_DOMAIN` si `mobile-back` est déployé. Vérifier avec `dig mondomaine.com`.
5. **Docker** sur le serveur :

```bash
curl -fsSL https://get.docker.com -o get-docker.sh && sh get-docker.sh
apt-get update && apt-get install -y docker-compose-plugin
mkdir -p /opt/od-project
```

Conseil : garder le registrar de domaine séparé de l'hébergeur, pour garder la main
sur le DNS en cas de problème avec l'hébergeur.

## 3. Variables d'environnement

`.env.prod.example` est le modèle commité ; le `.env` réel est créé **à la main sur le
serveur** (`/opt/od-project/.env`), jamais commité.

```bash
chmod 600 /opt/od-project/.env
chown root:root /opt/od-project/.env
```

```bash
# Domaines
DOMAIN=mondomaine.com
MOBILE_API_DOMAIN=mobile-api.mondomaine.com
ACME_EMAIL=admin@mondomaine.com

# Registre d'images
REGISTRY=registry.example.com
REGISTRY_NAMESPACE=mon-projet

# Base de données (partagée web-back / mobile-back), rôle de migration (DDL)
DATABASE_URL=postgresql://user:motdepasse@hote-postgres:5432/ma_base
# OBLIGATOIRE : rôle restreint app_runtime (DML seul), seul rôle donné aux apps (§6).
# Le mot de passe est choisi ici, puis utilisé pour créer le rôle après les migrations.
DATABASE_RUNTIME_URL=postgresql://app_runtime:<mot de passe>@hote-postgres:5432/ma_base

# Secrets : 64 caractères hexadécimaux aléatoires chacun (validateEnv refuse de
# démarrer en production sinon) : openssl rand -hex 32
JWT_SECRET=<64 hex>               # web-back
MOBILE_JWT_SECRET=<64 hex>        # mobile-back, DISTINCT de JWT_SECRET
COOKIE_SECRET=<64 hex>
ENCRYPTION_KEY=<64 hex>           # partagée web/mobile (données chiffrées en base)
BLIND_INDEX_KEY=<64 hex>          # partagée web/mobile, DIFFÉRENTE d'ENCRYPTION_KEY

# Mailer Brevo : OBLIGATOIRES (MAILER_ADAPTER vaut brevo par défaut : sans ces trois
# variables, les deux backs plantent au démarrage)
BREVO_API_KEY=<clé API>
BREVO_FROM_EMAIL=noreply@mondomaine.com   # à vérifier dans le tableau de bord Brevo
BREVO_FROM_NAME=My App

# Option
LOGIN_RECOVERY_THRESHOLD=3        # échecs de mot de passe avant la récupération par code
TWO_FACTOR_TRUST_HOURS=18         # dispense du second facteur après un code réussi, en heures
TWO_FACTOR_ADMIN_TRUST_HOURS=9    # idem pour un administrateur
TOTP_ISSUER="OD Project"      # nom affiché par l'application d'authentification des administrateurs
```

À ne **pas** définir : `ENABLE_DATA_ENCRYPTION` (forcé à `true` par le compose, la
validation au boot l'exige en production) et `FRONT_URL` (dérivée de `DOMAIN`).
`ACCESS_TOKEN_EXPIRATION` et `REFRESH_TOKEN_EXPIRATION` sont optionnelles (`15m` /
`7d`). `ENCRYPTION_KEY_VERSION` et `ENCRYPTION_PREVIOUS_KEYS` ne servent que pendant
une rotation de clé
([packages/reencryption](../packages/reencryption/README.md)).

| Où stocker les secrets | Quand | Complexité |
|---|---|---|
| Fichier `.env` (choix actuel) | MVP, petite équipe, 1-2 serveurs | faible |
| Secrets GitHub Actions | plusieurs environnements, rotation fréquente | moyenne |
| HashiCorp Vault | conformité stricte (santé, finance) | élevée |
| Docker Secrets | Swarm ou Kubernetes | moyenne |

## 4. Construire, pousser, déployer

**Construire et pousser** (depuis la racine du dépôt) :

```bash
export REGISTRY=registry.example.com REGISTRY_NAMESPACE=mon-projet
TAG=$(git rev-parse --short HEAD)
docker login $REGISTRY

for app in web-back web-front mobile-back; do
  docker build --pull -f apps/$app/Dockerfile --target production \
    -t $REGISTRY/$REGISTRY_NAMESPACE/$app:$TAG -t $REGISTRY/$REGISTRY_NAMESPACE/$app:latest .
done

# Image de migration Prisma
docker build --pull -f apps/web-back/Dockerfile --target migrate \
  -t $REGISTRY/$REGISTRY_NAMESPACE/web-back-migrate:$TAG \
  -t $REGISTRY/$REGISTRY_NAMESPACE/web-back-migrate:latest .

# Scanner AVANT de pousser, puis pousser les deux tags
for app in web-back web-front mobile-back web-back-migrate; do
  trivy image --exit-code 1 --severity CRITICAL --ignore-unfixed $REGISTRY/$REGISTRY_NAMESPACE/$app:$TAG
  docker push $REGISTRY/$REGISTRY_NAMESPACE/$app:$TAG
  docker push $REGISTRY/$REGISTRY_NAMESPACE/$app:latest
done
```

Chaque image est poussée avec le tag du commit **et** `latest`. Le serveur tourne sur un
tag de commit précis (`IMAGE_TAG` dans son `.env`, écrit par `scripts/deploy-tag.sh`) ;
`latest` n'est que la valeur par défaut du compose.

**Premier déploiement** (sur le serveur, `/opt/od-project`) :

```bash
scp docker-compose.prod.yml scripts/db-create-runtime-role.sql root@<IP>:/opt/od-project/
# créer le .env (§3), avec IMAGE_TAG=<TAG> (le commit construit) et
# DATABASE_RUNTIME_URL déjà renseignée : choisir le mot de passe du rôle
# app_runtime maintenant (le compose exige la variable, même pour lancer les
# migrations), puis :
docker login <registre>
docker compose -f docker-compose.prod.yml pull
docker compose -f docker-compose.prod.yml pull migrate
docker compose -f docker-compose.prod.yml run --rm migrate   # AVANT de démarrer
# Créer le rôle app_runtime avec CE mot de passe (§6), puis :
docker compose -f docker-compose.prod.yml up -d
curl https://mondomaine.com/api/health
```

Let's Encrypt est automatique (le DNS doit déjà pointer vers le serveur).

**Premier administrateur** : seul un super administrateur crée des admins depuis le
panel, et ce statut ne se donne que sur le serveur. Créer le premier (puis, de
préférence, un second pour ne jamais dépendre d'un seul téléphone) :

```bash
docker exec web-back node dist/main.js admin create-super <email> <prénom> <nom>
```

Il reçoit un code d'activation par mail (5 minutes), choisit son mot de passe sur
`/admin-invitation`, se connecte par code mail, puis doit activer son application
d'authentification. `docker exec web-back node dist/main.js admin super <email> on|off`
donne ou retire le statut à un admin existant (2 au plus, jamais 0).
`docker exec web-back node dist/main.js admin reset-totp <email>` retire
l'application d'un admin qui a perdu son téléphone, super admin compris (ses
sessions sont fermées, il est prévenu par mail).

**Déploiements suivants** : d'abord les migrations, avec l'image du commit à déployer
(sur le serveur ; sans effet s'il n'y en a pas, « No pending migrations to apply ») :

```bash
IMAGE_TAG=<TAG> docker compose -f docker-compose.prod.yml pull migrate
IMAGE_TAG=<TAG> docker compose -f docker-compose.prod.yml run --rm migrate
```

Puis la bascule des applications, depuis votre poste :

```bash
ssh root@<IP> 'sh -s -- <TAG>' < scripts/deploy-tag.sh
```

`scripts/deploy-tag.sh` valide le tag, tire les images de ce tag, écrit
`IMAGE_TAG=<TAG>` dans le `.env` du serveur (un `up` lancé plus tard à la main reprend
donc cette version, pas `latest`), relance les conteneurs et supprime les images de
plus d'une semaine. Puis, depuis votre poste :
`pnpm health-check https://mondomaine.com`.

**Automatiser** : un workflow GitHub Actions `workflow_dispatch` peut reprendre ces
commandes et lancer `scripts/deploy-tag.sh` par SSH. Les identifiants vont alors dans
*Settings > Environments > production* (`REGISTRY_USERNAME`, `REGISTRY_PASSWORD`,
`SSH_PRIVATE_KEY`, `SSH_KNOWN_HOSTS`), jamais dans le dépôt : seul un job qui déclare cet
environnement les reçoit.

`SSH_KNOWN_HOSTS` fixe la clé du serveur attendue (`StrictHostKeyChecking=yes`) : un
serveur qui répond à l'adresse avec une autre clé est refusé. Pour l'obtenir, depuis un
poste de confiance :

```bash
ssh-keyscan -t ed25519 <IP> > known_hosts_prod
ssh-keygen -lf known_hosts_prod
```

Comparer l'empreinte affichée à celle du serveur lui-même (console de l'hébergeur, ou
`ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub` sur le serveur), puis enregistrer le
contenu de `known_hosts_prod` dans le secret. À refaire si le serveur est réinstallé.

**Retour arrière**, depuis votre poste :

```bash
ssh root@<IP> 'sh -s -- <TAG_PRECEDENT>' < scripts/deploy-tag.sh
```

Une migration Prisma déjà appliquée n'est **pas** annulée : vérifier que l'ancienne
version fonctionne avec le schéma actuel.

## 5. Sécurité du serveur

**Pare-feu** (après avoir vérifié que l'application fonctionne) :

```bash
ufw allow 22/tcp && ufw allow 80/tcp && ufw allow 443/tcp && ufw enable
```

⚠️ UFW ne filtre **pas** les ports publiés par Docker : Docker écrit ses propres
règles iptables, appliquées avant celles d'UFW. Tout port publié sans adresse
(`3001:3001`) est donc ouvert à Internet malgré le pare-feu. Seul Traefik publie 80 et
443 ; tout autre service (Uptime Kuma, outil d'administration…) se lie à `127.0.0.1`
(`127.0.0.1:3001:3001`) et s'atteint par tunnel SSH.

**SSH par clés uniquement** : créer un utilisateur non-root avec sa clé, puis dans
`/etc/ssh/sshd_config` : `PermitRootLogin prohibit-password` et
`PasswordAuthentication no`. Redémarrer `sshd` et **tester dans une nouvelle session**
avant de fermer l'ancienne.

**Anti-DDoS et WAF** : Traefik + `@nestjs/throttler` (`packages/nest-common/src/http/throttle.ts`)
couvrent le démarrage, avec l'anti-DDoS volumétrique de l'hébergeur. Si des attaques
HTTP ou des bots apparaissent dans les logs : WAF Coraza (plugin Traefik) et CrowdSec.

**Si un intermédiaire est ajouté devant Traefik** (Load Balancer, Cloudflare…) : les
backs font `app.set('trust proxy', 1)`, c'est-à-dire qu'ils ne font confiance qu'à
**un** saut (Traefik). Avec un saut de plus, `req.ip` devient l'adresse de
l'intermédiaire pour toutes les requêtes : toutes les limites de débit par IP
s'appliquent à tout le monde à la fois (un seul client peut bloquer les autres), et
le journal d'audit ne distingue plus personne. Il faut alors passer `trust proxy` au
nombre réel de sauts (ou à la liste des IP de l'intermédiaire) dans les deux
`main.ts`, et configurer `forwardedHeaders.trustedIPs` de Traefik.

**Webhooks** (si vous en ajoutez : paiement, mail…) : vérifier la signature avant tout
traitement, restreindre aux IP du fournisseur (`IPAllowList` de Traefik), être
idempotent (conserver l'identifiant d'événement pour ignorer les doublons) et limiter
le débit.

## 6. Rôle PostgreSQL restreint

Aucune route n'a besoin de `DROP`, `ALTER` ou `TRUNCATE` : une exécution de code à
distance dans un back ne doit pas donner d'accès DDL. Deux rôles, deux variables :

| Variable du `.env` serveur | Rôle | Reçue par |
|---|---|---|
| `DATABASE_URL` | rôle de migration (DDL complet) | le seul service `migrate`, lancé ponctuellement |
| `DATABASE_RUNTIME_URL` (**obligatoire**) | `app_runtime` : `SELECT`, `INSERT`, `UPDATE`, `DELETE` | web-back et mobile-back, sous le nom `DATABASE_URL` |

Le rôle de migration n'est donc jamais dans l'environnement des apps. Créer
`app_runtime` une fois, après les migrations, avec le rôle de migration (aucune valeur
à éditer dans le script ; le mot de passe est saisi sans écho) :

```bash
read -rs RUNTIME_DB_PASSWORD
docker run --rm -i postgres:18-alpine psql "$DATABASE_URL" \
  -v runtime_password="$RUNTIME_DB_PASSWORD" \
  -v migration_role=<rôle de DATABASE_URL> \
  -f - < db-create-runtime-role.sql
```

Le script est rejouable ; il accorde aussi les droits sur les tables des migrations
futures (`ALTER DEFAULT PRIVILEGES`) et retire tout droit sur `_prisma_migrations`.

**Rotation du mot de passe de la base** : le changer chez l'hébergeur de la base,
mettre à jour `DATABASE_URL` ou `DATABASE_RUNTIME_URL` dans le `.env`
du serveur, puis `docker compose -f docker-compose.prod.yml up -d --force-recreate`.

**Durcissement des conteneurs** (`docker-compose.prod.yml`) : web-back, mobile-back et
web-front tournent en lecture seule (seuls `/tmp` et le cache de Next sont
inscriptibles, en mémoire), sans aucune capacité Linux ni élévation de privilèges ;
Traefik ne garde que l'ouverture des ports 80/443. Journaux plafonnés (5 × 10 Mo par
conteneur). Limites mémoire de départ, à ajuster à la taille de l'instance : 512 Mo par
app, 256 Mo pour Traefik, 64 Mo pour le proxy de socket. Un conteneur qui les dépasse
est redémarré (`docker inspect <conteneur>` → `OOMKilled: true`).

## 7. Santé et surveillance

| Endpoint | Usage | Vérifie la base |
|---|---|---|
| `/api/health` | surveillance externe | non |
| `/api/health/ready` | disponibilité (readiness) | oui |
| `/api/health/live` | vivacité (liveness) | non |

Trois niveaux en production : (1) la sonde Docker de chaque conteneur (sur `127.0.0.1`
et non `localhost`, car Alpine résout `localhost` en `::1` alors que l'app écoute en
IPv4) qui marque le conteneur `unhealthy` sans le redémarrer ; (2) la sonde Traefik
qui retire un service en panne du routage ; (3) une **surveillance externe** (Uptime
Kuma auto-hébergé, ou un service SaaS) qui alerte. Installation et configuration :
[monitoring/README.md](../monitoring/README.md).

Alertes critiques : API ou frontend indisponible, `/api/health/ready` en échec (base),
certificat expirant sous 7 jours. Avertissements : temps de réponse supérieur à 2 s,
taux d'erreur supérieur à 5 %, disque sous 10 %. Quand `mobile-back` est déployé,
ajouter ses sondes (`https://mobile-api.mondomaine.com/api/health*`) à
`tools/lib/health-check.ts` et à la surveillance externe.

**Test de panne** : `docker stop db`, puis `/api/health` et `/api/health/live` doivent
répondre, `/api/health/ready` doit échouer ; `docker start db`.

## 8. Logs et disque

Limiter la taille des logs Docker (30 Mo par conteneur) dans `/etc/docker/daemon.json`
(`"log-driver": "json-file", "log-opts": { "max-size": "10m", "max-file": "3" }`, puis
`systemctl restart docker`) ou par service dans `docker-compose.prod.yml` (clé
`logging`). `scripts/check-disk-space.sh` et `scripts/monitor-logs.sh` surveillent
disque et logs ([scripts/README.md](../scripts/README.md)).

## 9. Dépannage

- **502 Bad Gateway** : `docker compose -f docker-compose.prod.yml ps web-back` puis
  `logs web-back` (idem `mobile-back`, `web-front`).
- **Certificat non généré** : vérifier le DNS (`dig`) et les logs
  (`logs traefik | grep -iE "acme|certificate"`). En dernier recours, supprimer
  `acme.json` du volume `letsencrypt` (`exec traefik rm /letsencrypt/acme.json`) puis
  redémarrer Traefik : chaque émission compte dans les quotas Let's Encrypt, sauvegarder
  le fichier avant.
- **Base inaccessible** : vérifier que l'IP du serveur est autorisée chez l'hébergeur
  de la base.

## 10. Checklists

**Avant** : serveur, base, registre et DNS prêts ; secrets générés (`MOBILE_JWT_SECRET`
distinct, `BLIND_INDEX_KEY` ≠ `ENCRYPTION_KEY`) ; variables Brevo renseignées ; `.env`
en `chmod 600` ; images (dont `web-back-migrate`) construites et poussées.

**Déploiement** : images tirées, migrations jouées, rôle `app_runtime` créé et
`DATABASE_RUNTIME_URL` défini, conteneurs démarrés, sondes de santé vertes, certificat
généré, application accessible en HTTPS, premier super administrateur créé et son
application d'authentification activée.

**Après** : pare-feu, SSH par clés, rotation des logs, surveillance et alertes
configurées, test de panne fait.

**Chaque mois** : alertes testées, `pnpm audit:monthly`, mises à
jour système (`apt-get update && apt-get upgrade`), espace disque, disponibilité.

**Tous les 90 jours** : rotation des secrets JWT
([scripts/README.md](../scripts/README.md)) : prévenir les utilisateurs, hors heures
de pointe, sauvegarder le `.env`, redémarrer, vérifier.

---

# English version

## Production deployment

Host-independent guide: it assumes a **Linux server with Docker**, a **PostgreSQL database** (managed or not) and a **container image registry** (Docker Hub, GHCR, private registry…). Build, push and deployment are **manual**: the GitHub Actions workflows only validate (tests, security).

### 1. Overview

| File | Role |
|---|---|
| `docker-compose.prod.yml` | Production orchestration |
| `.env.prod.example` | Environment variables template (committed) |
| `apps/<app>/Dockerfile` (`production` target) | Multi-stage images, context = monorepo root (~150-200 MB); `web-front` is a Next `standalone` server, no Nginx |
| `apps/web-back/Dockerfile` (`migrate` target) | Image dedicated to Prisma migrations |

```
Internet
   │
   ▼
Traefik (Let's Encrypt TLS, routing, security headers)
   ├─ mydomain.com               → web-front
   ├─ mydomain.com/api           → web-back  (NestJS, port 3000)
   └─ mobile-api.mydomain.com    → mobile-back (NestJS, port 3000)
   │
   ▼
PostgreSQL (shared web + mobile)
```

Both backs share the same database; **web-back is the sole owner of migrations**. In dev, `docker-entrypoint.sh` runs `prisma migrate deploy` at boot; the production image includes neither this script nor the Prisma CLI: migrations are applied by a manual step with the `web-back-migrate` image (§4).

| Aspect | Dev | Production |
|---|---|---|
| Database | local PostgreSQL (`db` service) | external PostgreSQL (`DATABASE_URL`) |
| Certificates | mkcert | Let's Encrypt |
| Images | built locally | pulled from the registry |
| Traefik dashboard | enabled | disabled |
| Container user | root | non-root |
| Health probes | no | enabled |
| Restart policy | none | `unless-stopped` |

### 2. Prepare the infrastructure

1. **Linux server** (3 vCPU / 4 GB RAM is enough to start), with a public IP.
2. **PostgreSQL database** (version 18); get the connection URL of the migration role (DDL rights).
3. **Image registry**, with a namespace for the project.
4. **DNS**: an `A` record to the server IP for `DOMAIN`, and for `MOBILE_API_DOMAIN` if `mobile-back` is deployed. Check with `dig mydomain.com`.
5. **Docker** on the server:

```bash
curl -fsSL https://get.docker.com -o get-docker.sh && sh get-docker.sh
apt-get update && apt-get install -y docker-compose-plugin
mkdir -p /opt/od-project
```

Tip: keep the domain registrar separate from the host, to keep control of DNS if there is a problem with the host.

### 3. Environment variables

`.env.prod.example` is the committed template; the real `.env` is created **by hand on the server** (`/opt/od-project/.env`), never committed.

```bash
chmod 600 /opt/od-project/.env
chown root:root /opt/od-project/.env
```

```bash
# Domains
DOMAIN=mydomain.com
MOBILE_API_DOMAIN=mobile-api.mydomain.com
ACME_EMAIL=admin@mydomain.com

# Image registry
REGISTRY=registry.example.com
REGISTRY_NAMESPACE=my-project

# Database (shared web-back / mobile-back), migration role (DDL)
DATABASE_URL=postgresql://user:password@postgres-host:5432/my_database
# REQUIRED: restricted app_runtime role (DML only), the only role given to the apps (§6).
# The password is chosen here, then used to create the role after the migrations.
DATABASE_RUNTIME_URL=postgresql://app_runtime:<password>@postgres-host:5432/my_database

# Secrets: 64 random hexadecimal characters each (validateEnv refuses to start
# in production otherwise): openssl rand -hex 32
JWT_SECRET=<64 hex>               # web-back
MOBILE_JWT_SECRET=<64 hex>        # mobile-back, DIFFERENT from JWT_SECRET
COOKIE_SECRET=<64 hex>
ENCRYPTION_KEY=<64 hex>           # shared web/mobile (encrypted data in the database)
BLIND_INDEX_KEY=<64 hex>          # shared web/mobile, DIFFERENT from ENCRYPTION_KEY

# Brevo mailer: REQUIRED (MAILER_ADAPTER defaults to brevo: without these three
# variables, both backs crash at startup)
BREVO_API_KEY=<API key>
BREVO_FROM_EMAIL=noreply@mydomain.com   # to verify in the Brevo dashboard
BREVO_FROM_NAME=My App

# Option
LOGIN_RECOVERY_THRESHOLD=3        # password failures before recovery by code
TWO_FACTOR_TRUST_HOURS=18         # second-factor exemption after a successful code, in hours
TWO_FACTOR_ADMIN_TRUST_HOURS=9    # same for an administrator
TOTP_ISSUER="OD Project"      # name shown by the administrators' authenticator app
```

Do **not** define: `ENABLE_DATA_ENCRYPTION` (forced to `true` by the compose file, the boot validation requires it in production) and `FRONT_URL` (derived from `DOMAIN`). `ACCESS_TOKEN_EXPIRATION` and `REFRESH_TOKEN_EXPIRATION` are optional (`15m` / `7d`). `ENCRYPTION_KEY_VERSION` and `ENCRYPTION_PREVIOUS_KEYS` are only used during a key rotation ([packages/reencryption](../packages/reencryption/README.md)).

| Where to store secrets | When | Complexity |
|---|---|---|
| `.env` file (current choice) | MVP, small team, 1-2 servers | low |
| GitHub Actions secrets | several environments, frequent rotation | medium |
| HashiCorp Vault | strict compliance (health, finance) | high |
| Docker Secrets | Swarm or Kubernetes | medium |

### 4. Build, push, deploy

**Build and push** (from the repository root):

```bash
export REGISTRY=registry.example.com REGISTRY_NAMESPACE=my-project
TAG=$(git rev-parse --short HEAD)
docker login $REGISTRY

for app in web-back web-front mobile-back; do
  docker build --pull -f apps/$app/Dockerfile --target production \
    -t $REGISTRY/$REGISTRY_NAMESPACE/$app:$TAG -t $REGISTRY/$REGISTRY_NAMESPACE/$app:latest .
done

# Prisma migration image
docker build --pull -f apps/web-back/Dockerfile --target migrate \
  -t $REGISTRY/$REGISTRY_NAMESPACE/web-back-migrate:$TAG \
  -t $REGISTRY/$REGISTRY_NAMESPACE/web-back-migrate:latest .

# Scan BEFORE pushing, then push both tags
for app in web-back web-front mobile-back web-back-migrate; do
  trivy image --exit-code 1 --severity CRITICAL --ignore-unfixed $REGISTRY/$REGISTRY_NAMESPACE/$app:$TAG
  docker push $REGISTRY/$REGISTRY_NAMESPACE/$app:$TAG
  docker push $REGISTRY/$REGISTRY_NAMESPACE/$app:latest
done
```

Each image is pushed with the commit tag **and** `latest`. The server runs a specific commit tag (`IMAGE_TAG` in its `.env`, written by `scripts/deploy-tag.sh`); `latest` is only the compose default.

**First deployment** (on the server, `/opt/od-project`):

```bash
scp docker-compose.prod.yml scripts/db-create-runtime-role.sql root@<IP>:/opt/od-project/
# create the .env (§3) with IMAGE_TAG=<TAG> (the built commit) and
# DATABASE_RUNTIME_URL already filled in: choose the app_runtime role password
# now (compose requires the variable, even to run the migrations), then:
docker login <registry>
docker compose -f docker-compose.prod.yml pull
docker compose -f docker-compose.prod.yml pull migrate
docker compose -f docker-compose.prod.yml run --rm migrate   # BEFORE starting
# Create the app_runtime role with THAT password (§6), then:
docker compose -f docker-compose.prod.yml up -d
curl https://mydomain.com/api/health
```

Let's Encrypt is automatic (DNS must already point to the server).

**First administrator**: only a super administrator creates admins from the panel, and that status is only granted on the server. Create the first one (then, preferably, a second one so as never to depend on a single phone):

```bash
docker exec web-back node dist/main.js admin create-super <email> <first name> <last name>
```

They receive an activation code by email (5 minutes), choose their password on `/admin-invitation`, log in with an email code, then must enroll their authenticator app. `docker exec web-back node dist/main.js admin super <email> on|off` grants or removes the status of an existing admin (at most 2, never 0). `docker exec web-back node dist/main.js admin reset-totp <email>` removes the app of an admin who lost their phone, super admins included (their sessions are closed, they are warned by email).

**Subsequent deployments**: migrations first, with the image of the commit to deploy (on the server; no effect if there are none, "No pending migrations to apply"):

```bash
IMAGE_TAG=<TAG> docker compose -f docker-compose.prod.yml pull migrate
IMAGE_TAG=<TAG> docker compose -f docker-compose.prod.yml run --rm migrate
```

Then switch the applications, from your machine:

```bash
ssh root@<IP> 'sh -s -- <TAG>' < scripts/deploy-tag.sh
```

`scripts/deploy-tag.sh` validates the tag, pulls that tag's images, writes `IMAGE_TAG=<TAG>` to the server's `.env` (an `up` run by hand later therefore keeps this version, not `latest`), restarts the containers and removes images older than a week. Then, from your machine: `pnpm health-check https://mydomain.com`.

**Automate**: a `workflow_dispatch` GitHub Actions workflow can reuse these commands and run `scripts/deploy-tag.sh` over SSH. The credentials then go in *Settings > Environments > production* (`REGISTRY_USERNAME`, `REGISTRY_PASSWORD`, `SSH_PRIVATE_KEY`, `SSH_KNOWN_HOSTS`), never in the repository: only a job that declares this environment receives them.

`SSH_KNOWN_HOSTS` pins the expected server key (`StrictHostKeyChecking=yes`): a server answering at that address with another key is rejected. To obtain it, from a trusted machine:

```bash
ssh-keyscan -t ed25519 <IP> > known_hosts_prod
ssh-keygen -lf known_hosts_prod
```

Compare the displayed fingerprint with the server's own (hosting provider console, or `ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub` on the server), then save the content of `known_hosts_prod` in the secret. Redo it if the server is reinstalled.

**Rollback**, from your machine:

```bash
ssh root@<IP> 'sh -s -- <PREVIOUS_TAG>' < scripts/deploy-tag.sh
```

A Prisma migration that was already applied is **not** undone: check that the old version works with the current schema.

### 5. Server security

**Firewall** (after checking that the application works):

```bash
ufw allow 22/tcp && ufw allow 80/tcp && ufw allow 443/tcp && ufw enable
```

⚠️ UFW does **not** filter ports published by Docker: Docker writes its own iptables rules, applied before UFW's. Any port published without an address (`3001:3001`) is therefore open to the Internet despite the firewall. Only Traefik publishes 80 and 443; any other service (Uptime Kuma, admin tool…) binds to `127.0.0.1` (`127.0.0.1:3001:3001`) and is reached through an SSH tunnel.

**SSH with keys only**: create a non-root user with their key, then in `/etc/ssh/sshd_config`: `PermitRootLogin prohibit-password` and `PasswordAuthentication no`. Restart `sshd` and **test in a new session** before closing the old one.

**Anti-DDoS and WAF**: Traefik + `@nestjs/throttler` (`packages/nest-common/src/http/throttle.ts`) cover the start, along with the host's volumetric anti-DDoS. If HTTP attacks or bots show up in the logs: Coraza WAF (Traefik plugin) and CrowdSec.

**If an intermediary is added in front of Traefik** (Load Balancer, Cloudflare…): the backs run `app.set('trust proxy', 1)`, i.e. they only trust **one** hop (Traefik). With one more hop, `req.ip` becomes the intermediary's address for every request: every per-IP rate limit then applies to everyone at once (a single client can block the others), and the audit log no longer tells anyone apart. `trust proxy` must then be set to the real number of hops (or to the intermediary's IP list) in both `main.ts`, and Traefik's `forwardedHeaders.trustedIPs` configured.

**Webhooks** (if you add some: payment, email…): verify the signature before any processing, restrict to the provider's IPs (Traefik `IPAllowList`), be idempotent (keep the event identifier to ignore duplicates) and rate-limit.

### 6. Restricted PostgreSQL role

No route needs `DROP`, `ALTER` or `TRUNCATE`: remote code execution in a back must not grant DDL access. Two roles, two variables:

| Server `.env` variable | Role | Received by |
|---|---|---|
| `DATABASE_URL` | migration role (full DDL) | the `migrate` service only, run occasionally |
| `DATABASE_RUNTIME_URL` (**required**) | `app_runtime`: `SELECT`, `INSERT`, `UPDATE`, `DELETE` | web-back and mobile-back, under the name `DATABASE_URL` |

The migration role is therefore never in the apps' environment. Create `app_runtime` once, after the migrations, with the migration role (nothing to edit in the script; the password is typed without echo):

```bash
read -rs RUNTIME_DB_PASSWORD
docker run --rm -i postgres:18-alpine psql "$DATABASE_URL" \
  -v runtime_password="$RUNTIME_DB_PASSWORD" \
  -v migration_role=<role of DATABASE_URL> \
  -f - < db-create-runtime-role.sql
```

The script can be replayed; it also grants rights on the tables of future migrations (`ALTER DEFAULT PRIVILEGES`) and removes any right on `_prisma_migrations`.

**Database password rotation**: change it at the database provider, update `DATABASE_URL` or `DATABASE_RUNTIME_URL` in the server's `.env`, then `docker compose -f docker-compose.prod.yml up -d --force-recreate`.

**Container hardening** (`docker-compose.prod.yml`): web-back, mobile-back and web-front run read-only (only `/tmp` and Next's cache are writable, in memory), with no Linux capability nor privilege escalation; Traefik only keeps the right to open ports 80/443. Logs capped (5 × 10 MB per container). Starting memory limits, to adjust to the instance size: 512 MB per app, 256 MB for Traefik, 64 MB for the socket proxy. A container that exceeds them is restarted (`docker inspect <container>` → `OOMKilled: true`).

### 7. Health and monitoring

| Endpoint | Usage | Checks the database |
|---|---|---|
| `/api/health` | external monitoring | no |
| `/api/health/ready` | readiness | yes |
| `/api/health/live` | liveness | no |

Three levels in production: (1) each container's Docker probe (on `127.0.0.1` rather than `localhost`, because Alpine resolves `localhost` to `::1` while the app listens on IPv4) which marks the container `unhealthy` without restarting it; (2) the Traefik probe which removes a failing service from routing; (3) **external monitoring** (self-hosted Uptime Kuma, or a SaaS) which alerts. Installation and configuration: [monitoring/README.md](../monitoring/README.md).

Critical alerts: API or frontend down, `/api/health/ready` failing (database), certificate expiring within 7 days. Warnings: response time above 2 s, error rate above 5%, disk below 10%. When `mobile-back` is deployed, add its probes (`https://mobile-api.mydomain.com/api/health*`) to `tools/lib/health-check.ts` and to the external monitoring.

**Failure test**: `docker stop db`, then `/api/health` and `/api/health/live` must respond, `/api/health/ready` must fail; `docker start db`.

### 8. Logs and disk

Limit the Docker log size (30 MB per container) in `/etc/docker/daemon.json` (`"log-driver": "json-file", "log-opts": { "max-size": "10m", "max-file": "3" }`, then `systemctl restart docker`) or per service in `docker-compose.prod.yml` (`logging` key). `scripts/check-disk-space.sh` and `scripts/monitor-logs.sh` monitor disk and logs ([scripts/README.md](../scripts/README.md)).

### 9. Troubleshooting

- **502 Bad Gateway**: `docker compose -f docker-compose.prod.yml ps web-back` then `logs web-back` (same for `mobile-back`, `web-front`).
- **Certificate not generated**: check DNS (`dig`) and the logs (`logs traefik | grep -iE "acme|certificate"`). As a last resort, delete `acme.json` from the `letsencrypt` volume (`exec traefik rm /letsencrypt/acme.json`) then restart Traefik: each issuance counts against Let's Encrypt quotas, back the file up first.
- **Database unreachable**: check that the server's IP is allowed at the database host.

### 10. Checklists

**Before**: server, database, registry and DNS ready; secrets generated (distinct `MOBILE_JWT_SECRET`, `BLIND_INDEX_KEY` ≠ `ENCRYPTION_KEY`); Brevo variables filled in; `.env` set to `chmod 600`; images (including `web-back-migrate`) built and pushed.

**Deployment**: images pulled, migrations run, `app_runtime` role created and `DATABASE_RUNTIME_URL` set, containers started, health probes green, certificate generated, application reachable over HTTPS, first super administrator created and their authenticator app enrolled.

**After**: firewall, SSH with keys, log rotation, monitoring and alerts configured, failure test done.

**Every month**: alerts tested, `pnpm audit:monthly`, system updates (`apt-get update && apt-get upgrade`), disk space, availability.

**Every 90 days**: JWT secret rotation ([scripts/README.md](../scripts/README.md)): warn users, outside peak hours, back up the `.env`, restart, verify.
