#!/usr/bin/env sh
# Restore PostgreSQL backup from a .sql.gz archive
# Usage: ./postgres/restore.sh postgres/backups/police_staff_manager_YYYYMMDD_HHMMSS.sql.gz
set -eu

if [ $# -lt 1 ]; then
  echo "Usage: $0 <path-to-backup.sql.gz>"
  exit 1
fi

BACKUP_FILE="$1"
DB_NAME="${POSTGRES_DB:-police_staff_manager}"
DB_USER="${POSTGRES_USER:-psm_admin}"

if [ ! -f "$BACKUP_FILE" ]; then
  echo "Error: Backup file not found: $BACKUP_FILE"
  exit 1
fi

echo "Restoring ${BACKUP_FILE} into database ${DB_NAME}..."
gunzip -c "$BACKUP_FILE" | docker compose exec -T postgres psql -U "$DB_USER" -d "$DB_NAME"
echo "Restore completed."
