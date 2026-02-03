FROM node:20-alpine AS builder

WORKDIR /app

RUN corepack enable && corepack prepare pnpm@9.15.0 --activate

COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY tsconfig.base.json ./
COPY packages/db/package.json packages/db/
COPY packages/logger/package.json packages/logger/
COPY packages/shared/package.json packages/shared/
COPY apps/api-gateway/package.json apps/api-gateway/

RUN pnpm install --frozen-lockfile
COPY packages/db packages/db
COPY packages/logger packages/logger
COPY packages/shared packages/shared
COPY apps/api-gateway apps/api-gateway

RUN pnpm --filter @pipeline/logger build && \
    pnpm --filter @pipeline/db build && \
    pnpm --filter @pipeline/shared build && \
    pnpm --filter @pipeline/api-gateway build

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
COPY --from=builder /app/apps/api-gateway/package.json ./apps/api-gateway/
COPY --from=builder /app/apps/api-gateway/dist ./apps/api-gateway/dist

RUN pnpm install --frozen-lockfile --prod --ignore-scripts

USER node

ENV NODE_ENV=production
ENV PORT=8080

EXPOSE 8080

CMD ["node", "apps/api-gateway/dist/index.js"]
