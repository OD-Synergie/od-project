#!/bin/bash
# Script de vérification de l'espace disque
# Usage: ./check-disk-space.sh

set -e

THRESHOLD=80
PARTITION="/"

echo "💾 Vérification de l'espace disque"
echo "=================================="
echo ""

# Récupérer l'utilisation actuelle
CURRENT=$(df $PARTITION | tail -1 | awk '{print $5}' | sed 's/%//')
AVAILABLE=$(df -h $PARTITION | tail -1 | awk '{print $4}')

echo "📊 Partition: $PARTITION"
echo "   Utilisé: ${CURRENT}%"
echo "   Disponible: $AVAILABLE"
echo ""

if [ $CURRENT -gt $THRESHOLD ]; then
  echo "⚠️  ALERTE: Espace disque critique (${CURRENT}% > ${THRESHOLD}%)"
  echo ""

  # Afficher les plus gros consommateurs
  echo "📊 Top 10 des répertoires les plus volumineux:"
  du -h /opt /var 2>/dev/null | sort -hr | head -10
  echo ""

  # Logs Docker
  echo "📊 Logs Docker (top 5):"
  if [ -d "/var/lib/docker/containers" ]; then
    find /var/lib/docker/containers -name "*-json.log" -exec du -h {} \; 2>/dev/null | sort -hr | head -5
  else
    echo "   Répertoire Docker logs introuvable"
  fi
  echo ""

  # Images Docker non utilisées
  echo "📊 Images Docker inutilisées:"
  docker images -f "dangling=true" -q 2>/dev/null | wc -l | xargs echo "   Images dangling:"
  echo ""

  # Proposition de nettoyage
  echo "🧹 Actions recommandées:"
  echo "   1. Nettoyer Docker: docker system prune -af (jamais --volumes : certificats, base et supervision y vivent)"
  echo "   2. Vérifier les logs: du -sh /var/lib/docker/containers/*/*-json.log"
  echo "   3. Nettoyer les backups: find /opt -name '*.backup-*' -mtime +30 -delete"
  echo ""

  # Demander confirmation pour nettoyage automatique
  read -p "❓ Lancer le nettoyage Docker maintenant ? (y/N) " -n 1 -r
  echo
  if [[ $REPLY =~ ^[Yy]$ ]]; then
    echo "🧹 Nettoyage Docker en cours..."
    # Sans --volumes : les volumes de production (certificats Let's Encrypt, base,
    # Uptime Kuma) ne doivent jamais partir avec un nettoyage.
    docker system prune -af

    # Vérifier l'espace après nettoyage
    NEW_CURRENT=$(df $PARTITION | tail -1 | awk '{print $5}' | sed 's/%//')
    NEW_AVAILABLE=$(df -h $PARTITION | tail -1 | awk '{print $4}')
    echo ""
    echo "✅ Nettoyage terminé"
    echo "   Avant: ${CURRENT}%"
    echo "   Après: ${NEW_CURRENT}%"
    echo "   Espace libéré: $((CURRENT - NEW_CURRENT))%"
    echo "   Disponible: $NEW_AVAILABLE"
  fi

  exit 1
else
  echo "✅ Espace disque OK (${CURRENT}% < ${THRESHOLD}%)"
  echo ""

  # Infos supplémentaires
  echo "📊 Statistiques:"
  echo "   Logs Docker: $(du -sh /var/lib/docker/containers 2>/dev/null | cut -f1 || echo 'N/A')"
  echo "   Images Docker: $(docker system df 2>/dev/null | grep Images | awk '{print $4}' || echo 'N/A')"
  echo "   Volumes Docker: $(docker system df 2>/dev/null | grep Volumes | awk '{print $4}' || echo 'N/A')"

  exit 0
fi

