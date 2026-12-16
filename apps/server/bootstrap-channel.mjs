import fs from "node:fs";

const CALLER_RPC = process.env.CALLER_FIBER_RPC_URL || "http://127.0.0.1:8227";
const EXPERT_RPC = process.env.EXPERT_FIBER_RPC_URL || "http://127.0.0.1:8237";
const CKB_RPC = "https://testnet.ckbapp.dev/";
const FAUCET_URL = "https://faucet-api.nervos.org/claim_events";
const EXPERT_LOG = "/data/fnn/nodeB/fnn.log";

const CHARSET = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";
function polymod(values) {
  const GEN = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
  let chk = 1;
  for (const v of values) {
    const top = chk >>> 25;
    chk = ((chk & 0x1ffffff) << 5) ^ v;
    for (let i = 0; i < 5; i++) if ((top >>> i) & 1) chk ^= GEN[i];
  }
  return chk;
}
function hrpExpand(hrp) {
  const ret = [];
  for (let i = 0; i < hrp.length; i++) ret.push(hrp.charCodeAt(i) >> 5);
  ret.push(0);
  for (let i = 0; i < hrp.length; i++) ret.push(hrp.charCodeAt(i) & 31);
  return ret;
}
function convertBits(data, from, to, pad) {
  let acc = 0;
  let bits = 0;
  const ret = [];
  const maxv = (1 << to) - 1;
  for (const v of data) {
    acc = (acc << from) | v;
    bits += from;
    while (bits >= to) {
      bits -= to;
      ret.push((acc >> bits) & maxv);
    }
  }
  if (pad && bits > 0) ret.push((acc << (to - bits)) & maxv);
  return ret;
}
function encodeCkbTestnetAddress(lockArgsHex) {
  const codeHash = "0x9bd7e06f3ecf4be0f2fcd2188b23f1b9fcc88e5d4b65a8637b17723bbda3cce8";
  const payload = Buffer.concat([
    Buffer.from([0x00]),
    Buffer.from(codeHash.slice(2), "hex"),
    Buffer.from([0x01]),
    Buffer.from(lockArgsHex.slice(2), "hex"),
  ]);
  const data = convertBits(payload, 8, 5, true);
  const values = hrpExpand("ckt").concat(data).concat([0, 0, 0, 0, 0, 0]);
  const mod = polymod(values) ^ 0x2bc830a3;
  const checksum = [];
  for (let i = 0; i < 6; i++) checksum.push((mod >> (5 * (5 - i))) & 31);
  return "ckt1" + data.concat(checksum).map((d) => CHARSET[d]).join("");
}

async function rpc(url, method, params = []) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id: Date.now(), jsonrpc: "2.0", method, params }),
  });
  const json = await res.json();
  if (json.error) throw new Error(`${method} error: ${JSON.stringify(json.error)}`);
  return json.result;
}

async function getCkbCapacity(lockArgs) {
  const res = await rpc(CKB_RPC, "get_cells_capacity", [
    {
      script: {
        code_hash: "0x9bd7e06f3ecf4be0f2fcd2188b23f1b9fcc88e5d4b65a8637b17723bbda3cce8",
        hash_type: "type",
        args: lockArgs,
      },
      script_type: "lock",
    },
  ]);
  return Number(BigInt(res.capacity || "0x0")) / 1e8;
}

async function claimFaucet(addr) {
  const res = await fetch(FAUCET_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ claim_event: { address_hash: addr, amount: "10000" } }),
  });
  return res.ok;
}

function getExpertPeerId() {
  try {
    const log = fs.readFileSync(EXPERT_LOG, "utf-8");
    const m = log.match(/PeerId\(([A-Za-z0-9]+)\)/);
    return m ? m[1] : null;
  } catch {
    return null;
  }
}

async function main() {
  const chRes = await rpc(CALLER_RPC, "list_channels", [{}]);
  if ((chRes.channels || []).length > 0) {
    console.log("[bootstrap] Fiber channel already exists; skipping auto-bootstrap.");
    return;
  }

  const [callerInfo, expertInfo] = await Promise.all([
    rpc(CALLER_RPC, "node_info"),
    rpc(EXPERT_RPC, "node_info"),
  ]);

  const callerArgs = callerInfo.default_funding_lock_script.args;
  const expertArgs = expertInfo.default_funding_lock_script.args;
  const callerAddr = encodeCkbTestnetAddress(callerArgs);
  const expertAddr = encodeCkbTestnetAddress(expertArgs);

  let [callerCkb, expertCkb] = await Promise.all([
    getCkbCapacity(callerArgs),
    getCkbCapacity(expertArgs),
  ]);

  if (callerCkb < 600) {
    console.log(`[bootstrap] Claiming 10000 CKB for caller (${callerAddr})...`);
    await claimFaucet(callerAddr);
  }
  if (expertCkb < 600) {
    console.log(`[bootstrap] Claiming 10000 CKB for expert (${expertAddr})...`);
    await claimFaucet(expertAddr);
  }

  for (let i = 0; i < 18 && (callerCkb < 600 || expertCkb < 600); i++) {
    await new Promise((r) => setTimeout(r, 10_000));
    [callerCkb, expertCkb] = await Promise.all([
      getCkbCapacity(callerArgs),
      getCkbCapacity(expertArgs),
    ]);
    console.log(`[bootstrap] On-chain CKB: caller=${callerCkb}, expert=${expertCkb}`);
  }

  if (callerCkb < 600) {
    console.warn("[bootstrap] Timed out waiting for faucet CKB; will retry on next restart.");
    return;
  }

  const peerId = getExpertPeerId();
  if (peerId) {
    await rpc(CALLER_RPC, "connect_peer", [
      { address: `/ip4/127.0.0.1/tcp/8238/p2p/${peerId}` },
    ]);
  } else {
    await rpc(CALLER_RPC, "connect_peer", [{ pubkey: expertInfo.pubkey }]);
  }

  await new Promise((r) => setTimeout(r, 1500));
  const openRes = await rpc(CALLER_RPC, "open_channel", [
    {
      pubkey: expertInfo.pubkey,
      funding_amount: "0xba43b7400", // 500 CKB
      public: true,
    },
  ]);
  console.log("[bootstrap] Opened 500 CKB Fiber Testnet channel:", openRes.temporary_channel_id);
}

main().catch((err) => {
  console.error("[bootstrap] Error:", err.message);
});
