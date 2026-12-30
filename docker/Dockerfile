# Two images from one file: "app" is Next.js with the API inside, "worker" processes documents beside it.
FROM node:24-bookworm-slim AS packages
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/

FROM packages AS build
ENV BUILD_STANDALONE=1 NEXT_TELEMETRY_DISABLED=1
RUN npm ci
COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY apps/api apps/api
COPY apps/web apps/web
RUN npm run build

FROM packages AS worker-packages
RUN npm ci --omit=dev -w @memora/shared -w @memora/api && npm cache clean --force

FROM node:24-bookworm-slim AS base
ENV NODE_ENV=production LOCAL_STORAGE_DIR=/data/files
WORKDIR /app
RUN mkdir -p /data/files && chown -R node:node /data
USER node

FROM base AS worker
COPY --from=worker-packages /app ./
COPY --from=build /app/packages/shared/dist packages/shared/dist
COPY --from=build /app/apps/api/dist apps/api/dist
WORKDIR /app/apps/api
CMD ["node", "dist/worker.js"]

FROM base AS app
ENV PORT=3000 HOSTNAME=0.0.0.0 NEXT_TELEMETRY_DISABLED=1
COPY --from=build --chown=node:node /app/apps/web/.next/standalone ./
COPY --from=build /app/apps/web/.next/static apps/web/.next/static
COPY --from=build /app/apps/web/public apps/web/public
EXPOSE 3000
CMD ["node", "apps/web/server.js"]
