#!/bin/bash
set -e

echo "[entrypoint] PORT=${PORT:-8000} DB_NAME=${DB_NAME:-smw}"
echo "[entrypoint] MONGO_URL set: $([ -n "$MONGO_URL" ] && echo yes || echo NO)"

# Required env (set on the hosting platform):
#   MONGO_URL   - e.g. mongodb+srv://user:pass@cluster0.xxxxx.mongodb.net
# Optional:
#   DB_NAME       (default: smw)
#   CORS_ORIGINS  (default: *)
#   JWT_SECRET    (auto-generated if unset; set it so sessions survive restarts)
#   ADMIN_EMAIL / ADMIN_PASSWORD  (seeded admin login)
export DB_NAME="$(echo "${DB_NAME:-smw}" | tr -d '[:space:]')"
export MONGO_URL="$(echo "$MONGO_URL" | tr -d '[:space:]')"
export CORS_ORIGINS="${CORS_ORIGINS:-*}"
export JWT_SECRET="${JWT_SECRET:-$(python3 -c "import secrets; print(secrets.token_hex(32))")}"

if [ -z "$MONGO_URL" ]; then
  echo "ERROR: MONGO_URL is not set. Point it at a MongoDB instance (e.g. Atlas)." >&2
  exit 1
fi

cd /app/backend
echo "[entrypoint] starting uvicorn..."
exec uvicorn server:app --host 0.0.0.0 --port "${PORT:-8000}"
