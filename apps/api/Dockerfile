FROM node:24-bookworm-slim AS build
# Optional build-only trust bundle for networks using a private CA.
RUN --mount=type=secret,id=build_ca \
    if [ -r /run/secrets/build_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/build_ca; fi; \
    apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/* && npm install -g pnpm@10.34.10
# .dockerignore allowlists only manifests, API and contract sources.
COPY . /srv
WORKDIR /srv/apps/api
RUN --mount=type=secret,id=build_ca \
    if [ -r /run/secrets/build_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/build_ca; fi; \
    pnpm -C /srv install --frozen-lockfile && pnpm generate && pnpm build
USER node
EXPOSE 3001
HEALTHCHECK --interval=15s --timeout=4s CMD node -e "fetch('http://127.0.0.1:3001/api/v1/health').then(r=>process.exit(r.ok?0:1))"
CMD ["node","dist/apps/api/src/server.js"]
