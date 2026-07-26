#!/bin/bash
set -e

# Start MongoDB (local, single-node) then the FastAPI app.
mkdir -p /data/db
mongod --dbpath /data/db --bind_ip 127.0.0.1 --fork --logpath /var/log/mongod.log

# Default env (can be overridden by real env vars)
export MONGO_URL="${MONGO_URL:-mongodb://127.0.0.1:27017}"
export DB_NAME="${DB_NAME:-smw}"
export CORS_ORIGINS="${CORS_ORIGINS:-*}"
if [ -z "$JWT_SECRET" ]; then
  if [ -f /data/db/.jwt_secret ]; then
    JWT_SECRET=$(cat /data/db/.jwt_secret)
  else
    JWT_SECRET=$(python3 -c "import secrets; print(secrets.token_hex(32))")
    echo "$JWT_SECRET" > /data/db/.jwt_secret
  fi
  export JWT_SECRET
fi

cd /app/backend
exec uvicorn server:app --host 0.0.0.0 --port "${PORT:-8000}"
