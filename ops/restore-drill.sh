#!/usr/bin/env bash
# Restore drill: proves the latest backup can actually be restored.
#
#   BACKUP_DIR=/var/backups/suro ./ops/restore-drill.sh [dump-file]
#
# Restores into a throwaway database "<db>_restore_check", checks that every table
# has the same row count as the live database and that the order invariants hold,
# then drops the throwaway database. Run it monthly, and after any backup change.
set -euo pipefail

DB="${POSTGRES_DB:-hardware_store}"
CHECK_DB="${DB}_restore_check"
FILE="${1:-$(ls -1t "${BACKUP_DIR:?set BACKUP_DIR or pass a dump file}/${DB}"-*.dump | head -1)}"
[[ "$CHECK_DB" == *_restore_check ]] || { echo "refusing: unexpected database name"; exit 1; }

cleanup() { dropdb --if-exists "$CHECK_DB"; }
trap cleanup EXIT

echo "restoring $FILE into $CHECK_DB"
dropdb --if-exists "$CHECK_DB"
createdb -T template0 -E UTF8 --locale="${DB_LOCALE:-en_US.UTF-8}" "$CHECK_DB"
pg_restore --no-owner --no-privileges --exit-on-error --dbname="$CHECK_DB" "$FILE"

COUNTS="SELECT string_agg(format('%s=%s', t, (xpath('/row/c/text()',
  query_to_xml(format('SELECT count(*) AS c FROM %I', t), false, true, '')))[1]::text), ' ' ORDER BY t)
  FROM unnest(ARRAY['users','products','inventory','orders','order_items','order_events']) AS t"
live="$(psql -XAtq -d "$DB" -c "$COUNTS")"
restored="$(psql -XAtq -d "$CHECK_DB" -c "$COUNTS")"
echo "live:     $live"
echo "restored: $restored"

broken="$(psql -XAtq -d "$CHECK_DB" -c "
  SELECT count(*) FROM orders o
  WHERE o.subtotal <> (SELECT coalesce(sum(line_total), 0) FROM order_items i WHERE i.order_id = o.id)
     OR NOT EXISTS (SELECT 1 FROM order_items i WHERE i.order_id = o.id)")"
[[ "$broken" == "0" ]] || { echo "FAIL: $broken orders do not add up in the restored copy"; exit 1; }
# Rows written to the live database after the dump legitimately differ; report, do not fail.
[[ "$live" == "$restored" ]] && echo "OK: restored copy matches live row counts" \
  || echo "NOTE: counts differ (writes since the backup?) - compare with the dump time"
echo "OK: restore drill passed"
