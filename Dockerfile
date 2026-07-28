# ---- Stage 1: build the React frontend ----
FROM node:20-slim AS frontend-build
# Cache-bust: bump this value to force a full frontend rebuild (v3)
ARG FRONTEND_CACHE_BUST=3
WORKDIR /build/frontend
# Force devDependencies to install even if the platform injects NODE_ENV=production
# (craco/react-scripts live in devDependencies and the build needs them).
ENV NODE_ENV=development
COPY frontend/package.json frontend/package-lock.json ./
# npm ci intermittently crashes with "Exit handler never called!" on constrained
# builders (npm CLI bug). Retry, and disable the audit/fund network calls that
# trigger it. Fall back to a plain install if ci keeps failing.
RUN npm config set audit false && npm config set fund false \
 && (npm ci --legacy-peer-deps --include=dev --no-audit --no-fund \
     || npm ci --legacy-peer-deps --include=dev --no-audit --no-fund \
     || npm install --legacy-peer-deps --no-audit --no-fund) \
 && test -x node_modules/.bin/craco && echo "craco installed OK"
COPY frontend/ ./
RUN NODE_ENV=production npm run build && test -f build/index.html && echo "Frontend build OK: $(ls build/static/js/*.js)"

# ---- Stage 2: runtime (FastAPI serving the built frontend) ----
# Slim image: no embedded MongoDB. Set MONGO_URL (e.g. MongoDB Atlas free tier)
# and DB_NAME as environment variables on the hosting platform.
# Python 3.12 matches the pinned backend dependency versions.
FROM python:3.12-slim

WORKDIR /app

# Python dependencies
COPY backend/requirements.txt backend/requirements.txt
RUN pip install --no-cache-dir -r backend/requirements.txt

# App code + built frontend
COPY backend/ backend/
COPY --from=frontend-build /build/frontend/build frontend/build

COPY entrypoint.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh

ENV PORT=8000
EXPOSE 8000

CMD ["/entrypoint.sh"]
