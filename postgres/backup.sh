#!/usr/bin/env sh
# Automated PostgreSQL compressed backup script
# Usage: docker compose exec postgres sh /backups/../backup.sh  (or run via cron on host)
set -eu

TIMESTAMP=$(date +"%Y%m%d_%H%M%S")
BACKUP_DIR="${BACKUP_DIR:-./postgres/backups}"
DB_NAME="${POSTGRES_DB:-police_staff_manager}"
DB_USER="${POSTGRES_USER:-psm_admin}"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-30}"

mkdir -p "$BACKUP_DIR"
OUTPUT_FILE="${BACKUP_DIR}/${DB_NAME}_${TIMESTAMP}.sql.gz"

echo "[$(date -Iseconds)] Starting PostgreSQL backup -> ${OUTPUT_FILE}"
docker compose exec -T postgres pg_dump -U "$DB_USER" -d "$DB_NAME" --clean --if-exists --no-owner --no-acl | gzip -9 > "$OUTPUT_FILE"
echo "[$(date -Iseconds)] Backup completed successfully ($(du -h "$OUTPUT_FILE" | cut -f1))"

# Prune old backups beyond retention window
find "$BACKUP_DIR" -name "${DB_NAME}_*.sql.gz" -type f -mtime +"$RETENTION_DAYS" -delete
echo "[$(date -Iseconds)] Retention cleanup complete (${RETENTION_DAYS} days)."
