# Node only builds the page. The running image has Python and static files.
FROM node:24-slim AS ui
WORKDIR /ui
COPY ui/package.json ui/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY ui/ ./

FROM ui AS ui-build
RUN npm run build

FROM python:3.13-slim AS api
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PATH=/srv/.venv/bin:$PATH
WORKDIR /srv
RUN pip install --no-cache-dir --root-user-action=ignore uv==0.14.0
COPY api/pyproject.toml api/uv.lock ./
RUN uv sync --frozen --no-dev --no-cache

FROM api AS api-test
RUN uv sync --frozen --no-cache
COPY api/ ./
RUN useradd --no-create-home app && chown app /srv
USER app

FROM python:3.13-slim AS prod
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PATH=/srv/.venv/bin:$PATH
WORKDIR /srv
RUN useradd --no-create-home app
COPY --from=api /srv/.venv ./.venv
COPY api/app ./app
COPY --from=ui-build /ui/dist ./ui
USER app
EXPOSE 8000
HEALTHCHECK --interval=10s --timeout=3s --start-period=10s --start-interval=1s \
  CMD ["python", "-c", "import urllib.request as u; u.urlopen('http://127.0.0.1:8000/api/health', timeout=2)"]
CMD ["uvicorn", "app.main:from_env", "--factory", "--host", "0.0.0.0", "--port", "8000", "--no-access-log", "--no-server-header"]
