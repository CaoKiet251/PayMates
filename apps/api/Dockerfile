FROM node:24-bookworm-slim AS base

RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app

FROM base AS deps

COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
RUN npm install --ignore-scripts

FROM deps AS builder

COPY . .
# Restore workspace links after copying the source tree. This keeps Prisma's
# CLI and the generated client available in the builder image.
RUN npm install --ignore-scripts
RUN npm run prisma:generate --workspace @paymates/api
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

CMD ["node", "apps/api/dist/server.js"]
