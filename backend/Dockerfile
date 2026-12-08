# Build context: repository root (needs backend/ and docs/openapi.yaml).
#   docker build -f backend/Dockerfile .
FROM python:3.13-slim

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1 \
    CONTRACT_PATH=/app/openapi.yaml APP_ENV=production

WORKDIR /app
COPY backend/requirements.txt ./requirements.txt
RUN pip install -r requirements.txt

COPY backend/alembic.ini ./alembic.ini
COPY backend/migrations ./migrations
COPY backend/app ./app
COPY docs/openapi.yaml ./openapi.yaml

RUN useradd --system --uid 10001 --no-create-home app
USER app

EXPOSE 8000
# One worker on purpose: the deadline-reminder scheduler runs inside the app process.
CMD ["sh", "-c", "alembic upgrade head && exec uvicorn app.main:app --host 0.0.0.0 --port 8000 --workers 1 --proxy-headers --forwarded-allow-ips='127.0.0.1,10.0.0.0/8,172.16.0.0/12,192.168.0.0/16'"]
