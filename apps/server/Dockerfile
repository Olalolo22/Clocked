FROM node:22-bookworm-slim AS builder
WORKDIR /app
COPY apps/server/package*.json ./
RUN npm ci
COPY apps/server/tsconfig.json ./
COPY apps/server/src ./src
RUN npm run build

FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates curl openssl jq \
    && rm -rf /var/lib/apt/lists/*

# Install Fiber Network node (fnn v0.10.1) & official testnet config
ARG FNN_VERSION=v0.10.1
RUN mkdir -p /opt/fiber && \
    curl -fsSL "https://github.com/nervosnetwork/fiber/releases/download/${FNN_VERSION}/fnn_${FNN_VERSION}-x86_64-linux-portable.tar.gz" \
      -o /tmp/fnn.tar.gz && \
    tar -xzf /tmp/fnn.tar.gz -C /opt/fiber && \
    rm -f /tmp/fnn.tar.gz && \
    curl -fsSL "https://raw.githubusercontent.com/nervosnetwork/fiber/${FNN_VERSION}/config/testnet/config.yml" \
      -o /opt/fiber/config.testnet.yml

WORKDIR /app
COPY apps/server/package*.json ./
RUN npm ci --omit=dev
COPY --from=builder /app/dist ./dist
COPY apps/server/entrypoint.sh /opt/fiber/entrypoint.sh
COPY apps/server/bootstrap-channel.mjs /opt/fiber/bootstrap-channel.mjs
RUN chmod +x /opt/fiber/entrypoint.sh

ENV PORT=4000
ENV CLOCKED_DATA_DIR=/data
VOLUME ["/data"]
EXPOSE 4000 8228 8238

ENTRYPOINT ["/opt/fiber/entrypoint.sh"]
