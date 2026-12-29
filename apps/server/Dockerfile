# syntax=docker/dockerfile:1
# The server and the built client over two folders: /config (the two files, read only) and /state. Build from the repo
# root: docker compose up (docs/install.md), checked by `make image`.

FROM oven/bun:1.5.0-alpine AS base
WORKDIR /app

# A checkout under a strict umask holds 0600 files, which the runtime user could not read.
FROM base AS source
COPY . .
RUN chmod -R a+rX .

# The manifests alone, so a source change reuses the installs below.
FROM base AS manifests
COPY --from=source /app ./
RUN mkdir /manifests && tar -cf - package.json bun.lock bunfig.toml */package.json */*/package.json | tar -xf - -C /manifests

# The client is the same on every architecture, so it is built on the builder's own.
FROM --platform=$BUILDPLATFORM oven/bun:1.5.0-alpine AS build
WORKDIR /app
COPY --from=manifests /manifests ./
RUN --mount=type=cache,target=/root/.bun/install/cache bun install --frozen-lockfile --ignore-scripts
COPY --from=source /app ./
# The client names its commit and the image holds no git.
ARG GIT_SHA=unknown
RUN GIT_SHA=$GIT_SHA bun run --cwd apps/web build

# The package's optional peers are the client's (React, basalt-ui): the server needs none of them. Hoisted, so the
# package and the server share one copy of each dependency.
FROM base AS deps
COPY --from=manifests /manifests ./
RUN --mount=type=cache,target=/root/.bun/install/cache \
  bun install --frozen-lockfile --ignore-scripts --production --omit=peer --linker=hoisted --filter basalt-ui-startpage-server

FROM base
ENV NODE_ENV=production APP_ENV=prod STARTPAGE_HOST=0.0.0.0 PORT=7750 STARTPAGE_DIR=/config STARTPAGE_STATE_DIR=/state
ARG GIT_SHA=unknown
ENV GIT_SHA=$GIT_SHA
COPY --from=source /app/LICENSE ./
COPY --from=deps /app/node_modules node_modules
COPY --from=manifests /manifests/packages/basalt-ui-startpage/package.json packages/basalt-ui-startpage/
COPY --from=manifests /manifests/apps/server/package.json apps/server/
COPY --from=source /app/packages/basalt-ui-startpage/src packages/basalt-ui-startpage/src
COPY --from=source /app/apps/server/src apps/server/src
COPY --from=build /app/apps/web/dist apps/web/dist
# A new volume takes the owner of the folder it covers.
RUN mkdir /config /state && chown bun:bun /state
USER bun
EXPOSE 7750
STOPSIGNAL SIGTERM
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --start-interval=1s \
  CMD wget -q -O /dev/null "http://127.0.0.1:$PORT/health" || exit 1
CMD ["bun", "apps/server/src/main.ts"]
