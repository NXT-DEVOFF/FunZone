#!/usr/bin/env bash
# Superviseur FUNZONE pour un conteneur LumenWEB (nginx + PHP-FPM, sans SSH).
# Lancé par remote-boot.php (première requête) à chaque démarrage du conteneur.
# - verrou flock : un seul superviseur à la fois ;
# - relance Node et le bot Discord 3 s après un arrêt (boucles) ;
# - sauvegarde complète 5 min après le démarrage puis toutes les 24 h.
set -u

APP_DIR="${FUNZONE_APP_DIR:-/home/container/funzone}"
export HOME=/home/container
export PATH=/usr/local/lumenweb/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin
export NODE_ENV=production

cd "$APP_DIR" || exit 1
mkdir -p logs data backups

exec 9>"$APP_DIR/data/launcher.lock"
if ! flock -n 9; then
    exit 0
fi

echo "[launcher $(date -Is)] démarrage du superviseur (pid $$)" >> "$APP_DIR/logs/launcher.log"

(
    # Ne pas transmettre le descripteur du verrou aux enfants : un processus
    # orphelin (ex. « sleep » de la boucle de sauvegarde) garderait le verrou
    # et empêcherait tout redémarrage du superviseur.
    exec 9>&-
    while true; do
        node server/index.js >> "$APP_DIR/logs/server.log" 2>&1
        code=$?
        echo "[launcher $(date -Is)] Node arrêté (code $code), relance dans 3 s" >> "$APP_DIR/logs/launcher.log"
        sleep 3
    done
) &

(
    exec 9>&-
    while true; do
        node bot/index.js >> "$APP_DIR/logs/bot.log" 2>&1
        code=$?
        echo "[launcher $(date -Is)] Bot Discord arrêté (code $code), relance dans 3 s" >> "$APP_DIR/logs/launcher.log"
        sleep 3
    done
) &

(
    exec 9>&-
    sleep 300
    while true; do
        node scripts/backup.js >> "$APP_DIR/logs/backup.log" 2>&1
        sleep 86400
    done
) &

wait
