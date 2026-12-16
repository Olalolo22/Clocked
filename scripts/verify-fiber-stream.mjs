#!/usr/bin/env node
/**
 * Clocked — Real Fiber Testnet Streaming Payment Verification Script
 * Verifies two live Fiber Testnet nodes (fnn v0.10.x) streaming real invoices
 * every 10 seconds with sub-second settlement latency.
 */
import crypto from "node:crypto";

const CALLER_RPC = process.env.CALLER_FIBER_RPC_URL || "http://127.0.0.1:8227";
const EXPERT_RPC = process.env.EXPERT_FIBER_RPC_URL || "http://127.0.0.1:8237";
const TICKS = Number(process.env.TICKS || 3);
const INTERVAL_MS = Number(process.env.INTERVAL_MS || 10_000);
const AMOUNT_SHANNONS = BigInt(process.env.AMOUNT_SHANNONS || 100_000_000); // 1 CKB default

async function rpc(url, method, params = []) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id: Date.now(), jsonrpc: "2.0", method, params }),
  });
  const json = await res.json();
  if (json.error) throw new Error(`${method} failed: ${JSON.stringify(json.error)}`);
  return json.result;
}

async function main() {
  console.log("Clocked — Verifying real Fiber Testnet streaming payments");
  console.log(`  Caller RPC: ${CALLER_RPC}`);
  console.log(`  Expert RPC: ${EXPERT_RPC}`);

  const [callerInfo, expertInfo, channelsRes] = await Promise.all([
    rpc(CALLER_RPC, "node_info"),
    rpc(EXPERT_RPC, "node_info"),
    rpc(CALLER_RPC, "list_channels", [{}]),
  ]);

  console.log(`  Caller node: v${callerInfo.version} (${callerInfo.pubkey.slice(0, 16)}...)`);
  console.log(`  Expert node: v${expertInfo.version} (${expertInfo.pubkey.slice(0, 16)}...)`);

  const ready = (channelsRes.channels || []).find((c) => c.state?.state_name === "ChannelReady");
  if (!ready) {
    throw new Error("No ChannelReady channel found on Caller Fiber node.");
  }

  const startLocal = Number(BigInt(ready.local_balance)) / 1e8;
  const startRemote = Number(BigInt(ready.remote_balance)) / 1e8;
  console.log(
    `  ChannelReady: ${ready.channel_id} (local=${startLocal} CKB, remote=${startRemote} CKB)`
  );

  for (let i = 1; i <= TICKS; i++) {
    const t0 = Date.now();
    const preimage = "0x" + crypto.randomBytes(32).toString("hex");
    const inv = await rpc(EXPERT_RPC, "new_invoice", [
      {
        amount: "0x" + AMOUNT_SHANNONS.toString(16),
        currency: "Fibt",
        description: `Clocked verification tick #${i}`,
        expiry: "0xe10",
        final_cltv: "0x28",
        payment_preimage: preimage,
        hash_algorithm: "sha256",
      },
    ]);

    const pay = await rpc(CALLER_RPC, "send_payment", [{ invoice: inv.invoice_address }]);
    let current = pay;
    while (current.status === "Created" || current.status === "Inflight") {
      await new Promise((r) => setTimeout(r, 150));
      current = await rpc(CALLER_RPC, "get_payment", [{ payment_hash: pay.payment_hash }]);
    }

    const ms = Date.now() - t0;
    console.log(
      `  Tick #${i}/${TICKS}: status=${current.status} latency=${ms}ms hash=${current.payment_hash}`
    );
    if (current.status !== "Success") {
      throw new Error(`Tick #${i} failed: ${current.failed_error || current.status}`);
    }
    if (i < TICKS) {
      await new Promise((r) => setTimeout(r, INTERVAL_MS));
    }
  }

  const afterRes = await rpc(CALLER_RPC, "list_channels", [{}]);
  const chAfter = afterRes.channels.find((c) => c.channel_id === ready.channel_id);
  console.log("Final channel balances:", {
    local_ckb: Number(BigInt(chAfter.local_balance)) / 1e8,
    remote_ckb: Number(BigInt(chAfter.remote_balance)) / 1e8,
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
