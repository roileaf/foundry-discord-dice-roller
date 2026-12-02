# Squire bot. Configure with environment variables (see .env.example) and
# mount a persistent volume at /data, where the bot keeps store.json.
#
#   docker build -t squire-bot .
#   docker run --rm --env-file .env squire-bot node src/register.js   # once, to register commands
#   docker run -d --name squire --env-file .env -v squire-data:/data -p 8787:8787 --restart unless-stopped squire-bot
FROM node:22-alpine

WORKDIR /app
# A font for the /map image's grid labels and token names (Alpine has none).
RUN apk add --no-cache font-dejavu
ENV NODE_ENV=production \
    DATA_DIR=/data \
    PORT=8787

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY src ./src

# Runs as root so platform volumes (Fly, Railway), which are usually mounted root-owned, stay writable.
RUN mkdir -p /data
VOLUME /data
EXPOSE 8787

HEALTHCHECK --interval=60s --timeout=5s --start-period=20s \
  CMD wget -qO- "http://127.0.0.1:${PORT}/api/health" > /dev/null || exit 1

CMD ["node", "src/index.js"]
