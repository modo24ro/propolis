#!/usr/bin/env sh
set -eu

echo "[PSM Backend] Running database migrations..."
flask --app wsgi:app db upgrade

echo "[PSM Backend] Starting Gunicorn server..."
exec gunicorn \
    --bind 0.0.0.0:5000 \
    --workers "${GUNICORN_WORKERS:-3}" \
    --threads "${GUNICORN_THREADS:-4}" \
    --timeout "${GUNICORN_TIMEOUT:-60}" \
    --access-logfile - \
    --error-logfile - \
    wsgi:app
