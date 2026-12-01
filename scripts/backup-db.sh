#!/usr/bin/env bash
set -euo pipefail
umask 077

DIR=/var/backups/urusyn-absen
FILE="$DIR/urusyn_prod-$(date +%F-%H%M).sql.gz"

pg_dump -h localhost -U urusyn_prod_user -d urusyn_prod | gzip > "$FILE.tmp"
gzip -t "$FILE.tmp"
mv "$FILE.tmp" "$FILE"

find "$DIR" -name 'urusyn_prod-*.sql.gz' -mtime +14 -delete
echo "$(date '+%F %T') backup OK: $FILE"
