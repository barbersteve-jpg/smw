# ---- Stage 1: build the React frontend ----
FROM node:20-slim AS frontend-build
WORKDIR /build/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --legacy-peer-deps
COPY frontend/ ./
RUN npm run build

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
