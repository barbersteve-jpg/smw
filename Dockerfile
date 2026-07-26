# ---- Stage 1: build the React frontend ----
FROM node:20-slim AS frontend-build
WORKDIR /build/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --legacy-peer-deps
COPY frontend/ ./
RUN npm run build

# ---- Stage 2: runtime (FastAPI + MongoDB + static frontend) ----
FROM python:3.11-slim

RUN apt-get update \
 && apt-get install -y --no-install-recommends curl ca-certificates libssl3 libcurl4 \
 && apt-get clean && rm -rf /var/lib/apt/lists/*

# Install MongoDB server from the official tarball, matching the build arch
# (x86_64 -> debian12 build, arm64 -> ubuntu2204 build; both run on bookworm).
ARG TARGETARCH
RUN case "$TARGETARCH" in \
      arm64) MONGO_TGZ="https://fastdl.mongodb.org/linux/mongodb-linux-aarch64-ubuntu2204-8.0.12.tgz" ;; \
      *)     MONGO_TGZ="https://fastdl.mongodb.org/linux/mongodb-linux-x86_64-debian12-8.0.12.tgz" ;; \
    esac \
 && curl -fsSL "$MONGO_TGZ" -o /tmp/mongodb.tgz \
 && tar xzf /tmp/mongodb.tgz -C /opt \
 && mv /opt/mongodb-linux-* /opt/mongodb \
 && rm /tmp/mongodb.tgz
ENV PATH="/opt/mongodb/bin:${PATH}"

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
