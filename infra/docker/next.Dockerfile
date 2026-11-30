# One file for both Next.js apps: docker build --build-arg APP=web|portal
FROM node:22.23-alpine AS deps
WORKDIR /repo
COPY package.json package-lock.json .npmrc ./
RUN npm ci --ignore-scripts

FROM deps AS build
ARG APP
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
RUN npx next build apps/$APP

FROM node:22.23-alpine
ARG APP
ARG APP_VERSION=dev
ENV NODE_ENV=production HOSTNAME=0.0.0.0 PORT=3000 APP=$APP APP_VERSION=$APP_VERSION NEXT_TELEMETRY_DISABLED=1
WORKDIR /app
RUN addgroup -S vetos && adduser -S vetos -G vetos
COPY --from=build /repo/apps/$APP/.next/standalone ./
COPY --from=build /repo/apps/$APP/.next/static ./apps/$APP/.next/static
COPY --from=build /repo/apps/$APP/public ./apps/$APP/public
USER vetos
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD wget -qO- http://127.0.0.1:3000/login >/dev/null || exit 1
CMD ["sh", "-c", "exec node apps/$APP/server.js"]
