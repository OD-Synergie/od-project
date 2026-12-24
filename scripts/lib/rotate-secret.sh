#!/bin/bash
# Rotation de secrets dans le .env de production : logique commune à
# rotate-jwt-web.sh et rotate-jwt-mobile.sh, à copier sur le serveur avec eux
# (scripts/lib/ à côté des deux scripts, cf. scripts/README.md).
#
# Sourcé par l'appelant, qui active `set -euo pipefail` et `umask 077` et se
# place dans le dossier de déploiement (celui de docker-compose.prod.yml).

ROTATE_COMPOSE_FILE=docker-compose.prod.yml
ROTATE_BACKUPS_KEPT=3

rotate_die() {
  echo "❌ Erreur: $*" >&2
  exit 1
}

# Recrée le conteneur : il relit le .env (un simple `restart` garderait
# l'environnement d'origine, donc l'ancien secret). --no-deps : les autres
# services ne sont pas touchés ; --wait : échoue si la sonde de santé ne passe
# pas au vert.
rotate_recreate() {
  docker compose -f "$ROTATE_COMPOSE_FILE" up -d --no-deps --force-recreate --wait "$1"
}

# Réécrit le .env en place (cat >) : son propriétaire et ses droits ne changent pas.
rotate_set_var() {
  local var="$1" value="$2" tmp
  tmp=$(mktemp .env.rotate.XXXXXX)
  sed "s/^${var}=.*/${var}=${value}/" .env > "$tmp"
  cat "$tmp" > .env
  rm -f "$tmp"
}

# rotate_secrets <service> <nom-court> <VAR> [<VAR>...]
# Remplace chaque VAR du .env par 64 caractères hexadécimaux aléatoires,
# recrée <service> et attend qu'il soit sain. En cas d'échec, remet l'ancien
# .env en place, recrée le service avec les anciens secrets et sort en erreur.
# Sauvegarde : .env.backup-<nom-court>-<date>, droits 600, les
# ROTATE_BACKUPS_KEPT plus récentes conservées.
rotate_secrets() {
  local service="$1" name="$2" var backup old
  shift 2

  [ -f "$ROTATE_COMPOSE_FILE" ] || rotate_die "$ROTATE_COMPOSE_FILE introuvable dans $(pwd)"
  [ -f .env ] || rotate_die ".env introuvable dans $(pwd)"
  command -v openssl > /dev/null || rotate_die "openssl introuvable (apt install openssl)"
  for var in "$@"; do
    grep -q "^${var}=" .env || rotate_die "$var absente du .env : rien n'a été modifié"
  done

  backup=".env.backup-${name}-$(date +%Y%m%d-%H%M%S)"
  cp .env "$backup"
  chmod 600 "$backup"
  echo "✅ Sauvegarde créée : $backup (droits 600)"

  echo "🔑 Génération des nouveaux secrets..."
  for var in "$@"; do
    rotate_set_var "$var" "$(openssl rand -hex 32)"
  done

  echo "🔄 Recréation de $service avec les nouveaux secrets..."
  if ! rotate_recreate "$service"; then
    echo "❌ $service ne démarre pas avec les nouveaux secrets : restauration de $backup" >&2
    cat "$backup" > .env
    if ! rotate_recreate "$service"; then
      echo "⚠️  $service ne redémarre pas non plus avec les anciens secrets : intervention manuelle nécessaire" >&2
    fi
    exit 1
  fi

  # Purge des anciennes sauvegardes de CE script (noms sans espace).
  ls -1t .env.backup-"${name}"-* | tail -n +$((ROTATE_BACKUPS_KEPT + 1)) | while read -r old; do
    rm -f -- "$old"
  done
  echo "⚠️  $backup contient TOUS les secrets de l'ancien .env : le supprimer"
  echo "   (rm -- $backup) dès que la rotation est vérifiée."
}
