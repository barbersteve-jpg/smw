# ---- Stage 1: build the React frontend ----
FROM node:20-slim AS frontend-build
WORKDIR /build/frontend
# Force devDependencies to install even if the platform injects NODE_ENV=production
# (craco/react-scripts live in devDependencies and the build needs them).
ENV NODE_ENV=development
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --legacy-peer-deps --include=dev
COPY frontend/ ./
RUN NODE_ENV=production npm run build

# ---- Stage 2: runtime (FastAPI serving the built frontend) ----
# Slim image: no embedded MongoDB. Set MONGO_URL (e.g. MongoDB Atlas free tier)
# and DB_NAME as environment variables on the hosting platform.
# Python 3.12 matches the pinned backend dependency versions.
FROM python:3.12-slim

WORKDIR /app

# Python dependencies
COPY backend/requirements.txt backend/requirements.txt
RUN pip install --no-cache-dir -r backend/requirements.txt

# App code +