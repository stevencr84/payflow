# syntax=docker/dockerfile:1

FROM node:24-bookworm-slim AS deps
# Toolchain for compiling better-sqlite3 when no prebuilt binary matches the platform.
RUN apt-get update \
  && apt-get install -y --no-install-recommends python3 make g++ \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/domain/package.json packages/domain/
COPY packages/ledger/package.json packages/ledger/
COPY packages/acquirer-simulator/package.json packages/acquirer-simulator/
COPY packages/gateway-api/package.json packages/gateway-api/
RUN npm ci

FROM deps AS source
COPY . .

# Runs every unit and integration test. Intended to be run with `--network none`.
FROM source AS test
ENV CI=true
CMD ["npm", "test"]

FROM source AS build
RUN npm run build && npm prune --omit=dev

FROM node:24-bookworm-slim AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build --chown=node:node /app/package.json ./
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/packages ./packages
RUN mkdir -p /app/data && chown node:node /app/data
USER node
VOLUME ["/app/data"]
EXPOSE 3000
CMD ["node", "packages/gateway-api/dist/main.js"]
