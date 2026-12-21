#!/bin/sh
# Nightly backup of the Memora database and media.
# Add to root's crontab:
#   15 3 * * * MEMORA_DATA=/var/lib/memora /opt/memora/deploy/backup.sh
#
# Optional environment:
#   MEMORA_BACKUP_DIR  where local copies are written (default /var/backups/memora)
#   MEMORA_OFFSITE     rsync target for the off-machine copy,
#                  e.g. u123456@u123456.your-storagebox.de:/home/backups
#   HC_PING_URL    healthchecks.io ping URL. A missing ping is what tells you
#                  that backups stopped — the only alert that matters here.
set -e

DATA=${MEMORA_DATA:-${EK_DATA:-/var/lib/memora}}
DEST=${MEMORA_BACKUP_DIR:-${EK_BACKUP_DIR:-/var/backups/memora}}
STAMP=$(date +%Y%m%d-%H%M)
mkdir -p "$DEST"

# Database: Node's built-in online backup API. Two reasons not to call the sqlite3 CLI:
# it is not installed on a minimal Ubuntu image (so this script would have failed
# silently on a fresh server), and the built-in API is safe while the app is writing.
node -e '
const s = require("node:sqlite");
const Database = s.Database || s.DatabaseSync; // renamed in newer Node versions
const [src, out] = process.argv.slice(1);
const db = new Database(src);
s.backup(db, out)
  .then(() => { db.close(); console.log("database backup ok:", out); })
  .catch((e) => { console.error("database backup FAILED:", e.message); process.exit(1); });
' "$DATA/memora.db" "$DEST/memora-$STAMP.db"

tar -czf "$DEST/media-$STAMP.tar.gz" -C "$DATA" media
find "$DEST" -type f -mtime +14 -delete

if [ -n "$MEMORA_OFFSITE" ]; then
  rsync -az --delete-after "$DEST"/ "$MEMORA_OFFSITE"/
  echo "offsite copy pushed to $MEMORA_OFFSITE"
fi

if [ -n "$HC_PING_URL" ]; then
  curl -fsS -m 10 "$HC_PING_URL" > /dev/null || echo "heartbeat ping failed" >&2
fi

echo "backup written to $DEST (kept 14 days)"
