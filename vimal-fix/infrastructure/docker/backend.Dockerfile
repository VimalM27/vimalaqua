# Build context: repository root. Used for both the API ("backend") and the "worker" services.
FROM node:20-alpine
RUN apk add --no-cache git
WORKDIR /app/backend
COPY backend/package.json backend/package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY backend/src ./src
COPY database /app/database
ENV NODE_ENV=production DATABASE_DIR=/app/database
USER node
EXPOSE 4000
CMD ["node", "src/server.js"]
