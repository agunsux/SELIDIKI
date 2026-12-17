FROM node:20-alpine AS deps
WORKDIR /build
RUN apk add --no-cache python3 make g++
COPY package.json package-lock.json ./
COPY backend/package.json ./backend/package.json
COPY dashboard/package.json ./dashboard/package.json
RUN npm ci --omit=dev --workspace backend --include-workspace-root

FROM node:20-alpine
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8080 SQLITE_DB_PATH=/var/lib/selidiki/db.sqlite
RUN mkdir -p /var/lib/selidiki && chown node:node /var/lib/selidiki
COPY --from=deps /build/node_modules ./node_modules
COPY backend/ ./
USER node
VOLUME ["/var/lib/selidiki"]
EXPOSE 8080
CMD ["sh", "-c", "node scripts/verifyProdEnv.js --check-only && node db/init.js && exec node server.js"]