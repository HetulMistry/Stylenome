FROM node:24.12.0-bookworm-slim AS dependencies
WORKDIR /app
ENV HUSKY=0
RUN npm install --global pnpm@12.29.0
COPY . .
RUN pnpm install --frozen-lockfile

FROM dependencies AS services-build
RUN pnpm build:services

FROM dependencies AS web-build
ARG NEXT_PUBLIC_STYLENOME_API_URL=http://127.0.0.1:4000
ENV NEXT_PUBLIC_STYLENOME_API_URL=$NEXT_PUBLIC_STYLENOME_API_URL
ENV NEXT_TELEMETRY_DISABLED=1
RUN pnpm turbo run build --filter=@stylenome/web

FROM node:24.12.0-bookworm-slim AS api
ENV NODE_ENV=production
COPY --from=services-build --chown=node:node /app /app
USER node
WORKDIR /app/apps/api
CMD ["node", "dist/index.js"]

FROM services-build AS chromium
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
RUN pnpm --filter @stylenome/browser exec playwright install --with-deps chromium \
    && chmod -R a+rX /ms-playwright \
    && install -d -o node -g node -m 0700 /var/lib/stylenome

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

FROM node:24.12.0-bookworm-slim AS web
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=web-build --chown=node:node /app /app
USER node
WORKDIR /app/apps/web
CMD ["node", "node_modules/next/dist/bin/next", "start", "--hostname", "0.0.0.0"]
