# syntax=docker/dockerfile:1
FROM node:22-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/rtmp-relay/package.json apps/rtmp-relay/package.json
COPY apps/cast-web/package.json apps/cast-web/package.json
COPY packages/cast-core/package.json packages/cast-core/package.json
COPY packages/replay-viewer/package.json packages/replay-viewer/package.json
RUN npm ci --workspaces --include-workspace-root

FROM deps AS build
COPY tsconfig.base.json ./
COPY packages/cast-core packages/cast-core
COPY apps/rtmp-relay apps/rtmp-relay
RUN npm --workspace=packages/cast-core run build
RUN npm --workspace=apps/rtmp-relay run build

FROM node:22-slim AS runtime
ENV NODE_ENV=production
WORKDIR /app
RUN apt-get update; apt-get install -y --no-install-recommends ffmpeg; rm -rf /var/lib/apt/lists/*
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/packages/cast-core/dist ./packages/cast-core/dist
COPY --from=build /app/packages/cast-core/package.json ./packages/cast-core/package.json
COPY --from=build /app/apps/rtmp-relay/dist ./apps/rtmp-relay/dist
COPY --from=build /app/apps/rtmp-relay/package.json ./apps/rtmp-relay/package.json
EXPOSE 8080
CMD ["node", "apps/rtmp-relay/dist/index.js"]
