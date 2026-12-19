# Backend image for the Slinky cluster.
# Python 3.11 is built on Debian (that image has a shell Kaniko can run).
# The runtime base is the Slinky login image, which has sbatch/squeue/scancel.
# Bookworm binaries run on this Ubuntu because its glibc is newer.
# No RUN on the login stage: that image's PATH does not resolve `bash` under Kaniko.
# Build from the repo root:
#   docker build -f infra/slinky/backend.Dockerfile -t llmhub-backend:slinky .

FROM ghcr.io/astral-sh/uv:python3.11-bookworm-slim AS build

ENV UV_LINK_MODE=copy \
    PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

WORKDIR /app

COPY backend/pyproject.toml backend/README.md ./
COPY backend/app ./app
COPY backend/config ./config
COPY backend/scripts ./scripts

RUN uv venv /opt/venv --python /usr/local/bin/python3.11 \
    && uv pip install --python /opt/venv/bin/python .

FROM ghcr.io/slinkyproject/login:26.05-ubuntu26.04

USER root

COPY --from=build /usr/local /usr/local
COPY --from=build /opt/venv /opt/venv
COPY --from=build /app /app

ENV PATH="/opt/venv/bin:/usr/local/bin:${PATH}" \
    PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

WORKDIR /app

EXPOSE 8000

ENTRYPOINT []
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
