# 🛠️ Scripts du serveur

> 🇬🇧 [English version below](#english-version)

Ce dossier ne contient que les scripts qui **doivent** rester en shell : ils tournent
sur le serveur de production, qui n'a que Docker (ni Node ni pnpm), lancés à la main,
par cron, ou envoyés par SSH (`deploy-tag.sh`). Tout autre outil du dépôt
(démarrage de la stack de dev, lanceurs E2E, contrôles de la CI, audit, sondes) est
écrit en TypeScript dans [`tools/`](../tools/README.md) : en ajouter un nouveau là-bas,
pas ici.

Noms de conteneurs Docker : `web-back`, `web-front` et `mobile-back` (profile
`mobile`, opt-in) ont un `container_name` explicite. Les autres suivent la
convention Compose `<projet>-<service>-1`, où `<projet>` est le nom du dossier du
clone (ex. `od-project-db-1`) : les scripts passent donc par
`docker compose exec <service>`, jamais par un nom de conteneur.

## Production et maintenance

Ces scripts tournent sur le serveur de déploiement (`/opt/od-project`),
pas en dev.

### deploy-tag.sh 🚀

Bascule la production sur les images d'un commit, pour un déploiement comme pour un
retour arrière. Il n'est pas copié sur le serveur : on le lui envoie par SSH, depuis un
poste ou un workflow :

```bash
ssh root@<IP> 'sh -s -- <tag court du commit>' < scripts/deploy-tag.sh
```

Il refuse un tag qui n'est pas un hash de commit, tire les images de ce tag, écrit
`IMAGE_TAG` dans le `.env` du serveur, relance les conteneurs et supprime les images de
plus d'une semaine. Il ne lance pas les migrations (cf. `docs/DEPLOYMENT.md`).

### rotate-jwt-web.sh / rotate-jwt-mobile.sh 🔐

Rotation des secrets JWT, indépendamment pour chaque back :
- `rotate-jwt-web.sh` : `JWT_SECRET` + `COOKIE_SECRET` (web-back)
- `rotate-jwt-mobile.sh` : `MOBILE_JWT_SECRET` (mobile-back — pas de cookies,
  secret distinct de `JWT_SECRET` par design, cf. `docker-compose.prod.yml`)

```bash
/opt/od-project/scripts/rotate-jwt-web.sh
/opt/od-project/scripts/rotate-jwt-mobile.sh
```

Installation sur le serveur (une fois, et après chaque modification de ces scripts) :
les deux scripts et leur logique commune `lib/rotate-secret.sh`, dans le dossier de
déploiement. Prérequis : `openssl` (présent sur les distributions courantes).

```bash
ssh root@<IP> mkdir -p /opt/od-project/scripts/lib
scp scripts/rotate-jwt-web.sh scripts/rotate-jwt-mobile.sh root@<IP>:/opt/od-project/scripts/
scp scripts/lib/rotate-secret.sh root@<IP>:/opt/od-project/scripts/lib/
```

Déroulé, depuis n'importe quel dossier (le script se place dans le dossier parent de
`scripts/`) :
1. vérifie que chaque variable à remplacer existe dans le `.env`, sinon s'arrête sans
   rien modifier ;
2. sauvegarde le `.env` (`.env.backup-web-<date>` ou `.env.backup-mobile-<date>`,
   droits `600`). Cette sauvegarde contient **tous** les secrets de l'ancien `.env` :
   le script le rappelle à la fin, la supprimer dès que la rotation est vérifiée ;
3. remplace chaque secret par 64 caractères hexadécimaux (`openssl rand -hex 32`) ;
4. **recrée** le conteneur (`up -d --no-deps --force-recreate --wait`) : un simple
   `restart` garderait l'ancien secret en mémoire. Le back concerné est coupé quelques
   secondes, les autres services ne sont pas touchés ;
5. si le back ne repasse pas en bonne santé, remet l'ancien `.env`, recrée le
   conteneur avec les anciens secrets et sort en erreur (visible dans le journal du
   cron) ;
