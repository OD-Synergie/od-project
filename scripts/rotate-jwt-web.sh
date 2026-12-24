#!/bin/bash
# Rotation des secrets JWT_SECRET et COOKIE_SECRET du web-back (production).
# Usage : /opt/od-project/scripts/rotate-jwt-web.sh, depuis n'importe quel
# dossier (cron compris) : le script se place dans le dossier de déploiement,
# parent de scripts/.
# Pour le mobile-back : rotate-jwt-mobile.sh (JWT seulement, pas de cookies).
# Logique commune (sauvegarde, recréation, restauration) : lib/rotate-secret.sh.

set -euo pipefail
umask 077

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib/rotate-secret.sh
source "$SCRIPT_DIR/lib/rotate-secret.sh"
cd "$SCRIPT_DIR/.."

echo "🔄 Rotation des secrets JWT_SECRET et COOKIE_SECRET (web-back)"
echo "📅 Date: $(date)"
echo ""

rotate_secrets web-back web JWT_SECRET COOKIE_SECRET

echo ""
echo "✅ Rotation terminée : web-back tourne avec les nouveaux secrets."
echo "⚠️  Tous les utilisateurs web sont déconnectés et devront se reconnecter."
