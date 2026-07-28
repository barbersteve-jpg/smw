# Runtime-only image: the React frontend is pre-built and committed at
# frontend/build/ (Render's build container is too constrained for the
# 1,500-package npm install — npm CLI crashes with "Exit handler never
# called"). To rebuild the frontend, run `npm ci && npm run build` locally
# and commit the updated frontend/build directory.
FROM python:3.12-slim

WORKDIR /app

# Python dependencies
COPY backend/requirements.txt backend/requirements.txt
RUN pip install --no-cache-dir -r backend/requirements.txt

# App code + pre-built frontend
COPY backend/ backend/
COPY frontend/build frontend/build

COPY entrypoint.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh

ENV PORT=8000
EXPOSE 8000

CMD ["/entrypoint.sh"]
