FROM node:24.12.0-bookworm-slim AS dependencies
WORKDIR /app
ENV HUSKY=0
COPY --from=oven/bun:1.4.5 /usr/local/bin/bun /usr/local/bin/bun
COPY . .
RUN bun install --frozen-lockfile

FROM dependencies AS services-build
RUN bun run build:services

FROM dependencies AS web-build
ARG PUBLIC_STYLENOME_API_URL=http://127.0.0.1:4000
ENV PUBLIC_STYLENOME_API_URL=$PUBLIC_STYLENOME_API_URL
ARG PUBLIC_STYLENOME_SITE_URL=
ENV PUBLIC_STYLENOME_SITE_URL=$PUBLIC_STYLENOME_SITE_URL
ARG PUBLIC_STYLENOME_OPEN_SIGNUP=
ENV PUBLIC_STYLENOME_OPEN_SIGNUP=$PUBLIC_STYLENOME_OPEN_SIGNUP
ENV ASTRO_TELEMETRY_DISABLED=1
RUN bun run turbo run build --filter=@stylenome/web

FROM node:24.12.0-bookworm-slim AS api
RUN install -d -o node -g node -m 0700 /var/lib/stylenome-auth /var/lib/stylenome
ENV NODE_ENV=production
COPY --from=services-build --chown=node:node /app /app
USER node
WORKDIR /app/apps/api
CMD ["node", "dist/index.js"]

# Depends only on the lockfile, so a source change does not download Chromium again.
FROM node:24.12.0-bookworm-slim AS chromium
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
COPY bun.lock /tmp/bun.lock
RUN npx --yes "playwright@$(sed -nE 's/^ *"playwright": \["playwright@([^"]+)".*/\1/p' /tmp/bun.lock)" install --with-deps chromium \
    && chmod -R a+rX /ms-playwright \
    && install -d -o node -g node -m 0700 /var/lib/stylenome
COPY --from=services-build /app /app

FROM chromium AS worker
ENV NODE_ENV=production
USER node
WORKDIR /app/apps/worker
CMD ["node", "dist/index.js"]

FROM chromium AS cli
ENV NODE_ENV=production
USER node
WORKDIR /app/apps/cli
ENTRYPOINT ["node", "dist/index.js"]

FROM oven/bun:1.4.5 AS web
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000
COPY --from=web-build --chown=bun:bun /app /app
USER bun
WORKDIR /app/apps/web
CMD ["bun", "dist/server/entry.mjs"]