6. garde les 3 dernières sauvegardes de ce script et supprime les plus anciennes.

⚠️ Déconnecte tous les utilisateurs du back concerné. Les secrets ne sont jamais
affichés.

**Fréquence recommandée** : tous les 90 jours, décalé entre web et mobile.
Exemple de cron (le 1er de chaque trimestre à 3 h pour le web, le 2 pour le mobile) :

```bash
0 3 1 */3 * /opt/od-project/scripts/rotate-jwt-web.sh >> /var/log/secret-rotation.log 2>&1
0 3 2 */3 * /opt/od-project/scripts/rotate-jwt-mobile.sh >> /var/log/secret-rotation.log 2>&1
```

### Autres secrets (pas de script)

- **`ENCRYPTION_KEY`** : procédure dédiée, sans coupure, outillée par `pnpm reencrypt` :
  [packages/reencryption/README.md](../packages/reencryption/README.md).
- **`BLIND_INDEX_KEY`** : ne jamais la changer en routine (tous les index de
  recherche seraient à recalculer, les comptes deviendraient introuvables).
- **Mot de passe de la base de données** (tous les 90 à 180 jours, coupure d'environ
  30 s) :
  1. changer le mot de passe du rôle chez l'hébergeur de la base, ou avec
     `ALTER ROLE <role> PASSWORD '<nouveau>'` ;
  2. mettre à jour dans le `.env` du serveur la variable du rôle changé :
     `DATABASE_URL` (rôle de migration) ou `DATABASE_RUNTIME_URL` (rôle restreint
     `app_runtime` des apps, distinct, avec son propre mot de passe) ;
  3. redémarrer : `docker compose -f docker-compose.prod.yml up -d` (un simple
     `restart` ne relit pas le `.env`).

