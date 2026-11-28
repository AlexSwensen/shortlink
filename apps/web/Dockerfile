# Both stages install from the single root pnpm-lock.yaml, so they copy the whole workspace first.
# The build needs placeholder env values via the web_env BuildKit secret (see docker-compose.yml).

# --- Build the Next.js standalone server ---
FROM node:26-alpine AS builder
RUN npm install -g pnpm@12
WORKDIR /app

COPY . .
RUN --mount=type=secret,id=web_env,target=/app/apps/web/.env.local --mount=type=secret,id=server_env,target=/app/apps/server/.env.local --mount=type=cache,target=/pnpm-store pnpm install --store-dir /pnpm-store

ENV NODE_ENV=production
# next build loads route modules, which open the local SQLite file; .data stays out of the build context
RUN mkdir -p .data
RUN --mount=type=secret,id=web_env,target=/app/apps/web/.env.local --mount=type=secret,id=server_env,target=/app/apps/server/.env.local cd apps/web && pnpm run build && rm -f .next/standalone/.env* .next/standalone/apps/web/.env*
# standalone output excludes public/; ensure it exists so the runner copy never fails
RUN mkdir -p apps/web/public

# --- Runtime: Next.js standalone server (alpine, matching the builder's native binaries) ---
FROM node:26-alpine AS runner
ARG VERSION=dev
LABEL org.opencontainers.image.title="Shortlink" \
      org.opencontainers.image.source="https://github.com/AlexSwensen/shortlink" \
      org.opencontainers.image.version="${VERSION}"
ENV NODE_ENV=production \
    DATABASE_URL=file:/data/local.db \
    HOSTNAME=0.0.0.0 \
    PORT=3001
RUN apk add --no-cache su-exec
WORKDIR /app

COPY --from=builder --chown=node:node /app/apps/web/.next/standalone ./
COPY --from=builder --chown=node:node /app/apps/web/.next/static ./apps/web/.next/static
COPY --from=builder /app/apps/web/public ./apps/web/public
# auto-load needs the Varlock CLI and its installed dependencies.
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/apps/web/.env.schema ./apps/web/.env.schema
# Applied on every start by src/instrumentation.ts.
COPY --from=builder /app/packages/db/src/migrations ./packages/db/src/migrations
COPY --chmod=755 apps/web/docker-entrypoint.sh /usr/local/bin/shortlink-entrypoint
RUN mkdir -p /data && chown node:node /data
VOLUME /data
EXPOSE 3001
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- "http://127.0.0.1:${PORT}/" > /dev/null || exit 1
WORKDIR /app/apps/web
# Starts as root only to fix /data ownership, then runs as PUID:PGID (default 1000 = node).
ENTRYPOINT ["shortlink-entrypoint"]
CMD ["node", "--import", "varlock/auto-load", "server.js"]
