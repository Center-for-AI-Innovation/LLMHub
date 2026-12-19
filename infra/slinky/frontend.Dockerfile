# Frontend image for the Slinky cluster. Production `next start`, not `next dev`.
# Migrations stay in the image (`pnpm db:migrate`) for the Helm migrate Job.
# NEXT_PUBLIC_USE_LOCAL_TEST_DEPLOYMENTS is inlined at build time and must stay
# false so launches go to the backend instead of the local test routes.
# Build from the repo root:
#   docker build -f infra/slinky/frontend.Dockerfile -t llmhub-frontend:slinky .

FROM node:22-bookworm-slim

ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH

RUN corepack enable && corepack prepare pnpm@9.2.0 --activate

WORKDIR /app

COPY frontend/package.json frontend/pnpm-lock.yaml frontend/pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile

COPY frontend/ ./

# Page collection imports the Drizzle client, which refuses to load without
# POSTGRES_URL. The Helm chart replaces this with the real database URL.
ENV NODE_ENV=production \
    NEXT_PUBLIC_USE_LOCAL_TEST_DEPLOYMENTS=false \
    POSTGRES_URL=postgresql://postgres:postgres@127.0.0.1:5432/llm_service

RUN pnpm exec next build

EXPOSE 3000

CMD ["pnpm", "start"]
