#!/bin/sh
# Bascule la production sur les images d'un commit : déploiement ET retour arrière.
#
# Envoyé au serveur par SSH depuis un poste ou un workflow (rien à installer sur
# le serveur) :
#   ssh <user>@<ip> 'sh -s -- <tag>' < scripts/deploy-tag.sh
#
# <tag> = tag court du commit, sous lequel chaque image est poussée
# (cf. docs/DEPLOYMENT.md §4). Le tag est écrit dans le `.env` du serveur
# (`IMAGE_TAG`, lu par docker-compose.prod.yml) : un `up` ou une migration
# lancés plus tard à la main reprennent la version déployée, pas `latest`.
#
# Ne lance PAS les migrations : cf. docs/DEPLOYMENT.md (« Déploiements suivants »).
set -eu

DEPLOY_DIR=/opt/od-project
COMPOSE="docker compose -f docker-compose.prod.yml"

TAG="${1:-}"
case "$TAG" in
  '' | *[!0-9a-f]*)
    echo "ERREUR: tag invalide « $TAG » (attendu : hash de commit en hexadécimal minuscule)." >&2
    exit 1
    ;;
esac
if [ "${#TAG}" -lt 7 ] || [ "${#TAG}" -gt 40 ]; then
  echo "ERREUR: tag invalide « $TAG » (7 à 40 caractères)." >&2
  exit 1
fi

cd "$DEPLOY_DIR"

# Tirer les images AVANT de toucher au .env : un tag absent du registre laisse
# la version en place intacte. La variable d'environnement prime sur le .env.
IMAGE_TAG="$TAG" $COMPOSE pull

if grep -q '^IMAGE_TAG=' .env; then
  sed -i "s/^IMAGE_TAG=.*/IMAGE_TAG=$TAG/" .env
else
  printf '\nIMAGE_TAG=%s\n' "$TAG" >> .env
fi

$COMPOSE up -d
echo "Production sur le tag $TAG."

# Garde les images de la dernière semaine sur le serveur : un retour arrière
# récent n'a rien à retélécharger.
docker image prune -af --filter until=168h