### check-disk-space.sh 💾
Vérifie l'utilisation disque (alerte si > 80%), liste les plus gros
consommateurs et les images Docker inutilisées, propose un nettoyage Docker
interactif (`docker system prune -af`, **sans** `--volumes` : les volumes de
production, certificats Let's Encrypt, base et Uptime Kuma, ne partent jamais).

```bash
./scripts/check-disk-space.sh
```

### monitor-logs.sh 📊
Monitoring des logs Docker : taille/lignes par conteneur, config de rotation
(`/etc/docker/daemon.json`), top 5 des plus gros logs, recommandations.

```bash
./scripts/monitor-logs.sh
```

---

## Troubleshooting

### Script échoue : permission denied

```bash
chmod +x scripts/*.sh scripts/lib/*.sh
```

---

# English version

## 🛠️ Server scripts

This folder only holds the scripts that **must** stay in shell: they run on the
production server, which only has Docker (no Node, no pnpm), started by hand, by cron,
or sent over SSH (`deploy-tag.sh`). Every other repository tool (starting the dev
stack, E2E launchers, CI checks, audit, probes) is written in TypeScript in
[`tools/`](../tools/README.md): add new ones there, not here.

Docker container names: `web-back`, `web-front` and `mobile-back` (profile
`mobile`, opt-in) have an explicit `container_name`. The others follow the
Compose convention `<project>-<service>-1`, where `<project>` is the clone's
folder name (e.g. `od-project-db-1`): the scripts therefore use
`docker compose exec <service>`, never a container name.

### Production and maintenance

These scripts run on the deployment server (`/opt/od-project`),
not in dev.

#### deploy-tag.sh 🚀

Switches production to the images of a commit, for a deployment as well as a rollback.
It is not copied to the server: it is sent over SSH, from a machine or a workflow:

```bash
ssh root@<IP> 'sh -s -- <short commit tag>' < scripts/deploy-tag.sh
```

It rejects a tag that is not a commit hash, pulls that tag's images, writes
`IMAGE_TAG` to the server's `.env`, restarts the containers and removes images older
than a week. It does not run the migrations (see `docs/DEPLOYMENT.md`).

#### rotate-jwt-web.sh / rotate-jwt-mobile.sh 🔐

Rotation of the JWT secrets, independently for each back end:
- `rotate-jwt-web.sh`: `JWT_SECRET` + `COOKIE_SECRET` (web-back)
- `rotate-jwt-mobile.sh`: `MOBILE_JWT_SECRET` (mobile-back — no cookies,
  secret distinct from `JWT_SECRET` by design, see `docker-compose.prod.yml`)

```bash
/opt/od-project/scripts/rotate-jwt-web.sh
/opt/od-project/scripts/rotate-jwt-mobile.sh
```

Installation on the server (once, and after each change to these scripts): both
scripts and their shared logic `lib/rotate-secret.sh`, in the deployment folder.
Prerequisite: `openssl` (present on common distributions).

```bash
ssh root@<IP> mkdir -p /opt/od-project/scripts/lib
scp scripts/rotate-jwt-web.sh scripts/rotate-jwt-mobile.sh root@<IP>:/opt/od-project/scripts/
scp scripts/lib/rotate-secret.sh root@<IP>:/opt/od-project/scripts/lib/
```

Steps, from any folder (the script moves to the parent folder of `scripts/`):
1. checks that each variable to replace exists in the `.env`, otherwise stops
   without changing anything;
2. backs up the `.env` (`.env.backup-web-<date>` or `.env.backup-mobile-<date>`,
   permissions `600`). This backup holds **all** the secrets of the old `.env`: the
   script reminds you at the end, delete it as soon as the rotation is checked;
3. replaces each secret with 64 hexadecimal characters (`openssl rand -hex 32`);
4. **recreates** the container (`up -d --no-deps --force-recreate --wait`): a plain
   `restart` would keep the old secret in memory. The back end concerned is down for a
   few seconds, other services are not touched;
5. if the back end does not become healthy again, restores the old `.env`, recreates
   the container with the old secrets and exits with an error (visible in the cron
   log);
6. keeps the last 3 backups of this script and deletes older ones.

⚠️ Logs out all users of the back end concerned. Secrets are never displayed.

**Recommended frequency**: every 90 days, staggered between web and mobile.
Example cron (the 1st of each quarter at 3 a.m. for web, the 2nd for mobile):

```bash
0 3 1 */3 * /opt/od-project/scripts/rotate-jwt-web.sh >> /var/log/secret-rotation.log 2>&1
0 3 2 */3 * /opt/od-project/scripts/rotate-jwt-mobile.sh >> /var/log/secret-rotation.log 2>&1
```

#### Other secrets (no script)

- **`ENCRYPTION_KEY`**: dedicated procedure, with no downtime, supported by `pnpm reencrypt`:
  [packages/reencryption/README.md](../packages/reencryption/README.md).
- **`BLIND_INDEX_KEY`**: never change it as a routine (all the search
  indexes would have to be recomputed, accounts would become unfindable).
- **Database password** (every 90 to 180 days, about 30 s of downtime):
  1. change the role's password at the database host, or with
     `ALTER ROLE <role> PASSWORD '<new>'`;
  2. update in the server's `.env` the variable of the changed role:
     `DATABASE_URL` (migration role) or `DATABASE_RUNTIME_URL` (the apps'
     restricted `app_runtime` role, distinct, with its own password);
  3. restart: `docker compose -f docker-compose.prod.yml up -d` (a plain
     `restart` does not re-read the `.env`).

#### check-disk-space.sh 💾
Checks disk usage (alerts above 80%), lists the biggest consumers
and unused Docker images, offers an interactive Docker cleanup (`docker system prune
-af`, **without** `--volumes`: production volumes, Let's Encrypt certificates, database
and Uptime Kuma, never go).

```bash
./scripts/check-disk-space.sh
```

#### monitor-logs.sh 📊
Docker log monitoring: size/lines per container, rotation config
(`/etc/docker/daemon.json`), top 5 biggest logs, recommendations.

```bash
./scripts/monitor-logs.sh
```

---

### Troubleshooting

#### Script fails: permission denied

```bash
chmod +x scripts/*.sh scripts/lib/*.sh
```
