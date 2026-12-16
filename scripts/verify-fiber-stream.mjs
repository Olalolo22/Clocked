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
