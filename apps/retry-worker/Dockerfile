FROM node:20-alpine AS builder

WORKDIR /app

RUN corepack enable && corepack prepare pnpm@9.15.0 --activate

COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY tsconfig.base.json ./
COPY packages/logger/package.json ./packages/logger/
COPY apps/retry-worker/package.json ./apps/retry-worker/

RUN pnpm install --frozen-lockfile

COPY packages/logger/ ./packages/logger/
COPY apps/retry-worker/ ./apps/retry-worker/

RUN pnpm --filter @pipeline/logger build && \
    pnpm --filter @pipeline/retry-worker build

FROM node:20-alpine AS runner

WORKDIR /app

RUN corepack enable && corepack prepare pnpm@9.15.0 --activate

COPY --from=builder /app/pnpm-lock.yaml /app/pnpm-workspace.yaml /app/package.json ./
COPY --from=builder /app/packages/logger/package.json ./packages/logger/
COPY --from=builder /app/packages/logger/dist ./packages/logger/dist
COPY --from=builder /app/apps/retry-worker/package.json ./apps/retry-worker/
COPY --from=builder /app/apps/retry-worker/dist ./apps/retry-worker/dist

RUN pnpm install --frozen-lockfile --prod --ignore-scripts

ENV NODE_ENV=production
ENV PORT=8080

EXPOSE 8080

USER node

CMD ["node", "apps/retry-worker/dist/index.js"]
