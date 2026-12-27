# syntax=docker/dockerfile:1

FROM --platform=$BUILDPLATFORM node:24.15-alpine AS builder
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts

COPY . .
RUN npm run build:selfhosted

FROM --platform=$BUILDPLATFORM node:24.15-alpine AS server-deps
WORKDIR /server-deps
RUN --mount=from=builder,source=/app/package-lock.json,target=/tmp/package-lock.json \
    --mount=from=builder,source=/app/node_modules,target=/tmp/root-node_modules \
    node -e ' \
      const fs = require("node:fs"); \
      const path = require("node:path"); \
      const lock = JSON.parse(fs.readFileSync("/tmp/package-lock.json", "utf8")).packages; \
      const queue = ["hono", "@hono/node-server", "web-push", "ipaddr.js", "undici", "zod", "fast-xml-parser"]; \
      const seen = new Set(); \
      while (queue.length) { \
        const name = queue.pop(); \
        if (seen.has(name)) continue; \
        seen.add(name); \
        const meta = lock["node_modules/" + name]; \
        if (!meta) throw new Error("Missing locked package: " + name); \
        for (const dep of Object.keys(meta.dependencies || {})) queue.push(dep); \
      } \
      fs.mkdirSync("/server-deps/node_modules", { recursive: true }); \
      for (const name of seen) { \
        const src = path.join("/tmp/root-node_modules", name); \
        const dest = path.join("/server-deps/node_modules", name); \
        fs.mkdirSync(path.dirname(dest), { recursive: true }); \
        fs.cpSync(src, dest, { recursive: true }); \
      } \
    '

FROM node:24.15-alpine AS runtime
WORKDIR /app

RUN deluser --remove-home node \
  && addgroup -g 1000 -S kagelin \
  && adduser -u 1000 -S kagelin -G kagelin \
  && mkdir -p /data \
  && chown -R kagelin:kagelin /data /app

COPY --from=builder --chown=kagelin:kagelin /app/out ./out
COPY --from=builder --chown=kagelin:kagelin /app/dist-server ./dist-server
COPY --from=server-deps --chown=kagelin:kagelin /server-deps/node_modules ./node_modules

ENV NODE_ENV=production
ENV PORT=3000
ENV NODE_OPTIONS="--max-old-space-size=160 --no-warnings=ExperimentalWarning"

USER kagelin
VOLUME ["/data"]
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "dist-server/index.mjs"]
