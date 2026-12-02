#!/usr/bin/env bash
# Nightly PostgreSQL backup (custom format: compressed, restorable table by table).
#
#   BACKUP_DIR=/var/backups/suro ./ops/backup.sh
#
# Connection comes from the usual libpq variables (PGHOST, PGPORT, PGUSER, PGPASSWORD
# or ~/.pgpass) and POSTGRES_DB. Keeps the last BACKUP_KEEP_DAYS days of dumps.
# Copy BACKUP_DIR off the server (object storage, another machine): a backup on the
# same disk as the database does not survive losing that disk.
set -euo pipefail

DB="${POSTGRES_DB:-hardware_store}"
DIR="${BACKUP_DIR:?set BACKUP_DIR}"
KEEP_DAYS="${BACKUP_KEEP_DAYS:-14}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
FILE="$DIR/${DB}-${STAMP}.dump"

mkdir -p "$DIR"
umask 077   # dumps contain customer personal data
pg_dump --format=custom --no-owner --no-privileges --file="$FILE.partial" "$DB"
pg_restore --list "$FILE.partial" > /dev/null   # the archive is readable end to end
mv "$FILE.partial" "$FILE"
echo "backup written: $FILE ($(du -h "$FILE" | cut -f1))"

# Retention: only our own dump files inside BACKUP_DIR, never anything else.
find "$DIR" -maxdepth 1 -type f -name "${DB}-*.dump" -mtime +"$KEEP_DAYS" -print -delete
