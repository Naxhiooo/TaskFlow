# syntax=docker/dockerfile:1

# ── Build: dependencies, Prisma client and TypeScript ──────────────────────────
FROM node:22-alpine AS build
RUN apk add --no-cache openssl
WORKDIR /app
COPY package.json package-lock.json ./
# The schema goes first: installing @prisma/client generates the client from it.
COPY prisma ./prisma
RUN npm ci
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN npm run build && npm prune --omit=dev

# ── Runtime: the compiled API and its production dependencies, without root ─────
FROM node:22-alpine
RUN apk add --no-cache openssl
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/prisma ./prisma
COPY --from=build /app/dist ./dist
# The only places the API writes to: the avatars and its log files.
RUN mkdir -p uploads/avatars logs && chown -R node:node uploads logs
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/api/v1/health > /dev/null || exit 1
# Brings the database up to date (migrate deploy only applies pending migrations, it never resets data), then
# starts the API, which stops at once if the configuration is incomplete.
CMD ["sh", "-c", "npx prisma migrate deploy && exec node dist/server.js"]
