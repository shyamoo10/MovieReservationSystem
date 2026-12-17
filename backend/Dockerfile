# syntax=docker/dockerfile:1

# ---- build stage: install everything, compile TypeScript ----
FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json openapi.yaml ./
COPY src ./src
RUN npm run build

# ---- runtime stage: production dependencies and compiled output only ----
FROM node:24-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY --from=build /app/dist ./dist
COPY --from=build /app/openapi.yaml ./openapi.yaml
COPY migrations ./migrations
COPY docker-entrypoint.sh ./docker-entrypoint.sh
RUN chmod +x docker-entrypoint.sh

# Run as the unprivileged user that ships with the official Node image.
USER node

EXPOSE 4000
ENTRYPOINT ["./docker-entrypoint.sh"]
