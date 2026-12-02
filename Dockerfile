# syntax=docker/dockerfile:1
FROM node:lts-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# PrimeUI license key, passed as a build argument (Coolify: a build-time environment variable;
# docker compose: PRIMEUI_LICENSE in .env). It ends up in the JS bundle, as PrimeUI expects.
ARG PRIMEUI_LICENSE=""
# Commit shown next to the version in the sidebar (Coolify passes SOURCE_COMMIT; .git is not in the build context).
ARG SOURCE_COMMIT=""
RUN PRIMEUI_LICENSE="$PRIMEUI_LICENSE" SOURCE_COMMIT="$SOURCE_COMMIT" npm run build

FROM nginx:alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist/openpos-frontend/browser /usr/share/nginx/html
EXPOSE 80
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1/healthz || exit 1
