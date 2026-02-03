FROM node:20-alpine AS builder

WORKDIR /app

RUN corepack enable && corepack prepare pnpm@9.15.0 --activate

COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY tsconfig.base.json ./
COPY packages/db/package.json ./packages/db/
COPY packages/shared/package.json ./packages/shared/
COPY packages/logger/package.json ./packages/logger/
COPY apps/notion-sync/package.json ./apps/notion-sync/

RUN pnpm install --frozen-lockfile

COPY packages/db/ ./packages/db/
COPY packages/shared/ ./packages/shared/
COPY packages/logger/ ./packages/logger/
COPY apps/notion-sync/ ./apps/notion-sync/

RUN pnpm --filter @pipeline/logger build && \
    pnpm --filter @pipeline/shared build && \
    pnpm --filter @pipeline/db build && \
    pnpm --filter @pipeline/notion-sync build

FROM node:20-alpine AS runner

WORKDIR /app

RUN corepack enable && corepack prepare pnpm@9.15.0 --activate

COPY --from=builder /app/pnpm-lock.yaml /app/pnpm-workspace.yaml /app/package.json ./
COPY --from=builder /app/packages/db/package.json ./packages/db/
COPY --from=builder /app/packages/db/dist ./packages/db/dist
COPY --from=builder /app/packages/logger/package.json ./packages/logger/
COPY --from=builder /app/packages/logger/dist ./packages/logger/dist
COPY --from=builder /app/packages/shared/package.json ./packages/shared/
COPY --from=builder /app/packages/shared/dist ./packages/shared/dist
COPY --from=builder /app/apps/notion-sync/package.json ./apps/notion-sync/
COPY --from=builder /app/apps/notion-sync/dist ./apps/notion-sync/dist

RUN pnpm install --frozen-lockfile --prod --ignore-scripts

ENV NODE_ENV=production
ENV PORT=8080

EXPOSE 8080

USER node

CMD ["node", "apps/notion-sync/dist/index.js"]
