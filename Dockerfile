# ---------------------------------------------------------------------------
# Stage 1 — build the React app
# ---------------------------------------------------------------------------
FROM node:22-slim AS frontend

WORKDIR /build

# Install dependencies first so this layer is cached unless the lockfile moves
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci

COPY frontend/ ./
RUN npm run build


# ---------------------------------------------------------------------------
# Stage 2 — the Python API, which also serves the build output above
# ---------------------------------------------------------------------------
FROM python:3.12-slim

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    PIP_NO_CACHE_DIR=1

WORKDIR /app

COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

COPY app/ ./app/
COPY --from=frontend /build/dist ./frontend/dist

EXPOSE 8000

# The port is read from $PORT inside app/server.py. Passing it on the command
# line instead would break under any runner that starts the container without
# a shell to expand the variable.
CMD ["python", "-m", "app.server"]
