#!/bin/bash
# Rotation du secret MOBILE_JWT_SECRET du mobile-back (production). Pas de
# COOKIE_SECRET : auth Bearer-only. MOBILE_JWT_SECRET est distinct de
# JWT_SECRET (web-back) : docker-compose.prod.yml le passe au conteneur
# mobile-back sous le nom JWT_SECRET.
# Usage : /opt/od-project/scripts/rotate-jwt-mobile.sh, depuis n'importe
# quel dossier (cron compris) : le script se place dans le dossier de
# déploiement, parent de scripts/.
# Pour le web-back : rotate-jwt-web.sh.
# Logique commune (sauvegarde, recréation, restauration) : lib/rotate-secret.sh.

set -euo pipefail
umask 077

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib/rotate-secret.sh
source "$SCRIPT_DIR/lib/rotate-secret.sh"
cd "$SCRIPT_DIR/.."

echo "🔄 Rotation du secret MOBILE_JWT_SECRET (mobile-back)"
echo "📅 Date: $(date)"
echo ""

rotate_secrets mobile-back mobile MOBILE_JWT_SECRET

echo ""
echo "✅ Rotation terminée : mobile-back tourne avec le nouveau secret."
echo "⚠️  Tous les utilisateurs mobiles sont déconnectés : le prochain appel API"
echo "    renvoie 401, l'app les ramène à l'écran de connexion."
