FROM node:22-bookworm-slim

ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update && apt-get install -y --no-install-recommends \
    ffmpeg \
    chromium \
    fonts-noto-cjk \
    fonts-noto-color-emoji \
    fontconfig \
    ca-certificates \
  && rm -rf /var/lib/apt/lists/* \
  && fc-cache -fv

ENV CHROMIUM_BIN=/usr/bin/chromium
ENV FFMPEG_BIN=/usr/bin/ffmpeg
ENV FFPROBE_BIN=/usr/bin/ffprobe
ENV NODE_ENV=production
ENV PORT=8080

WORKDIR /app
COPY package.json ./
COPY server.mjs render-ffmpeg.mjs render-motion.mjs ./
COPY vendor ./vendor

RUN groupadd -r twings && useradd -r -g twings -m twings \
  && chown -R twings:twings /app
USER twings

EXPOSE 8080
CMD ["node", "server.mjs"]
