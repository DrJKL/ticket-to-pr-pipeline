FROM node:20-slim AS base

RUN corepack enable && corepack prepare pnpm@9.15.0 --activate

WORKDIR /app

FROM base AS deps

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/pr-checker/package.json ./apps/pr-checker/
COPY packages/db/package.json ./packages/db/
COPY packages/shared/package.json ./packages/shared/

RUN pnpm install --frozen-lockfile

FROM base AS builder

COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/apps/pr-checker/node_modules ./apps/pr-checker/node_modules
COPY --from=deps /app/packages/db/node_modules ./packages/db/node_modules
COPY --from=deps /app/packages/shared/node_modules ./packages/shared/node_modules

COPY tsconfig.base.json ./
COPY apps/pr-checker ./apps/pr-checker
COPY packages/db ./packages/db
COPY packages/shared ./packages/shared

WORKDIR /app/packages/db
RUN pnpm build

WORKDIR /app/apps/pr-checker
RUN pnpm build

FROM base AS runner

WORKDIR /app

COPY --from=builder /app/apps/pr-checker/dist ./dist
COPY --from=builder /app/apps/pr-checker/package.json ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages/db/dist ./node_modules/@pipeline/db/dist
COPY --from=builder /app/packages/db/package.json ./node_modules/@pipeline/db/

ENV NODE_ENV=production
ENV PORT=8080

EXPOSE 8080

CMD ["node", "dist/index.js"]
