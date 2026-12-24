# 🔀 Traefik (reverse proxy)

> 🇬🇧 [English version below](#english-version)

> Pour l'architecture transverse du monorepo, voir [`docs/ARCHITECTURE.md`](../docs/ARCHITECTURE.md).

## Vue d'ensemble

Routage HTTP/HTTPS vers `web-back` (préfixe `/api`) et `web-front` (le
reste), TLS local via mkcert en dev / Let's Encrypt en prod. Le routage se
fait **via labels Docker** sur chaque service (`providers.docker=true`,
`exposedbydefault=false` — un service n'est routé que s'il porte
explicitement `traefik.enable=true`), pas via une config statique
centralisée : `traefik/dynamic/dynamic.yml` ne contient que ce qui ne peut
pas être exprimé en label (redirection HTTP→HTTPS, store TLS par défaut) et
**n'est utilisé qu'en dev** (la prod ne le monte pas, cf. plus bas).

```
Browser ──HTTPS──▶ Traefik :80/:443 ──┬─▶ web-back  :3000  (Host && PathPrefix `/api`)
                                       └─▶ web-front :3002  (Host, priority=1 — fallback)
```

`web-back` garde son préfixe `/api` en interne (`app.setGlobalPrefix('api')`
côté NestJS) — **Traefik ne le retire pas** (pas de middleware
`stripPrefix`), la route arrive telle quelle jusqu'au controller.

**`mobile-back` selon l'environnement :**

- **Dev** : pas derrière Traefik, exposé en direct sur le port host `3001`
  (client natif, pas de browser).
- **Prod** : derrière Traefik, sur un sous-domaine dédié (`MOBILE_API_DOMAIN`),
  avec Let's Encrypt et le même middleware `security-headers` que le web.

## Fichiers

```
traefik/
├── certificates/        # Certificats TLS locaux (mkcert), gitignorés — dev uniquement
│   ├── fullchain.pem
│   └── privkey.pem
└── dynamic/
    └── dynamic.yml       # Redirection HTTP→HTTPS + store TLS par défaut — dev uniquement
```

## Configuration dev (`docker-compose.yml`)

```yaml
traefik:
  image: traefik:v3.7.17
  command:
    - --providers.docker=true
    - --providers.docker.exposedbydefault=false
    - --providers.file.directory=/etc/traefik/dynamic
    - --providers.file.watch=true
    - --entrypoints.web.address=:80
    - --entrypoints.websecure.address=:443
    - --api.insecure=true   # dashboard accessible sans auth — DEV UNIQUEMENT
    - --log.level=DEBUG
  ports:
    - "80:80"
    - "443:443"
    - "127.0.0.1:8180:8080"   # dashboard, local uniquement (jamais exposé sur le réseau)
  volumes:
    - /var/run/docker.sock:/var/run/docker.sock:ro
    - ./traefik/dynamic:/etc/traefik/dynamic:ro
    - ./traefik/certificates:/certificates:ro
```

Routage par labels (extrait réel, `docker-compose.yml`) :

```yaml
web-back:
  labels:
    - "traefik.enable=true"
    - "traefik.http.routers.api.rule=Host(`mondomain.localhost`) && PathPrefix(`/api`)"
    - "traefik.http.routers.api.entrypoints=websecure"
    - "traefik.http.routers.api.tls=true"
    - "traefik.http.services.api.loadbalancer.server.port=3000"

web-front:
  labels:
    - "traefik.enable=true"
    - "traefik.http.routers.web-front.rule=Host(`mondomain.localhost`)"
    - "traefik.http.routers.web-front.entrypoints=websecure"
    - "traefik.http.routers.web-front.tls=true"
    - "traefik.http.routers.web-front.priority=1"   # fallback derrière la règle /api, plus spécifique
    - "traefik.http.services.web-front.loadbalancer.server.port=3002"
```

### `dynamic/dynamic.yml` ligne à ligne

Fichier de configuration **dynamique** : Traefik le relit à chaud
(`--providers.file.watch=true`), sans redémarrage. Il ne définit que ce que les
labels ne couvrent pas. Numéros de ligne = ceux du fichier.

```yaml
 1  http:
 2    routers:
 3      http-catchall:
 4        entryPoints:
 5          - web
 6        # Traefik v3 : HostRegexp prend une regex Go brute (plus de syntaxe
 7        # {name:pattern} v2) — `^.+$` matche n'importe quel host, equivalent
 8        # au `{host:.+}` v2. Cf. doc.traefik.io/traefik/migrate/v2-to-v3-details
 9        rule: "HostRegexp(`^.+$`)"
10        middlewares:
11          - redirect-to-https
12        service: noop@internal
13
14
15    middlewares:
16      redirect-to-https:
17        redirectScheme:
18          scheme: https
19          permanent: true
20
21  tls:
22    certificates:
23      - certFile: /certificates/fullchain.pem
24        keyFile: /certificates/privkey.pem
25
26    stores:
27      default:
28        defaultCertificate:
29          certFile: /certificates/fullchain.pem
30          keyFile: /certificates/privkey.pem
```

| Lignes | Rôle |
|---|---|
| 1 | Racine de la configuration **HTTP** (routeurs, middlewares). La configuration TLS est séparée (ligne 21). |
| 2 | Liste des **routeurs** : un routeur associe une requête à un traitement. |
| 3 | `http-catchall` : nom du routeur, libre. « catchall » = il attrape tout. |
| 4-5 | `entryPoints: web` : ne s'applique qu'à l'entrée `web`, qui écoute sur le **port 80** (`--entrypoints.web.address=:80`). Le trafic HTTPS (entrée `websecure`, port 443) n'est pas concerné. |
| 6-8 | Commentaire : en Traefik v3, `HostRegexp` prend une expression régulière Go brute ; la syntaxe `{host:.+}` de la v2 n'existe plus. |
| 9 | `rule` : condition de déclenchement. `^.+$` correspond à n'importe quel nom d'hôte non vide : tout appel en HTTP, quel que soit le domaine, tombe sur ce routeur. |
| 10-11 | Avant de répondre, la requête passe par le middleware `redirect-to-https` (défini lignes 16-19). |
| 12 | `noop@internal` : service « ne rien faire » fourni par Traefik. Un routeur doit pointer vers un service ; ici le middleware répond avant qu'un backend ne soit appelé, donc aucun backend n'est contacté. |
| 13-14 | Lignes vides. |
| 15 | Liste des **middlewares** HTTP (au même niveau que `routers`). |
| 16 | `redirect-to-https` : nom du middleware, référencé ligne 11. |
| 17-18 | `redirectScheme: scheme: https` : renvoie le navigateur vers la même URL en `https://`. |
| 19 | `permanent: true` : redirection **301** (mise en cache par les navigateurs) au lieu d'un 302. |
| 21 | Racine de la configuration **TLS**. |
| 22-24 | Déclare un certificat et sa clé (montés depuis `traefik/certificates/`, cf. volume du compose). |
| 26-30 | `stores.default.defaultCertificate` : certificat servi par défaut quand le navigateur ne correspond à aucun certificat connu (ou n'envoie pas de nom de serveur). Même paire de fichiers que lignes 23-24 : la première déclaration publie le certificat, la seconde le désigne comme défaut. |

Résultat : `http://mondomain.localhost/...` → `301` → `https://mondomain.localhost/...`.

## Certificats TLS locaux (mkcert)

### Principe

Le navigateur n'accepte un certificat HTTPS que s'il est signé par une autorité de
certification (CA) qu'il reconnaît. En local, aucune CA publique ne peut signer
`mondomain.localhost`. **mkcert** crée donc une CA **locale** (propre à votre
machine), l'installe dans le magasin de confiance du système et des navigateurs,
puis signe vos certificats avec elle : le navigateur affiche un cadenas valide, sans
avertissement. Traefik sert ensuite ces fichiers (cf. `dynamic.yml`, lignes 21-30).

### Générer les certificats (une fois par machine)

```bash
brew install mkcert nss   # macOS — ou `apt install mkcert` sur Linux
mkcert -install
mkdir -p traefik/certificates
mkcert -cert-file traefik/certificates/fullchain.pem \
  -key-file traefik/certificates/privkey.pem \
  mondomain.localhost "*.mondomain.localhost"
```

- **`mkcert -install`** : crée la CA locale (si elle n'existe pas) et l'ajoute au
  magasin de confiance. Demande le mot de passe administrateur. À relancer si
  l'erreur `ERR_CERT_AUTHORITY_INVALID` réapparaît (cf. Troubleshooting).
- **`nss`** : nécessaire pour que **Firefox** (qui a son propre magasin) fasse
  confiance à la CA.
- **Noms couverts** : `mondomain.localhost` et ses sous-domaines. Pour un autre nom
  de domaine local, relancer la commande avec ce nom, puis redémarrer Traefik.
- **Les fichiers `.pem` ne sont pas versionnés** (`traefik/certificates/` est
  gitignoré) : chaque développeur génère les siens. La clé privée de la CA locale ne
  quitte jamais votre machine (`mkcert -CAROOT` donne son emplacement) ; ne la
  partagez pas.

### Durée de validité et renouvellement

Un certificat mkcert est valable environ 2 ans et 3 mois. À l'expiration, le
navigateur affiche une erreur de certificat : relancer la commande `mkcert -cert-file …`
ci-dessus (elle écrase les deux fichiers) puis `docker compose restart traefik`. Pour
lire la date de fin :

```bash
openssl x509 -in traefik/certificates/fullchain.pem -noout -enddate
```

### Limites

- **Valable uniquement sur cette machine** : un téléphone, une autre machine ou un
  simulateur qui n'ont pas installé votre CA locale refuseront le certificat. Les
  tests mobiles passent par `http://localhost:3001` (mobile-back en direct), pas par
  Traefik.
- **Ne simule pas Let's Encrypt** (émission, renouvellement) : voir la section
  suivante et « Premier déploiement » plus bas.

## Configuration DNS locale

```bash
echo "127.0.0.1 mondomain.localhost" | sudo tee -a /etc/hosts
```

(Windows : éditer `C:\Windows\System32\drivers\etc\hosts` en admin.)

## Accès (dev)

| | URL |
|---|---|
| Frontend | https://mondomain.localhost/ |
| API | https://mondomain.localhost/api |
| Swagger | https://mondomain.localhost/api/docs |
| Health | https://mondomain.localhost/api/health |
| Dashboard Traefik | http://localhost:8180/dashboard/ (aucune auth, loopback uniquement — dev only) |

## Production (`docker-compose.prod.yml`)

Diffère du dev sur plusieurs points réels. **`traefik/dynamic/dynamic.yml` et
`traefik/certificates/` ne sont pas montés en prod** : certificat, redirection et
en-têtes passent par la config statique et les labels.

- **Let's Encrypt** via challenge TLS (pas HTTP challenge) :
  ```yaml
  - "--certificatesresolvers.letsencrypt.acme.tlschallenge=true"
  - "--certificatesresolvers.letsencrypt.acme.email=${ACME_EMAIL}"
  - "--certificatesresolvers.letsencrypt.acme.storage=/letsencrypt/acme.json"
  ```
  `acme.json` persiste dans un volume nommé `letsencrypt` — à sauvegarder
  (cf. [docs/DEPLOYMENT.md](../docs/DEPLOYMENT.md)). Chaque router porte
  `tls.certresolver=letsencrypt`.
- **Pas de `docker.sock` dans Traefik** : il passe par un proxy de socket en
  lecture seule (`tecnativa/docker-socket-proxy`, service `socket-proxy`,
  `CONTAINERS=1`), joignable uniquement via le réseau interne `socket`
  (`--providers.docker.endpoint=tcp://socket-proxy:2375`). Traefik étant exposé
  sur Internet, le monter directement donnerait un accès root à l'hôte en cas de
  compromission ; le proxy ne laisse passer que la découverte des conteneurs
  (tout le reste renvoie 403). Le dev garde le montage direct (local uniquement).
- **Dashboard désactivé** : `--api.dashboard=false --api.insecure=false`, et aucun
  port 8080/8180 publié.
- **Redirection HTTP→HTTPS au niveau de l'entrypoint**, pas via un router
  dans `dynamic.yml` : `--entrypoints.web.http.redirections.entryPoint.to=websecure`
  (+ `...scheme=https`). **Ce n'est donc pas le même mécanisme qu'en dev** : un
  test local ne valide pas cette configuration (cf. « Contrôles à mettre en place »).
- **`DOMAIN`** remplace `mondomain.localhost` dans les rules (`Host(`${DOMAIN}`)`) ;
  `MOBILE_API_DOMAIN` sert l'API mobile.
- **Middleware `security-headers`** (défini en labels sur le service **`traefik`**
  lui-même, référencé par les trois routers via `security-headers@docker`). Il ne doit
  pas vivre sur un service applicatif : si le service qui le porte s'arrête, Traefik ne
  trouve plus le middleware (`middleware "security-headers@docker" does not exist`) et
  désactive les routers qui y renvoient, donc 404 sur ces routes — comportement vérifié
  avec Traefik v3.7.17. Contenu : `browserXssFilter`, `contentTypeNosniff`,
  `frameDeny`, HSTS (`stsSeconds=31536000`, `stsIncludeSubdomains`, `stsPreload`),
  `referrerPolicy=strict-origin-when-cross-origin` et `permissionsPolicy`
  (géolocalisation, micro, caméra, paiement désactivés). L'option `sslRedirect`
  n'existe plus en Traefik v3 : la redirection est faite par l'entrypoint. La CSP
  elle-même n'est **pas** posée par Traefik : elle est gérée par le middleware Next
  (`apps/web-front/middleware.ts`, nonce strict par zone — cf.
  [apps/web-front/README.md](../apps/web-front/README.md)).
- **Healthcheck du service** toutes les 30 s : sur la vraie route des backs (`/api/health`, avec le
  globalPrefix Nest) pour `web-back` et `mobile-back`
  (`traefik.http.services.web-back.loadbalancer.healthcheck.path=/api/health`), et sur `/` (landing statique)
  pour `web-front`. Un service jugé *unhealthy* est retiré du load balancer (réponse `503`).
- **Logs** : niveau `INFO` + journal d'accès (`--accesslog=true`) ; le dev est en `DEBUG`.

### Premier déploiement : obtenir le certificat (Let's Encrypt)

En prod il n'y a pas de fichier de certificat à fournir : Traefik le demande lui-même à
Let's Encrypt (protocole ACME) pour chaque nom de domaine porté par un router
(`DOMAIN`, `MOBILE_API_DOMAIN`), le stocke dans `acme.json` et le renouvelle seul.

**Prérequis, à valider avant de démarrer :**

1. **DNS** : un enregistrement `A` (et `AAAA` si IPv6) pour `DOMAIN` **et** pour
   `MOBILE_API_DOMAIN`, pointant vers l'IP publique du serveur. Vérification :
   `dig +short $DOMAIN`.
2. **Ports 80 et 443 ouverts** depuis Internet (pare-feu du serveur et de
   l'hébergeur).
3. **`ACME_EMAIL`** renseigné dans `.env` (adresse de contact de Let's Encrypt,
   notamment pour les alertes d'expiration).
4. Un volume `letsencrypt` vide ou contenant déjà un `acme.json` valide (ne jamais
   le supprimer à la légère, cf. quotas ci-dessous).

**Comment Let's Encrypt vérifie le domaine (challenge TLS) :** Traefik répond à un
défi cryptographique sur le **port 443** (TLS-ALPN-01) pour prouver qu'il contrôle le
nom de domaine. Conséquences :

- l'émission se déclenche **à la première requête / au démarrage** pour chaque domaine
  des routers, et prend quelques secondes à quelques minutes ;
- **pas de certificat générique** (`*.domaine`) avec ce challenge : un certificat par
  nom de domaine. Un wildcard exigerait le challenge DNS (`dnsChallenge`, avec le
  fournisseur DNS), qui n'est pas configuré ici ;
- tant que le certificat n'est pas émis (ou si l'émission échoue), Traefik sert son
  **certificat de secours auto-signé** (`TRAEFIK DEFAULT CERT`) : le navigateur affiche
  une erreur de certificat.

**Renouvellement :** automatique (Traefik renouvelle environ 30 jours avant
l'expiration), à condition que `acme.json` soit conservé et que les ports 80/443
restent joignables.

**Quotas de Let's Encrypt :** les émissions sont limitées (par domaine enregistré, et
notamment pour des certificats identiques répétés en peu de temps). Une boucle de
redémarrages, ou un `acme.json` perdu à chaque déploiement, peut bloquer
l'émission pendant plusieurs jours. Les chiffres évoluent : voir la page officielle
[Rate Limits](https://letsencrypt.org/docs/rate-limits/).

**Tester sans consommer de quota (serveur de staging) :** pour les premiers essais,
ajouter temporairement dans les options de Traefik de `docker-compose.prod.yml` :

```yaml
- "--certificatesresolvers.letsencrypt.acme.caserver=https://acme-staging-v02.api.letsencrypt.org/directory"
```

Les certificats de staging ne sont **pas** reconnus par les navigateurs (avertissement
attendu) : ils servent seulement à vérifier que DNS, ports et configuration sont bons.
Une fois l'émission de staging réussie, **retirer l'option, supprimer l'`acme.json` de
staging** (il contient le compte et les certificats de test) et redémarrer pour obtenir
le vrai certificat.

**Vérifier que ça a marché :**

```bash
docker logs traefik 2>&1 | grep -iE "acme|certificate"     # pas d'erreur ACME
echo | openssl s_client -connect $DOMAIN:443 -servername $DOMAIN 2>/dev/null \
  | openssl x509 -noout -issuer -enddate                  # émetteur Let's Encrypt
```

**Si l'émission échoue :** les causes habituelles sont un DNS qui ne pointe pas encore
vers le serveur, le port 443 fermé, ou un quota atteint. Les logs Traefik donnent la
raison exacte ; la procédure de réémission forcée est dans
[docs/DEPLOYMENT.md](../docs/DEPLOYMENT.md) (« Dépannage »).

## Contrôles à mettre en place en production

À ajouter **quand l'application sera déployée** (aujourd'hui rien ne les exécute :
`pnpm health-check` (`tools/health-check.ts`) ne teste que `/api/health*` et `/`). Pourquoi : la prod et le dev n'utilisent pas la
même configuration pour le certificat, la redirection et le dashboard — seul un test
contre le site déployé les valide. Où les brancher : un script lancé après chaque
déploiement (à côté de `pnpm health-check`) et/ou une sonde de monitoring.

> Les domaines du pipeline sont aujourd'hui des placeholders (`mondomain.com`) :
> les remplacer par des variables (`$DOMAIN`, `$MOBILE_API_DOMAIN`) en même temps.

| # | Contrôle | Commande indicative | Résultat attendu |
|---|---|---|---|
| 1 | Redirection HTTP→HTTPS (web **et** mobile) | `curl -s -o /dev/null -w "%{http_code} %{redirect_url}" http://$DOMAIN/` | `301 https://$DOMAIN/` (idem sur `$MOBILE_API_DOMAIN`). Sans cette redirection, `http://` renvoie un 404 Traefik (aucun router sur l'entrée 80) |
| 2 | Certificat émis par Let's Encrypt, non expiré | `echo \| openssl s_client -connect $DOMAIN:443 -servername $DOMAIN 2>/dev/null \| openssl x509 -noout -issuer -enddate` | Émetteur Let's Encrypt (et **pas** `TRAEFIK DEFAULT CERT`, certificat de secours servi quand l'émission ACME échoue) ; date de fin à plus de ~14 jours (renouvellement automatique ~30 jours avant) |
| 3 | En-têtes de sécurité présents | `curl -sI https://$DOMAIN/` (et `/api/health`, et le domaine mobile) | `Strict-Transport-Security` (max-age=31536000, includeSubDomains, preload), `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy` ; sur le front, une `Content-Security-Policy` (posée par Next) |
| 4 | Routage correct | `curl -s -o /dev/null -w "%{http_code}" https://$DOMAIN/api/health` puis `/` puis `https://$MOBILE_API_DOMAIN/api/health` | `200` sur chacun, et `/api` va bien à web-back (pas au front) |
| 5 | Dashboard et proxy de socket inaccessibles de l'extérieur | Scan depuis une machine externe : ports `8080`, `8180`, `2375` | Fermés ; seuls `80` et `443` répondent |
| 6 | Traefik n'a pas accès au socket Docker | `docker inspect traefik --format '{{json .Mounts}}'` | Aucun montage de `/var/run/docker.sock` (seul `socket-proxy` le monte). Depuis le réseau `socket`, un endpoint hors `CONTAINERS` (ex. `/images/json`) doit renvoyer `403` |
| 7 | `acme.json` persistant | `docker volume inspect letsencrypt` ; après un redémarrage de Traefik, le certificat est inchangé et `docker logs traefik` ne montre pas de nouvelle émission | Volume présent et sauvegardé. Une ré-émission à chaque redémarrage épuiserait les quotas Let's Encrypt |
| 8 | Backends sains aux yeux de Traefik | Sonde (Uptime Kuma, cf. `tools/health-check.ts`) sur `https://$DOMAIN/api/health/ready` et `https://$MOBILE_API_DOMAIN/api/health/ready` | `200`. Un backend jugé *unhealthy* par le healthcheck Traefik renvoie `503` |
| 9 | Expiration du certificat surveillée en continu | Alerte d'expiration de la sonde de monitoring (Uptime Kuma sait en émettre) | Alerte bien avant l'échéance, pour ne pas dépendre du seul renouvellement automatique |
| 10 | Aucune clé d'**autorité** ECDSA P-256 dans la chaîne (échéance Chrome du 15 mars 2027, cf. section suivante) | `echo \| openssl s_client -connect $DOMAIN:443 -servername $DOMAIN -showcerts 2>/dev/null \| grep -E "^ *[0-9]+ s:\|a:PKEY"` (OpenSSL 3.x ; le `openssl` par défaut de macOS, LibreSSL, n'affiche pas ces lignes : utiliser `docker run --rm alpine:3.24 sh -c 'apk add -q openssl && …'`) | Les certificats **d'index ≥ 1** (intermédiaires) montrent `RSA, 2048 (bit)` ou `EC, (secp384r1)`, **jamais** `EC, (prime256v1)`. Le certificat d'index 0 (le vôtre) n'est pas concerné par la règle. À faire pour `$DOMAIN` **et** `$MOBILE_API_DOMAIN`, après le premier déploiement puis après un renouvellement |

Les contrôles 1, 3 et 4 sont de simples `curl` : ils conviennent au job `verify` de
la CI. Les contrôles 2, 5, 6, 7 et 10 se font plutôt à la main après le premier
déploiement puis après chaque changement de configuration Traefik ; le 9 relève du
monitoring.

### Chaîne de certificats et cryptographie post-quantique (alerte de décembre 2026)

**L'alerte.** Le 3 décembre 2026, l'équipe sécurité de Chrome a annoncé que, **à partir du
15 mars 2027**, Chrome cessera de faire confiance aux **clés d'autorités de certification**
(intermédiaires ou racines) de type **ECDSA P-256** : un site dont la chaîne en contient une
afficherait une page d'avertissement plein écran. Elle intervient après une déclaration de
l'ONCD, de la NSA et de la CISA (2 décembre) sur une découverte cryptographique non détaillée.
La règle vise les clés **des autorités**, pas la clé de votre propre certificat. La version de
Chrome n'est pas précisée dans l'annonce.

**Situation de ce projet, vérifiée dans les sources d'origine (état au 4 décembre 2026) :**

- **Let's Encrypt n'utilise aucune clé d'autorité P-256.** Ses racines et intermédiaires sont
  soit RSA (racine 4096 bits, intermédiaires 2048 bits), soit ECDSA **P-384**
  ([chaînes de confiance](https://letsencrypt.org/certificates/),
  [article du 3 décembre 2026](https://letsencrypt.org/2026/12/03/crypto-algorithms)). La
  chaîne émise dépend du type de clé du certificat demandé : une clé RSA donne une chaîne RSA,
  une clé ECDSA une chaîne ECDSA.
- **Traefik demande par défaut une clé RSA 4096** (`acme.keyType`, valeur par défaut
  `RSA4096`, [documentation Traefik](https://doc.traefik.io/traefik/reference/install-configuration/tls/certificate-resolvers/acme/)) :
  la configuration actuelle ne fixe pas cette option. La chaîne de production est donc
  entièrement RSA, **sans aucune clé P-256 : pas d'impact attendu**. Cette déduction se
  confirme avec le contrôle 10 sur le site déployé.
- **Le certificat de dev (mkcert)** est en RSA 2048 et émis par une autorité locale, qui n'est
  pas dans le magasin public de Chrome : non concerné.

**Si vous passez un jour à une clé ECDSA** (`--certificatesresolvers.letsencrypt.acme.keyType=EC384`
par exemple), préférez **P-384** à P-256 : Let's Encrypt recommande 384 pour ECDSA, et Google
encourage à éloigner aussi la clé du serveur de P-256. Le réglage actuel (RSA 4096) convient ;
l'écrire explicitement dans le compose protégerait seulement d'un changement du défaut dans
une future version de Traefik.

**Échange de clés post-quantique hybride (`X25519MLKEM768`).** Google et Mozilla
recommandent aux opérateurs de sites de l'activer. **Traefik v3.7.17 le propose déjà par
défaut** : l'image est compilée avec Go 1.27.3 (`docker run --rm traefik:v3.7.17 version`) et
aucune option `tls.options` ne vient le restreindre. Vérifié sur le Traefik de dev avec
OpenSSL 3.5 : `Negotiated TLS1.3 group: X25519MLKEM768`. Pour le revérifier (OpenSSL ≥ 3.5
requis, par exemple dans un conteneur `alpine:3.24` avec `apk add openssl`) :

```bash
echo | openssl s_client -connect $DOMAIN:443 -servername $DOMAIN -groups X25519MLKEM768 2>&1 \
  | grep "Negotiated TLS1.3 group"      # attendu : X25519MLKEM768
```

Ce groupe n'est négocié que si le navigateur ou le client le prend aussi en charge.

## Logs

```bash
docker compose logs -f traefik             # dev (conteneur `<projet>-traefik-1`)
docker logs -f traefik                      # prod (container_name explicite)
```

## Troubleshooting

**`ERR_CERT_AUTHORITY_INVALID`** — l'autorité mkcert n'est pas (plus)
installée dans le trust store système :
```bash
mkcert -install
mkcert -CAROOT
```

**404 Not Found** — vérifier que le service cible a bien `traefik.enable=true`
(le provider Docker est en `exposedbydefault=false`, un service sans ce
label n'est jamais routé) et que la `rule` matche l'URL appelée. Logs :
`docker logs -f <container-traefik>`. En prod, un `404` sur `http://` signale
aussi une redirection d'entrypoint absente (contrôle 1).

**Cannot connect to backend** —
```bash
docker compose ps
docker network inspect od-project_app   # réseau dev (créé par Compose, `<projet>_app`, ici clone dans od-project/)
```

**Dashboard inaccessible (port 8180)** —
```bash
lsof -ti:8180
```
Changer le port host dans `docker-compose.yml` si occupé par un autre process.

## Ressources

- [docs/DEPLOYMENT.md](../docs/DEPLOYMENT.md) — déploiement, surveillance en prod
- [Traefik Documentation](https://doc.traefik.io/traefik/)
- [mkcert](https://github.com/FiloSottile/mkcert)

---

# English version

## 🔀 Traefik (reverse proxy)

> For the monorepo's cross-cutting architecture, see [`docs/ARCHITECTURE.md`](../docs/ARCHITECTURE.md).

### Overview

HTTP/HTTPS routing to `web-back` (prefix `/api`) and `web-front` (everything
else), local TLS through mkcert in dev / Let's Encrypt in prod. Routing is done
**through Docker labels** on each service (`providers.docker=true`,
`exposedbydefault=false` — a service is routed only if it explicitly carries
`traefik.enable=true`), not through a centralized static config:
`traefik/dynamic/dynamic.yml` only contains what cannot be expressed as a label
(HTTP→HTTPS redirect, default TLS store) and **is used in dev only** (prod does
not mount it, see below).

```
Browser ──HTTPS──▶ Traefik :80/:443 ──┬─▶ web-back  :3000  (Host && PathPrefix `/api`)
                                       └─▶ web-front :3002  (Host, priority=1 — fallback)
```

`web-back` keeps its `/api` prefix internally (`app.setGlobalPrefix('api')`
on the NestJS side) — **Traefik does not strip it** (no `stripPrefix`
middleware), the route reaches the controller as is.

**`mobile-back` depending on the environment:**

- **Dev**: not behind Traefik, exposed directly on host port `3001`
  (native client, no browser).
- **Prod**: behind Traefik, on a dedicated subdomain (`MOBILE_API_DOMAIN`),
  with Let's Encrypt and the same `security-headers` middleware as the web.

### Files

```
traefik/
├── certificates/        # Local TLS certificates (mkcert), gitignored — dev only
│   ├── fullchain.pem
│   └── privkey.pem
└── dynamic/
    └── dynamic.yml       # HTTP→HTTPS redirect + default TLS store — dev only
```

### Dev configuration (`docker-compose.yml`)

```yaml
traefik:
  image: traefik:v3.7.17
  command:
    - --providers.docker=true
    - --providers.docker.exposedbydefault=false
    - --providers.file.directory=/etc/traefik/dynamic
    - --providers.file.watch=true
    - --entrypoints.web.address=:80
    - --entrypoints.websecure.address=:443
    - --api.insecure=true   # dashboard reachable without auth — DEV ONLY
    - --log.level=DEBUG
  ports:
    - "80:80"
    - "443:443"
    - "127.0.0.1:8180:8080"   # dashboard, local only (never exposed on the network)
  volumes:
    - /var/run/docker.sock:/var/run/docker.sock:ro
    - ./traefik/dynamic:/etc/traefik/dynamic:ro
    - ./traefik/certificates:/certificates:ro
```

Label-based routing (real excerpt, `docker-compose.yml`):

```yaml
web-back:
  labels:
    - "traefik.enable=true"
    - "traefik.http.routers.api.rule=Host(`mondomain.localhost`) && PathPrefix(`/api`)"
    - "traefik.http.routers.api.entrypoints=websecure"
    - "traefik.http.routers.api.tls=true"
    - "traefik.http.services.api.loadbalancer.server.port=3000"

web-front:
  labels:
    - "traefik.enable=true"
    - "traefik.http.routers.web-front.rule=Host(`mondomain.localhost`)"
    - "traefik.http.routers.web-front.entrypoints=websecure"
    - "traefik.http.routers.web-front.tls=true"
    - "traefik.http.routers.web-front.priority=1"   # fallback behind the more specific /api rule
    - "traefik.http.services.web-front.loadbalancer.server.port=3002"
```

#### `dynamic/dynamic.yml` line by line

**Dynamic** configuration file: Traefik reloads it live
(`--providers.file.watch=true`), without a restart. It only defines what the
labels do not cover. Line numbers = those of the file.

```yaml
 1  http:
 2    routers:
 3      http-catchall:
 4        entryPoints:
 5          - web
 6        # Traefik v3: HostRegexp takes a raw Go regex (no more v2
 7        # {name:pattern} syntax) — `^.+$` matches any host, equivalent
 8        # to v2's `{host:.+}`. See doc.traefik.io/traefik/migrate/v2-to-v3-details
 9        rule: "HostRegexp(`^.+$`)"
10        middlewares:
11          - redirect-to-https
12        service: noop@internal
13
14
15    middlewares:
16      redirect-to-https:
17        redirectScheme:
18          scheme: https
19          permanent: true
20
21  tls:
22    certificates:
23      - certFile: /certificates/fullchain.pem
24        keyFile: /certificates/privkey.pem
25
26    stores:
27      default:
28        defaultCertificate:
29          certFile: /certificates/fullchain.pem
30          keyFile: /certificates/privkey.pem
```

| Lines | Role |
|---|---|
| 1 | Root of the **HTTP** configuration (routers, middlewares). The TLS configuration is separate (line 21). |
| 2 | List of **routers**: a router associates a request with a processing. |
| 3 | `http-catchall`: router name, free choice. "catchall" = it catches everything. |
| 4-5 | `entryPoints: web`: applies only to the `web` entry point, which listens on **port 80** (`--entrypoints.web.address=:80`). HTTPS traffic (`websecure` entry point, port 443) is not concerned. |
| 6-8 | Comment: in Traefik v3, `HostRegexp` takes a raw Go regular expression; the v2 `{host:.+}` syntax no longer exists. |
| 9 | `rule`: trigger condition. `^.+$` matches any non-empty host name: any HTTP call, whatever the domain, lands on this router. |
| 10-11 | Before answering, the request goes through the `redirect-to-https` middleware (defined on lines 16-19). |
| 12 | `noop@internal`: "do nothing" service provided by Traefik. A router must point to a service; here the middleware answers before any backend is called, so no backend is contacted. |
| 13-14 | Empty lines. |
| 15 | List of HTTP **middlewares** (same level as `routers`). |
| 16 | `redirect-to-https`: middleware name, referenced on line 11. |
| 17-18 | `redirectScheme: scheme: https`: sends the browser to the same URL over `https://`. |
| 19 | `permanent: true`: **301** redirect (cached by browsers) instead of a 302. |
| 21 | Root of the **TLS** configuration. |
| 22-24 | Declares a certificate and its key (mounted from `traefik/certificates/`, see the compose volume). |
| 26-30 | `stores.default.defaultCertificate`: certificate served by default when the browser matches no known certificate (or sends no server name). Same file pair as lines 23-24: the first declaration publishes the certificate, the second designates it as the default. |

Result: `http://mondomain.localhost/...` → `301` → `https://mondomain.localhost/...`.

### Local TLS certificates (mkcert)

#### Principle

A browser only accepts an HTTPS certificate if it is signed by a certificate
authority (CA) it recognizes. Locally, no public CA can sign
`mondomain.localhost`. **mkcert** therefore creates a **local** CA (specific to your
machine), installs it in the system and browser trust stores, then signs your
certificates with it: the browser shows a valid padlock, with no warning. Traefik then
serves these files (see `dynamic.yml`, lines 21-30).

#### Generate the certificates (once per machine)

```bash
brew install mkcert nss   # macOS — or `apt install mkcert` on Linux
mkcert -install
mkdir -p traefik/certificates
mkcert -cert-file traefik/certificates/fullchain.pem \
  -key-file traefik/certificates/privkey.pem \
  mondomain.localhost "*.mondomain.localhost"
```

- **`mkcert -install`**: creates the local CA (if it does not exist) and adds it to the
  trust store. Asks for the administrator password. Rerun it if the
  `ERR_CERT_AUTHORITY_INVALID` error comes back (see Troubleshooting).
- **`nss`**: needed so that **Firefox** (which has its own store) trusts the CA.
- **Names covered**: `mondomain.localhost` and its subdomains. For another local
  domain name, rerun the command with that name, then restart Traefik.
- **The `.pem` files are not versioned** (`traefik/certificates/` is
  gitignored): each developer generates their own. The local CA's private key never
  leaves your machine (`mkcert -CAROOT` gives its location); do not share it.

#### Validity and renewal

An mkcert certificate is valid for about 2 years and 3 months. On expiry, the
browser shows a certificate error: rerun the `mkcert -cert-file …` command
above (it overwrites both files) then `docker compose restart traefik`. To
read the end date:

```bash
openssl x509 -in traefik/certificates/fullchain.pem -noout -enddate
```

#### Limits

- **Valid only on this machine**: a phone, another machine or a simulator that has
  not installed your local CA will reject the certificate. Mobile tests go through
  `http://localhost:3001` (mobile-back directly), not through Traefik.
- **Does not simulate Let's Encrypt** (issuance, renewal): see the next section
  and "First deployment" below.

### Local DNS configuration

```bash
echo "127.0.0.1 mondomain.localhost" | sudo tee -a /etc/hosts
```

(Windows: edit `C:\Windows\System32\drivers\etc\hosts` as administrator.)

### Access (dev)

| | URL |
|---|---|
| Frontend | https://mondomain.localhost/ |
| API | https://mondomain.localhost/api |
| Swagger | https://mondomain.localhost/api/docs |
| Health | https://mondomain.localhost/api/health |
| Traefik dashboard | http://localhost:8180/dashboard/ (no auth, loopback only — dev only) |

### Production (`docker-compose.prod.yml`)

Differs from dev on several real points. **`traefik/dynamic/dynamic.yml` and
`traefik/certificates/` are not mounted in prod**: certificate, redirect and
headers go through the static config and the labels.

- **Let's Encrypt** through the TLS challenge (not the HTTP challenge):
  ```yaml
  - "--certificatesresolvers.letsencrypt.acme.tlschallenge=true"
  - "--certificatesresolvers.letsencrypt.acme.email=${ACME_EMAIL}"
  - "--certificatesresolvers.letsencrypt.acme.storage=/letsencrypt/acme.json"
  ```
  `acme.json` persists in a named volume `letsencrypt` — to be backed up
  (see [docs/DEPLOYMENT.md](../docs/DEPLOYMENT.md)). Each router carries
  `tls.certresolver=letsencrypt`.
- **No `docker.sock` in Traefik**: it goes through a read-only socket proxy
  (`tecnativa/docker-socket-proxy`, service `socket-proxy`,
  `CONTAINERS=1`), reachable only through the internal `socket` network
  (`--providers.docker.endpoint=tcp://socket-proxy:2375`). Since Traefik is exposed
  to the Internet, mounting the socket directly would give root access to the host if
  compromised; the proxy only lets container discovery through
  (everything else returns 403). Dev keeps the direct mount (local only).
- **Dashboard disabled**: `--api.dashboard=false --api.insecure=false`, and no
  8080/8180 port published.
- **HTTP→HTTPS redirect at the entrypoint level**, not through a router
  in `dynamic.yml`: `--entrypoints.web.http.redirections.entryPoint.to=websecure`
  (+ `...scheme=https`). **It is therefore not the same mechanism as in dev**: a
  local test does not validate this configuration (see "Controls to put in place in production").
- **`DOMAIN`** replaces `mondomain.localhost` in the rules (`Host(`${DOMAIN}`)`);
  `MOBILE_API_DOMAIN` serves the mobile API.
- **`security-headers` middleware** (defined as labels on the **`traefik`** service
  itself, referenced by the three routers via `security-headers@docker`). It must not
  live on an application service: if the service carrying it stops, Traefik can no
  longer find the middleware (`middleware "security-headers@docker" does not exist`) and
  disables the routers that reference it, hence 404 on those routes — behavior verified
  with Traefik v3.7.17. Content: `browserXssFilter`, `contentTypeNosniff`,
  `frameDeny`, HSTS (`stsSeconds=31536000`, `stsIncludeSubdomains`, `stsPreload`),
  `referrerPolicy=strict-origin-when-cross-origin` and `permissionsPolicy`
  (geolocation, microphone, camera, payment disabled). The `sslRedirect` option
  no longer exists in Traefik v3: the redirect is done by the entrypoint. The CSP
  itself is **not** set by Traefik: it is handled by the Next middleware
  (`apps/web-front/middleware.ts`, strict nonce per zone — see
  [apps/web-front/README.md](../apps/web-front/README.md)).
- **Service healthcheck** every 30 s: on the backs' real route (`/api/health`, with the
  Nest globalPrefix) for `web-back` and `mobile-back`
  (`traefik.http.services.web-back.loadbalancer.healthcheck.path=/api/health`), and on `/` (static landing)
  for `web-front`. A service judged *unhealthy* is removed from the load balancer (`503` response).
- **Logs**: `INFO` level + access log (`--accesslog=true`); dev is at `DEBUG`.

#### First deployment: obtaining the certificate (Let's Encrypt)

In prod there is no certificate file to provide: Traefik requests it itself from
Let's Encrypt (ACME protocol) for each domain name carried by a router
(`DOMAIN`, `MOBILE_API_DOMAIN`), stores it in `acme.json` and renews it on its own.

**Prerequisites, to validate before starting:**

1. **DNS**: an `A` record (and `AAAA` if IPv6) for `DOMAIN` **and** for
   `MOBILE_API_DOMAIN`, pointing to the server's public IP. Check:
   `dig +short $DOMAIN`.
2. **Ports 80 and 443 open** from the Internet (server firewall and hosting
   provider's firewall).
3. **`ACME_EMAIL`** set in `.env` (Let's Encrypt contact address,
   notably for expiry alerts).
4. An empty `letsencrypt` volume or one already containing a valid `acme.json` (never
   delete it lightly, see the quotas below).

**How Let's Encrypt verifies the domain (TLS challenge):** Traefik answers a
cryptographic challenge on **port 443** (TLS-ALPN-01) to prove that it controls the
domain name. Consequences:

- issuance is triggered **on the first request / at startup** for each domain
  of the routers, and takes a few seconds to a few minutes;
- **no wildcard certificate** (`*.domain`) with this challenge: one certificate per
  domain name. A wildcard would require the DNS challenge (`dnsChallenge`, with the
  DNS provider), which is not configured here;
- as long as the certificate is not issued (or if issuance fails), Traefik serves its
  **self-signed fallback certificate** (`TRAEFIK DEFAULT CERT`): the browser shows a
  certificate error.

**Renewal:** automatic (Traefik renews about 30 days before
expiry), provided that `acme.json` is kept and that ports 80/443
remain reachable.

**Let's Encrypt quotas:** issuances are limited (per registered domain, and
notably for identical certificates repeated in a short time). A restart loop,
or an `acme.json` lost on every deployment, can block issuance
for several days. The figures change: see the official
[Rate Limits](https://letsencrypt.org/docs/rate-limits/) page.

**Testing without consuming quota (staging server):** for the first attempts,
temporarily add to Traefik's options in `docker-compose.prod.yml`:

```yaml
- "--certificatesresolvers.letsencrypt.acme.caserver=https://acme-staging-v02.api.letsencrypt.org/directory"
```

Staging certificates are **not** recognized by browsers (warning
expected): they only serve to verify that DNS, ports and configuration are right.
Once staging issuance succeeds, **remove the option, delete the staging `acme.json`**
(it contains the test account and certificates) and restart to obtain
the real certificate.

**Check that it worked:**

```bash
docker logs traefik 2>&1 | grep -iE "acme|certificate"     # no ACME error
echo | openssl s_client -connect $DOMAIN:443 -servername $DOMAIN 2>/dev/null \
  | openssl x509 -noout -issuer -enddate                  # Let's Encrypt issuer
```

**If issuance fails:** the usual causes are DNS not yet pointing to the server,
port 443 closed, or a quota reached. The Traefik logs give the exact reason;
the forced re-issuance procedure is in
[docs/DEPLOYMENT.md](../docs/DEPLOYMENT.md) ("Dépannage" / Troubleshooting).

### Controls to put in place in production

To add **once the application is deployed** (today nothing runs them:
`pnpm health-check` (`tools/health-check.ts`) only tests `/api/health*` and `/`). Why: prod and dev do not use the
same configuration for the certificate, the redirect and the dashboard — only a test
against the deployed site validates them. Where to hook them: a script run after each
deployment (next to `pnpm health-check`) and/or a monitoring probe.

> The pipeline's domains are currently placeholders (`mondomain.com`):
> replace them with variables (`$DOMAIN`, `$MOBILE_API_DOMAIN`) at the same time.

| # | Control | Indicative command | Expected result |
|---|---|---|---|
| 1 | HTTP→HTTPS redirect (web **and** mobile) | `curl -s -o /dev/null -w "%{http_code} %{redirect_url}" http://$DOMAIN/` | `301 https://$DOMAIN/` (same on `$MOBILE_API_DOMAIN`). Without this redirect, `http://` returns a Traefik 404 (no router on entry point 80) |
| 2 | Certificate issued by Let's Encrypt, not expired | `echo \| openssl s_client -connect $DOMAIN:443 -servername $DOMAIN 2>/dev/null \| openssl x509 -noout -issuer -enddate` | Let's Encrypt issuer (and **not** `TRAEFIK DEFAULT CERT`, the fallback certificate served when ACME issuance fails); end date more than ~14 days away (automatic renewal ~30 days before) |
| 3 | Security headers present | `curl -sI https://$DOMAIN/` (and `/api/health`, and the mobile domain) | `Strict-Transport-Security` (max-age=31536000, includeSubDomains, preload), `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`; on the front end, a `Content-Security-Policy` (set by Next) |
| 4 | Correct routing | `curl -s -o /dev/null -w "%{http_code}" https://$DOMAIN/api/health` then `/` then `https://$MOBILE_API_DOMAIN/api/health` | `200` on each, and `/api` does go to web-back (not to the front end) |
| 5 | Dashboard and socket proxy unreachable from outside | Scan from an external machine: ports `8080`, `8180`, `2375` | Closed; only `80` and `443` respond |
| 6 | Traefik has no access to the Docker socket | `docker inspect traefik --format '{{json .Mounts}}'` | No mount of `/var/run/docker.sock` (only `socket-proxy` mounts it). From the `socket` network, an endpoint outside `CONTAINERS` (e.g. `/images/json`) must return `403` |
| 7 | Persistent `acme.json` | `docker volume inspect letsencrypt`; after a Traefik restart, the certificate is unchanged and `docker logs traefik` shows no new issuance | Volume present and backed up. Re-issuing on every restart would exhaust the Let's Encrypt quotas |
| 8 | Backends healthy in Traefik's eyes | Probe (Uptime Kuma, see `tools/health-check.ts`) on `https://$DOMAIN/api/health/ready` and `https://$MOBILE_API_DOMAIN/api/health/ready` | `200`. A backend judged *unhealthy* by Traefik's healthcheck returns `503` |
| 9 | Certificate expiry monitored continuously | Expiry alert from the monitoring probe (Uptime Kuma can emit one) | Alert well before the deadline, so as not to rely on automatic renewal alone |
| 10 | No ECDSA P-256 **authority** key in the chain (Chrome deadline of March 15, 2027, see next section) | `echo \| openssl s_client -connect $DOMAIN:443 -servername $DOMAIN -showcerts 2>/dev/null \| grep -E "^ *[0-9]+ s:\|a:PKEY"` (OpenSSL 3.x; macOS's default `openssl`, LibreSSL, does not print these lines: use `docker run --rm alpine:3.24 sh -c 'apk add -q openssl && …'`) | The certificates with **index ≥ 1** (intermediates) show `RSA, 2048 (bit)` or `EC, (secp384r1)`, **never** `EC, (prime256v1)`. The index 0 certificate (yours) is not covered by the rule. Do it for `$DOMAIN` **and** `$MOBILE_API_DOMAIN`, after the first deployment then after a renewal |

Controls 1, 3 and 4 are plain `curl` calls: they suit the CI's `verify` job.
Controls 2, 5, 6, 7 and 10 are better done by hand after the first
deployment then after each Traefik configuration change; 9 is a monitoring matter.

#### Certificate chain and post-quantum cryptography (December 2026 alert)

**The alert.** On December 3, 2026, the Chrome security team announced that, **starting
March 15, 2027**, Chrome will stop trusting **certificate authority keys**
(intermediates or roots) of type **ECDSA P-256**: a site whose chain contains one
would display a full-screen warning page. It follows a statement by the
ONCD, the NSA and CISA (December 2) about an undisclosed cryptographic finding.
The rule targets the keys **of the authorities**, not the key of your own certificate. The
Chrome version is not specified in the announcement.

**This project's situation, verified in the original sources (as of December 4, 2026):**

- **Let's Encrypt uses no P-256 authority key.** Its roots and intermediates are
  either RSA (4096-bit root, 2048-bit intermediates) or ECDSA **P-384**
  ([chains of trust](https://letsencrypt.org/certificates/),
  [December 3, 2026 article](https://letsencrypt.org/2026/12/03/crypto-algorithms)). The issued
  chain depends on the key type of the requested certificate: an RSA key gives an RSA chain,
  an ECDSA key an ECDSA chain.
- **Traefik requests an RSA 4096 key by default** (`acme.keyType`, default value
  `RSA4096`, [Traefik documentation](https://doc.traefik.io/traefik/reference/install-configuration/tls/certificate-resolvers/acme/)):
  the current configuration does not set this option. The production chain is therefore
  entirely RSA, **with no P-256 key: no impact expected**. This deduction is
  confirmed by control 10 on the deployed site.
- **The dev certificate (mkcert)** is RSA 2048 and issued by a local authority, which is
  not in Chrome's public store: not concerned.

**If you ever switch to an ECDSA key** (`--certificatesresolvers.letsencrypt.acme.keyType=EC384`
for example), prefer **P-384** over P-256: Let's Encrypt recommends 384 for ECDSA, and Google
encourages moving the server key away from P-256 too. The current setting (RSA 4096) is fine;
writing it explicitly in the compose would only protect against a change of the default in
a future Traefik version.

**Hybrid post-quantum key exchange (`X25519MLKEM768`).** Google and Mozilla
recommend that site operators enable it. **Traefik v3.7.17 already offers it by
default**: the image is built with Go 1.27.3 (`docker run --rm traefik:v3.7.17 version`) and
no `tls.options` setting restricts it. Verified on the dev Traefik with
OpenSSL 3.5: `Negotiated TLS1.3 group: X25519MLKEM768`. To recheck (OpenSSL ≥ 3.5
required, for example in an `alpine:3.24` container with `apk add openssl`):

```bash
echo | openssl s_client -connect $DOMAIN:443 -servername $DOMAIN -groups X25519MLKEM768 2>&1 \
  | grep "Negotiated TLS1.3 group"      # expected: X25519MLKEM768
```

This group is only negotiated if the browser or client supports it too.

### Logs

```bash
docker compose logs -f traefik             # dev (container `<project>-traefik-1`)
docker logs -f traefik                      # prod (explicit container_name)
```

### Troubleshooting

**`ERR_CERT_AUTHORITY_INVALID`** — the mkcert authority is not (or no longer)
installed in the system trust store:
```bash
mkcert -install
mkcert -CAROOT
```

**404 Not Found** — check that the target service does have `traefik.enable=true`
(the Docker provider is in `exposedbydefault=false`, a service without this
label is never routed) and that the `rule` matches the URL called. Logs:
`docker logs -f <traefik-container>`. In prod, a `404` on `http://` also signals
a missing entrypoint redirect (control 1).

**Cannot connect to backend** —
```bash
docker compose ps
docker network inspect od-project_app   # dev network (created by Compose, `<project>_app`, here cloned into od-project/)
```

**Dashboard unreachable (port 8180)** —
```bash
lsof -ti:8180
```
Change the host port in `docker-compose.yml` if another process occupies it.

### Resources

- [docs/DEPLOYMENT.md](../docs/DEPLOYMENT.md) — deployment, production monitoring
- [Traefik Documentation](https://doc.traefik.io/traefik/)
- [mkcert](https://github.com/FiloSottile/mkcert)
