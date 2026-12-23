# Container image for hosting the Blood Bank app (Railway, Render, Fly.io or any Docker host).
# Local development does not use this file: see docs/SETUP_WINDOWS.md.
FROM node:24-bookworm-slim

WORKDIR /app

# Install dependencies first so this layer is cached when only source code changes.
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY server/package.json server/
COPY client/package.json client/
RUN npm ci --no-audit --no-fund

# Build the web app into client/dist (the API serves it).
COPY . .
RUN npm run build

ENV NODE_ENV=production
# The host sets PORT; 4000 is only the fallback.
EXPOSE 4000

# On every start: create the tables if missing, make sure reference data and the
# first admin exist (safe to repeat), then start the server.
CMD ["npm", "run", "start:hosted"]
