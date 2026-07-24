# ---- Canvas-Meet backend image -----------------------------------------------
# Multi-stage not needed: no build step for a pure-Python FastAPI app.
# Uses a slim Python base and runs uvicorn directly.
FROM python:3.11-slim AS runtime

# Prevent Python from writing .pyc files and buffering stdout/stderr so logs
# appear immediately in `docker logs`.
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

WORKDIR /app

# Install OS deps required by some Python packages (e.g. cryptography builds).
RUN apt-get update \
    && apt-get install -y --no-install-recommends curl \
    && rm -rf /var/lib/apt/lists/*

# Install dependencies first for better layer caching.
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# Copy the application code.
COPY . .

# Expose the FastAPI port. uvicorn listens on all interfaces.
EXPOSE 8000

# Healthcheck hits the root endpoint (returns {"status":"ok"}).
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD curl -fsS http://localhost:8000/ || exit 1

# Run the app with uvicorn. Workers can be scaled via UVICORN_WORKERS env if
# needed, but the in-memory scene store is process-local so keep 1 worker for
# the MVP (see docs/12_devops.md §12.9 for the horizontal-scaling path).
CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8000"]
