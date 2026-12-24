# 🏥 Monitoring

> 🇬🇧 [English version below](#english-version)

## Description

Ce dossier contient les outils de monitoring pour surveiller l'application en production.

## Uptime Kuma

**Uptime Kuma** est une solution de monitoring auto-hébergée, gratuite et open-source avec une interface web moderne.

### Fonctionnalités

- ✅ Monitoring HTTP/HTTPS
- ✅ Interface UI intuitive
- ✅ Alertes (Email, Slack, Discord, Telegram, Webhook)
- ✅ Status page publique (optionnel)
- ✅ Graphiques et historique
- ✅ Monitoring SSL/TLS
- ✅ Multi-utilisateurs

### Installation

Sur le serveur, depuis le dossier `monitoring/` :

```bash
docker compose -f docker-compose.monitoring.yml up -d
```

Le port est lié à `127.0.0.1` : l'interface n'est joignable que depuis le serveur.
Depuis votre poste, ouvrez un tunnel SSH (il reste ouvert tant que la commande tourne,
`Ctrl+C` pour le fermer) :

```bash
ssh -N -L 3011:127.0.0.1:3001 root@<IP>
```

puis ouvrez `http://localhost:3011`. Le port local est 3011 et non 3001 parce que le
mobile-back de dev occupe déjà 3001 sur le poste ; n'importe quel port libre convient.

⚠️ **Ne jamais publier le port sur toutes les interfaces** (`3001:3001`) : un port
publié par Docker contourne le pare-feu UFW (Docker écrit ses propres règles
iptables), et l'interface serait ouverte à tout Internet, en HTTP clair.

### Configuration initiale

1. **Première connexion, juste après le premier `up`** : au premier démarrage,
   Uptime Kuma laisse quiconque ouvre la page choisir la base de données
   (`/setup-database` : prendre SQLite, intégrée) puis créer le compte
   administrateur. Faire ces deux étapes tout de suite, par le tunnel, avec un mot de
   passe long et unique.
2. **Ajoutez des moniteurs** :

#### Monitor 1 : API Health Check
- Type : HTTP(s)
- URL : `https://mondomain.com/api/health`
- Heartbeat Interval : 60 secondes
- Retries : 3
- Expected Status Code : 200

#### Monitor 2 : API Ready (Database)
- Type : HTTP(s)
- URL : `https://mondomain.com/api/health/ready`
- Heartbeat Interval : 120 secondes
- Retries : 3
- Expected Status Code : 200

#### Monitor 3 : Front-End
- Type : HTTP(s)
- URL : `https://mondomain.com/`
- Heartbeat Interval : 60 secondes
- Expected Keywords : `<title>` (vérifie que le HTML est servi)

#### Monitor 4 : SSL Certificate
- Type : HTTP(s)
- URL : `https://mondomain.com`
- Vérification automatique de l'expiration du certificat
- Alerte à 7 jours avant expiration

#### Monitor 5 : API mobile (quand mobile-back est déployé)
- Type : HTTP(s)
- URL : `https://mobile-api.mondomain.com/api/health/ready`
- Heartbeat Interval : 120 secondes
- Retries : 3
- Expected Status Code : 200

3. **Configurez les notifications** :
   - Paramètres → Notifications
   - Ajoutez Email, Slack, Discord, etc.
   - Liez les notifications aux moniteurs critiques

### Alertes recommandées

| Monitor | Alerte si | Gravité | Action |
|---------|-----------|---------|--------|
| API Health | Down pendant > 2 min | 🔴 Critique | Vérifier logs, redémarrer |
| API Ready (DB) | Down pendant > 2 min | 🔴 Critique | Vérifier PostgreSQL |
| Front-End | Down pendant > 2 min | 🔴 Critique | Vérifier web-front/Traefik |
| SSL Certificate | Expire dans < 7 jours | 🟡 Warning | Vérifier Let's Encrypt |

### Sécurité

L'accès normal est le tunnel SSH ci-dessus : le port n'écoute que sur `127.0.0.1`.
Le conteneur tourne sans capacité Linux superflue (seulement celles du script de
démarrage de l'image et `NET_RAW` pour les sondes ping), sans élévation de privilèges,
avec une mémoire et des journaux plafonnés.

Alternatives, si le tunnel ne convient pas :
- **Traefik + authentification** : exposer Uptime Kuma derrière Traefik (HTTPS) avec
  une authentification en plus de la sienne. Le port du compose reste en `127.0.0.1`.
- **VPN** (WireGuard, Tailscale) : interface joignable seulement sur le réseau privé.

### Angle mort : surveiller aussi de l'extérieur

Uptime Kuma tourne sur le serveur qu'il surveille : si le serveur tombe (panne, disque
plein, réseau), Uptime Kuma tombe avec lui et **aucune alerte ne part**. Ajouter au
moins une sonde externe gratuite (UptimeRobot, Healthchecks.io, cf. « Alternatives »)
sur `https://mondomain.com/api/health`, avec une alerte par email.

### Maintenance

```bash
# Voir les logs
docker logs -f uptime-kuma

# Redémarrer
docker restart uptime-kuma

# Sauvegarde : conteneur ARRÊTÉ (la base SQLite copiée en cours d'écriture
# peut être incohérente)
docker stop uptime-kuma
docker cp uptime-kuma:/app/data ./backup-uptime-kuma-$(date +%Y%m%d)
docker start uptime-kuma

# Restauration : conteneur arrêté ; le « /. » copie le CONTENU du dossier de
# sauvegarde dans /app/data (sans lui, il serait copié dans un sous-dossier)
docker stop uptime-kuma
docker cp ./backup-uptime-kuma-AAAAMMJJ/. uptime-kuma:/app/data/
docker start uptime-kuma

# Mise à jour (depuis le dossier monitoring/)
docker compose -f docker-compose.monitoring.yml pull
docker compose -f docker-compose.monitoring.yml up -d
```

## Alternatives

### UptimeRobot (SaaS)

**Gratuit**, ne nécessite pas d'installation :
- https://uptimerobot.com
- 50 moniteurs gratuits
- Vérifie toutes les 5 minutes
- Alertes par email/SMS/Slack

### BetterUptime

Interface moderne, status page incluse :
- https://betteruptime.com
- Plan gratuit disponible

### Prometheus + Grafana

Pour monitoring avancé avec métriques :
- Plus complexe à installer
- Overkill pour une petite application
- À considérer si > 10 services à monitorer

## Documentation

- **Guide de déploiement** : [docs/DEPLOYMENT.md](../docs/DEPLOYMENT.md) (déploiement, santé, surveillance)
- **Uptime Kuma Docs** : https://github.com/louislam/uptime-kuma/wiki

---

# English version

## 🏥 Monitoring

### Description

This folder contains the monitoring tools used to watch the application in production.

### Uptime Kuma

**Uptime Kuma** is a self-hosted, free and open-source monitoring solution with a modern web interface.

#### Features

- ✅ HTTP/HTTPS monitoring
- ✅ Intuitive UI
- ✅ Alerts (Email, Slack, Discord, Telegram, Webhook)
- ✅ Public status page (optional)
- ✅ Charts and history
- ✅ SSL/TLS monitoring
- ✅ Multi-user

#### Installation

On the server, from the `monitoring/` folder:

```bash
docker compose -f docker-compose.monitoring.yml up -d
```

The port is bound to `127.0.0.1`: the interface is only reachable from the server.
From your machine, open an SSH tunnel (it stays open while the command runs, `Ctrl+C`
to close it):

```bash
ssh -N -L 3011:127.0.0.1:3001 root@<IP>
```

then open `http://localhost:3011`. The local port is 3011 rather than 3001 because the
dev mobile-back already uses 3001 on the workstation; any free port works.

⚠️ **Never publish the port on all interfaces** (`3001:3001`): a port published by
Docker bypasses the UFW firewall (Docker writes its own iptables rules), and the
interface would be open to the whole Internet, over plain HTTP.

#### Initial configuration

1. **First login, right after the first `up`**: on first start, Uptime Kuma lets
   anyone who opens the page choose the database (`/setup-database`: pick SQLite,
   embedded) then create the admin account. Do both steps immediately, through the
   tunnel, with a long and unique password.
2. **Add monitors**:

##### Monitor 1: API Health Check
- Type: HTTP(s)
- URL: `https://mydomain.com/api/health`
- Heartbeat Interval: 60 seconds
- Retries: 3
- Expected Status Code: 200

##### Monitor 2: API Ready (Database)
- Type: HTTP(s)
- URL: `https://mydomain.com/api/health/ready`
- Heartbeat Interval: 120 seconds
- Retries: 3
- Expected Status Code: 200

##### Monitor 3: Front-End
- Type: HTTP(s)
- URL: `https://mydomain.com/`
- Heartbeat Interval: 60 seconds
- Expected Keywords: `<title>` (checks that HTML is served)

##### Monitor 4: SSL Certificate
- Type: HTTP(s)
- URL: `https://mydomain.com`
- Automatic certificate expiry check
- Alert 7 days before expiry

##### Monitor 5: mobile API (once mobile-back is deployed)
- Type: HTTP(s)
- URL: `https://mobile-api.mydomain.com/api/health/ready`
- Heartbeat Interval: 120 seconds
- Retries: 3
- Expected Status Code: 200

3. **Configure notifications**:
   - Settings → Notifications
   - Add Email, Slack, Discord, etc.
   - Link the notifications to the critical monitors

#### Recommended alerts

| Monitor | Alert if | Severity | Action |
|---------|----------|----------|--------|
| API Health | Down for > 2 min | 🔴 Critical | Check logs, restart |
| API Ready (DB) | Down for > 2 min | 🔴 Critical | Check PostgreSQL |
| Front-End | Down for > 2 min | 🔴 Critical | Check web-front/Traefik |
| SSL Certificate | Expires in < 7 days | 🟡 Warning | Check Let's Encrypt |

#### Security

Normal access is the SSH tunnel above: the port only listens on `127.0.0.1`. The
container runs without unneeded Linux capabilities (only those of the image's startup
script and `NET_RAW` for ping probes), without privilege escalation, with capped
memory and logs.

Alternatives, if the tunnel does not suit:
- **Traefik + authentication**: expose Uptime Kuma behind Traefik (HTTPS) with an
  authentication layer on top of its own. The compose port stays on `127.0.0.1`.
- **VPN** (WireGuard, Tailscale): interface reachable only on the private network.

#### Blind spot: also monitor from outside

Uptime Kuma runs on the server it monitors: if the server goes down (outage, full
disk, network), Uptime Kuma goes down with it and **no alert is sent**. Add at least
one free external probe (UptimeRobot, Healthchecks.io, see "Alternatives") on
`https://mydomain.com/api/health`, with an email alert.

#### Maintenance

```bash
# View the logs
docker logs -f uptime-kuma

# Restart
docker restart uptime-kuma

# Backup: container STOPPED (a SQLite database copied while being written
# can be inconsistent)
docker stop uptime-kuma
docker cp uptime-kuma:/app/data ./backup-uptime-kuma-$(date +%Y%m%d)
docker start uptime-kuma

# Restore: container stopped; the "/." copies the CONTENT of the backup
# folder into /app/data (without it, it would be copied into a subfolder)
docker stop uptime-kuma
docker cp ./backup-uptime-kuma-YYYYMMDD/. uptime-kuma:/app/data/
docker start uptime-kuma

# Update (from the monitoring/ folder)
docker compose -f docker-compose.monitoring.yml pull
docker compose -f docker-compose.monitoring.yml up -d
```

### Alternatives

#### UptimeRobot (SaaS)

**Free**, no installation required:
- https://uptimerobot.com
- 50 free monitors
- Checks every 5 minutes
- Email/SMS/Slack alerts

#### BetterUptime

Modern interface, status page included:
- https://betteruptime.com
- Free plan available

#### Prometheus + Grafana

For advanced monitoring with metrics:
- More complex to set up
- Overkill for a small application
- Worth considering if > 10 services to monitor

### Documentation

- **Deployment guide**: [docs/DEPLOYMENT.md](../docs/DEPLOYMENT.md) (deployment, health, monitoring)
- **Uptime Kuma Docs**: https://github.com/louislam/uptime-kuma/wiki
