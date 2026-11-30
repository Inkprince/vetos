# API, worker and migration runner share one image; the command decides which it is.
FROM node:26.13-alpine AS deps
WORKDIR /repo
COPY package.json package-lock.json .npmrc ./
RUN npm ci --ignore-scripts

FROM deps AS build
COPY . .
RUN node apps/api/build.mjs

FROM deps AS production-deps
RUN npm prune --omit=dev --ignore-scripts

FROM node:26.13-alpine
ENV NODE_ENV=production
WORKDIR /app
RUN addgroup -S vetos && adduser -S vetos -G vetos
COPY --from=production-deps /repo/node_modules ./node_modules
COPY --from=build /repo/apps/api/dist ./apps/api/dist
# The migrator resolves SQL relative to its bundle: apps/api/migrations and apps/api/seed.
COPY --from=build /repo/libs/db/migrations ./apps/api/migrations
COPY --from=build /repo/libs/db/seed ./apps/api/seed
COPY --from=build /repo/package.json ./package.json
ARG APP_VERSION=dev
ENV APP_VERSION=$APP_VERSION PORT=4000
USER vetos
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD wget -qO- http://127.0.0.1:4000/health/ready || exit 1
CMD ["node", "--enable-source-maps", "apps/api/dist/main.js"]
