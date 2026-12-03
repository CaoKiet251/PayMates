FROM node:24-bookworm-slim AS base

RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app

FROM base AS deps

COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/package.json
COPY packages/vietqr packages/vietqr
RUN npm ci --workspace @paymates/api --include-workspace-root=false --ignore-scripts --no-audit --no-fund \
  && npm cache clean --force

FROM deps AS builder

COPY tsconfig.base.json ./
COPY apps/api/ apps/api/
RUN npm run build --workspace @paymates/api

FROM base AS runner

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=3001
WORKDIR /app

COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/package.json
COPY --from=builder /app/apps/api/dist apps/api/dist
COPY --from=builder /app/apps/api/prisma apps/api/prisma
COPY --from=builder /app/apps/api/prisma7.config.ts apps/api/prisma7.config.ts
COPY --from=deps /app/node_modules node_modules
COPY --from=deps /app/packages/vietqr packages/vietqr

CMD ["node", "apps/api/dist/server.js"]
