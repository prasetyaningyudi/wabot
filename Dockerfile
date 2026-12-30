# Build stage: install semua dependency (termasuk dev) & build client
FROM node:24-slim AS build
WORKDIR /app

COPY package.json package-lock.json ./
COPY server/package.json server/
COPY client/package.json client/
RUN npm ci

COPY . .
RUN npm run build

# Runtime stage: hanya dependency production + server + client/dist
FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production \
    PORT=3600

COPY package.json package-lock.json ./
COPY server/package.json server/
COPY client/package.json client/
RUN npm ci --omit=dev && npm cache clean --force

COPY --from=build /app/server ./server
COPY --from=build /app/client/dist ./client/dist

# Data produksi (SQLite + media QnA) — mount volume di sini
VOLUME /app/server/data

EXPOSE 3600
CMD ["node", "server/index.js"]
