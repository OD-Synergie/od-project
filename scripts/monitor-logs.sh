#!/bin/bash
# Script de monitoring des logs Docker
# Usage: ./monitor-logs.sh

set -e

echo "📊 Monitoring des logs Docker"
echo "=============================="
echo ""

# Vérifier que Docker est en cours d'exécution
if ! docker info > /dev/null 2>&1; then
  echo "❌ Erreur: Docker n'est pas en cours d'exécution"
  exit 1
fi

# Logs par conteneur
echo "📦 Logs par conteneur:"
echo "---------------------"
docker ps --format "{{.Names}}" | while read container_name; do
  container_id=$(docker ps -q -f "name=^${container_name}$")

  if [ -n "$container_id" ]; then
    log_path=$(docker inspect --format='{{.LogPath}}' $container_id 2>/dev/null)

    if [ -n "$log_path" ] && [ -f "$log_path" ]; then
      log_size=$(du -h $log_path 2>/dev/null | cut -f1)
      log_lines=$(wc -l < $log_path 2>/dev/null || echo "0")

      echo "   📄 $container_name"
      echo "      Taille: $log_size"
      echo "      Lignes: $log_lines"
    else
      echo "   📄 $container_name: Log introuvable"
    fi
  fi
done

echo ""

# Configuration de rotation des logs
echo "⚙️  Configuration de rotation:"
echo "-----------------------------"
if [ -f "/etc/docker/daemon.json" ]; then
  if grep -q "log-opts" /etc/docker/daemon.json; then
    echo "   ✅ Rotation configurée dans daemon.json"
    grep -A3 "log-opts" /etc/docker/daemon.json | sed 's/^/   /'
  else
    echo "   ⚠️  Pas de rotation configurée dans daemon.json"
  fi
else
  echo "   ⚠️  Fichier daemon.json introuvable"
fi

echo ""

# Espace disque total
echo "💾 Espace disque:"
echo "----------------"
df -h / | tail -1 | awk '{print "   Total: " $2 "\n   Utilisé: " $3 " (" $5 ")\n   Disponible: " $4}'

echo ""

# Taille totale des logs Docker
echo "📊 Taille totale des logs Docker:"
echo "---------------------------------"
if [ -d "/var/lib/docker/containers" ]; then
  total_size=$(find /var/lib/docker/containers -name "*-json.log" -exec du -b {} \; 2>/dev/null | awk '{sum+=$1} END {print sum}')

  if [ -n "$total_size" ] && [ "$total_size" -gt 0 ]; then
    # Convertir en MB
    total_mb=$((total_size / 1024 / 1024))
    echo "   Total: ${total_mb} MB"

    # Alerte si > 500 MB
    if [ $total_mb -gt 500 ]; then
      echo "   ⚠️  ALERTE: Logs Docker > 500 MB"
      echo "   💡 Conseil: Configurer la rotation des logs"
    else
      echo "   ✅ Taille acceptable"
    fi
  else
    echo "   Aucun log trouvé"
  fi
else
  echo "   ⚠️  Répertoire Docker logs introuvable"
fi

echo ""

# Top 5 des plus gros logs
echo "📈 Top 5 des plus gros logs:"
echo "---------------------------"
find /var/lib/docker/containers -name "*-json.log" -exec du -h {} \; 2>/dev/null | sort -hr | head -5 | while read size path; do
  container_id=$(echo $path | cut -d'/' -f5 | cut -c1-12)
  container_name=$(docker inspect --format='{{.Name}}' $container_id 2>/dev/null | sed 's/^\/
//' || echo "inconnu")
  echo "   $size - $container_name ($container_id)"
done

echo ""

# Recommandations
echo "💡 Recommandations:"
echo "------------------"
if ! grep -q "log-opts" /etc/docker/daemon.json 2>/dev/null; then
  echo "   ⚠️  Configurer la rotation dans /etc/docker/daemon.json"
  echo "   Exemple:"
  echo '   {'
  echo '     "log-driver": "json-file",'
  echo '     "log-opts": {'
  echo '       "max-size": "10m",'
  echo '       "max-file": "3"'
  echo '     }'
  echo '   }'
else
  echo "   ✅ Configuration de rotation OK"
fi

echo ""
echo "✅ Monitoring terminé"

