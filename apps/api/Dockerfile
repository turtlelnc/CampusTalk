FROM node:24-bookworm-slim AS build
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/* && npm install -g pnpm@10.34.10
WORKDIR /srv
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY packages/contracts/package.json packages/contracts/
COPY apps/api/package.json apps/api/
RUN pnpm install --frozen-lockfile
COPY . .
WORKDIR /srv/apps/api
RUN pnpm generate && pnpm build
USER node
EXPOSE 3001
HEALTHCHECK --interval=15s --timeout=4s CMD node -e "fetch('http://127.0.0.1:3001/api/v1/health').then(r=>process.exit(r.ok?0:1))"
CMD ["node","dist/apps/api/src/server.js"]
