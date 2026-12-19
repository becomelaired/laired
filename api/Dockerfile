# Multi-stage production image for @laired/api
# Build from repository root: docker build -f api/Dockerfile -t laired-api .
FROM node:22-alpine AS builder

WORKDIR /app

# Build @laired/sdk first
COPY sdk/package.json sdk/package-lock.json* ./sdk/
RUN cd sdk && npm install
COPY sdk ./sdk
RUN cd sdk && npm run build

# Build @laired/api
COPY api/package.json api/package-lock.json* ./api/
RUN cd api && npm install
COPY api ./api
RUN cd api && npm run build

FROM node:22-alpine AS runner

WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3001
ENV HOST=0.0.0.0
ENV PROOFS_DIR=/app/proofs

COPY --from=builder /app/sdk/package.json ./sdk/package.json
COPY --from=builder /app/sdk/dist ./sdk/dist
COPY --from=builder /app/sdk/node_modules ./sdk/node_modules

COPY --from=builder /app/api/package.json ./api/package.json
COPY --from=builder /app/api/dist ./api/dist
COPY --from=builder /app/api/node_modules ./api/node_modules

# Include Lean 4 proof sources for /api/proofs & /api/stats
COPY proofs ./proofs

EXPOSE 3001

CMD ["node", "api/dist/server.js"]
