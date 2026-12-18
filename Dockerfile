FROM node:24-bookworm-slim AS base

WORKDIR /usr/src/app

ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
RUN corepack enable

COPY . .

FROM base AS prod-deps

ENV PUPPETEER_SKIP_DOWNLOAD=true
# The last stage installs Ghostscript
ENV COMPRESS_PDF_SKIP_DOWNLOAD=true

RUN --mount=type=cache,id=s/a9650354-4631-43f2-a069-a098c18071b9-pnpm,target=/pnpm/store pnpm install --prod --frozen-lockfile

RUN apt-get update \
    && apt-get install -y wget

RUN wget https://gobinaries.com/tj/node-prune --output-document - | /bin/sh && node-prune

RUN rm -rf node_modules/rxjs/src/
RUN rm -rf node_modules/rxjs/bundles/
RUN rm -rf node_modules/rxjs/_esm5/
RUN rm -rf node_modules/rxjs_esm2015/
RUN rm -rf node_modules/swagger-ui-dist/*.map

FROM base AS build

ENV PUPPETEER_SKIP_DOWNLOAD=true
# The last stage installs Ghostscript
ENV COMPRESS_PDF_SKIP_DOWNLOAD=true

RUN --mount=type=cache,id=s/a9650354-4631-43f2-a069-a098c18071b9-pnpm,target=/pnpm/store pnpm install --frozen-lockfile
RUN pnpm run build

FROM node:24-slim AS deploy

WORKDIR /usr/src/app

# Chromium prints if Browserless is not configured. Without the fonts, text in
# many languages and emojis would be missing.
RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        chromium \
        chromium-sandbox \
        fonts-dejavu \
        fonts-freefont-ttf \
        fonts-ipafont-gothic \
        fonts-liberation \
        fonts-noto-color-emoji \
        fonts-noto-core \
        fonts-wqy-zenhei \
        ghostscript \
        tini \
    && rm -rf /var/lib/apt/lists/*

COPY --from=prod-deps /usr/src/app/node_modules ./node_modules
COPY --from=build /usr/src/app/dist ./dist

ENV NODE_ENV=production
ENV PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium

# The sandbox of Chromium doesn't work as root
USER node

EXPOSE 3000

# Passes signals on and cleans up the processes that Chromium leaves behind
ENTRYPOINT ["tini", "--", "docker-entrypoint.sh"]

CMD ["dist/main"]
