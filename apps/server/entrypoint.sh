#!/usr/bin/env bash
set -euo pipefail

DATA_ROOT="${CLOCKED_DATA_DIR:-/data}"
FNN_ROOT="$DATA_ROOT/fnn"
STORE_ROOT="$DATA_ROOT/store"
FNN_PASS="${FIBER_SECRET_KEY_PASSWORD:-clocked-testnet-dev}"

mkdir -p "$FNN_ROOT/nodeA/ckb" "$FNN_ROOT/nodeB/ckb" "$STORE_ROOT"

# Generate persistent CKB keys on first boot
if [ ! -f "$FNN_ROOT/nodeA/ckb/key" ]; then
  openssl rand -hex 32 > "$FNN_ROOT/nodeA/ckb/key"
  chmod 600 "$FNN_ROOT/nodeA/ckb/key"
fi
if [ ! -f "$FNN_ROOT/nodeB/ckb/key" ]; then
  openssl rand -hex 32 > "$FNN_ROOT/nodeB/ckb/key"
  chmod 600 "$FNN_ROOT/nodeB/ckb/key"
fi

# Always refresh config.yml from template
cp /opt/fiber/config.testnet.yml "$FNN_ROOT/nodeA/config.yml"
cp /opt/fiber/config.testnet.yml "$FNN_ROOT/nodeB/config.yml"

sed -i 's|listening_addr: "/ip4/0.0.0.0/tcp/8228"|listening_addr: "/ip4/0.0.0.0/tcp/8238"|' "$FNN_ROOT/nodeB/config.yml"
sed -i 's|listening_addr: "127.0.0.1:8227"|listening_addr: "127.0.0.1:8237"|' "$FNN_ROOT/nodeB/config.yml"
sed -i 's|auto_accept_amount: 1000000000|auto_accept_amount: 100000000|' "$FNN_ROOT/nodeA/config.yml"
sed -i 's|auto_accept_amount: 1000000000|auto_accept_amount: 100000000|' "$FNN_ROOT/nodeB/config.yml"

echo "Starting Caller Fiber node (nodeA)..."
FIBER_SECRET_KEY_PASSWORD="$FNN_PASS" RUST_LOG="${RUST_LOG:-info}" \
  /opt/fiber/fnn -c "$FNN_ROOT/nodeA/config.yml" -d "$FNN_ROOT/nodeA" > "$FNN_ROOT/nodeA/fnn.log" 2>&1 &

echo "Starting Expert Fiber node (nodeB)..."
FIBER_SECRET_KEY_PASSWORD="$FNN_PASS" RUST_LOG="${RUST_LOG:-info}" \
  /opt/fiber/fnn -c "$FNN_ROOT/nodeB/config.yml" -d "$FNN_ROOT/nodeB" > "$FNN_ROOT/nodeB/fnn.log" 2>&1 &

# Wait up to 15s for both RPC ports
for i in $(seq 1 30); do
  if curl -sSf http://127.0.0.1:8227 -H 'Content-Type: application/json' -d '{"id":1,"jsonrpc":"2.0","method":"node_info","params":[]}' >/dev/null 2>&1 && \
     curl -sSf http://127.0.0.1:8237 -H 'Content-Type: application/json' -d '{"id":1,"jsonrpc":"2.0","method":"node_info","params":[]}' >/dev/null 2>&1; then
    echo "Both Fiber Testnet nodes are online."
    break
  fi
  sleep 0.5
done

export CLOCKED_DATA_DIR="$STORE_ROOT"
export CALLER_FIBER_RPC_URL="${CALLER_FIBER_RPC_URL:-http://127.0.0.1:8227}"
export EXPERT_FIBER_RPC_URL="${EXPERT_FIBER_RPC_URL:-http://127.0.0.1:8237}"

echo "Checking/bootstrapping Fiber Testnet channel in background..."
node /opt/fiber/bootstrap-channel.mjs > "$FNN_ROOT/bootstrap.log" 2>&1 &

echo "Starting Clocked signaling & streaming server on port ${PORT:-4000}..."
exec node /app/dist/index.js
