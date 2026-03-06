# Unified backend Dockerfile for all Node.js services
# Usage: docker build --build-arg APP_NAME=api-gateway -f docker/Dockerfile .

ARG APP_NAME

# --- Stage 1: Base ---
FROM node:24-alpine AS base
RUN corepack enable && corepack prepare pnpm@9.15.0 --activate
WORKDIR /app

# --- Stage 2: Dependencies ---
FROM base AS deps
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY tsconfig.base.json ./

# Copy all package.json files for workspace resolution
COPY packages/db/package.json packages/db/
COPY packages/logger/package.json packages/logger/
COPY packages/shared/package.json packages/shared/
COPY packages/slack/package.json packages/slack/
COPY packages/pipeline-client/package.json packages/pipeline-client/
COPY apps/api-gateway/package.json apps/api-gateway/
COPY apps/orchestrator/package.json apps/orchestrator/
COPY apps/notion-sync/package.json apps/notion-sync/
COPY apps/pr-checker/package.json apps/pr-checker/
COPY apps/retry-worker/package.json apps/retry-worker/

RUN pnpm install --frozen-lockfile

# --- Stage 3: Builder ---
FROM deps AS builder
ARG APP_NAME

COPY packages/ packages/
COPY apps/${APP_NAME}/ apps/${APP_NAME}/

# Build shared packages in dependency order, then the target app
RUN pnpm --filter @pipeline/logger build && \
    pnpm --filter @pipeline/db build && \
    pnpm --filter @pipeline/shared build && \
    pnpm --filter @pipeline/slack build && \
    pnpm --filter @pipeline/client build && \
    pnpm --filter @pipeline/${APP_NAME} build

# --- Stage 4: Runner ---
FROM base AS runner
ARG APP_NAME
ENV APP_NAME=${APP_NAME}
ENV NODE_ENV=production

COPY --from=builder /app/pnpm-lock.yaml /app/pnpm-workspace.yaml /app/package.json ./
COPY --from=builder /app/tsconfig.base.json ./

# Copy built packages
COPY --from=builder /app/packages/db/package.json ./packages/db/
COPY --from=builder /app/packages/db/dist ./packages/db/dist
COPY --from=builder /app/packages/logger/package.json ./packages/logger/
COPY --from=builder /app/packages/logger/dist ./packages/logger/dist
COPY --from=builder /app/packages/shared/package.json ./packages/shared/
COPY --from=builder /app/packages/shared/dist ./packages/shared/dist
COPY --from=builder /app/packages/slack/package.json ./packages/slack/
COPY --from=builder /app/packages/slack/dist ./packages/slack/dist
COPY --from=builder /app/packages/pipeline-client/package.json ./packages/pipeline-client/
COPY --from=builder /app/packages/pipeline-client/dist ./packages/pipeline-client/dist

# Copy built app
COPY --from=builder /app/apps/${APP_NAME}/package.json ./apps/${APP_NAME}/
COPY --from=builder /app/apps/${APP_NAME}/dist ./apps/${APP_NAME}/dist

RUN pnpm install --frozen-lockfile --prod --ignore-scripts

USER node
EXPOSE 8080

CMD node apps/${APP_NAME}/dist/index.js
