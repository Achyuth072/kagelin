# syntax=docker/dockerfile:1

FROM node:24.15-alpine AS builder
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts

COPY . .
RUN npm run build:selfhosted

# Extract only the runtime dependencies imported by dist-server/index.mjs
FROM node:24.15-alpine AS server-deps
WORKDIR /server-deps
COPY --from=builder /app/package.json /tmp/root-package.json
RUN node -e ' \
  const fs = require("node:fs"); \
  const root = JSON.parse(fs.readFileSync("/tmp/root-package.json", "utf8")); \
  const names = ["hono", "@hono/node-server", "web-push", "ipaddr.js", "undici", "zod"]; \
  const dependencies = Object.fromEntries(names.map((n) => [n, root.dependencies[n]])); \
  fs.writeFileSync("package.json", JSON.stringify({ name: "kagelin-server-deps", private: true, dependencies }, null, 2)); \
' && npm install --omit=dev --no-audit --no-fund && rm -f /tmp/root-package.json

FROM node:24.15-alpine AS runtime
WORKDIR /app

# Replace the base image's UID/GID 1000 "node" user with non-root "kagelin:1000"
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
