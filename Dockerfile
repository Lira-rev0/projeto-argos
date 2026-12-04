FROM node:24-bookworm-slim AS base
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
FROM base AS build
COPY package.json package-lock.json ./
COPY prisma ./prisma
RUN npm ci --no-audit --no-fund
COPY backend ./backend
COPY frontend ./frontend
RUN npm run build && npm prune --omit=dev --no-audit --no-fund
FROM base AS runtime
ENV NODE_ENV=production
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/prisma ./prisma
COPY --from=build /app/backend/dist ./backend/dist
COPY --from=build /app/frontend/dist ./frontend/dist
COPY package.json ./
COPY scripts/seed.mjs ./scripts/seed.mjs
USER node
EXPOSE 3417
CMD ["sh","-c","node node_modules/prisma/build/index.js migrate deploy && exec node backend/dist/main.js"]
