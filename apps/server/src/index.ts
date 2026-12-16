import http from "node:http";
import { URL } from "node:url";
import { WebSocketServer, WebSocket } from "ws";
import {
  FiberRpcClient,
  TESTNET_RUSD_SCRIPT,
  extractFundingTxHash,
  getChannelAsset,
  hexBaseUnitsToTokens,
  type AssetKind,
} from "./fiber.js";
import { store, type CallSession, type PaymentTick } from "./store.js";

const PORT = Number(process.env.PORT ?? 4000);
const CALLER_FIBER_RPC_URL = process.env.CALLER_FIBER_RPC_URL ?? "http://127.0.0.1:8227";
const EXPERT_FIBER_RPC_URL = process.env.EXPERT_FIBER_RPC_URL ?? "http://127.0.0.1:8237";

const callerFiber = new FiberRpcClient(CALLER_FIBER_RPC_URL, "caller-fnn");
const expertFiber = new FiberRpcClient(EXPERT_FIBER_RPC_URL, "expert-fnn");

type PeerRole = "caller" | "expert";

interface RoomClient {
  ws: WebSocket;
  role: PeerRole;
  name: string;
}

interface ActiveRoom {
  sessionId: string;
  clients: Set<RoomClient>;
  timer: NodeJS.Timeout | null;
  tickInFlight: boolean;
  pendingBrowserTick?: {
    tickNumber: number;
    paymentHash: string;
    paymentPreimage: string;
    invoiceAddress: string;
    amountTokens: number;
    startedAt: number;
    timeoutHandle: NodeJS.Timeout;
  };
}

const rooms = new Map<string, ActiveRoom>();

function getOrCreateRoom(sessionId: string): ActiveRoom {
  let room = rooms.get(sessionId);
  if (!room) {
    room = {
      sessionId,
      clients: new Set(),
      timer: null,
      tickInFlight: false,
    };
    rooms.set(sessionId, room);
  }
  return room;
}

function broadcast(room: ActiveRoom, payload: Record<string, unknown>, exclude?: WebSocket) {
  const msg = JSON.stringify(payload);
  for (const client of room.clients) {
    if (client.ws !== exclude && client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(msg);
    }
  }
}

function sendToRole(room: ActiveRoom, role: PeerRole, payload: Record<string, unknown>): boolean {
  const msg = JSON.stringify(payload);
  let sent = false;
  for (const client of room.clients) {
    if (client.role === role && client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(msg);
      sent = true;
    }
  }
  return sent;
}

function getPresence(room: ActiveRoom) {
  let callerOnline = false;
  let expertOnline = false;
  for (const c of room.clients) {
    if (c.role === "caller") callerOnline = true;
    if (c.role === "expert") expertOnline = true;
  }
  return { callerOnline, expertOnline };
}

async function fetchFiberNodeSnapshot(client: FiberRpcClient) {
  try {
    const [info, channels] = await Promise.all([client.nodeInfo(), client.listChannels()]);
    const readyChannels = channels.filter((c) => c.state?.state_name === "ChannelReady");
    const ckbBalance = readyChannels
      .filter((c) => getChannelAsset(c) === "CKB")
      .reduce((acc, c) => acc + hexBaseUnitsToTokens(c.local_balance), 0);
    const rusdBalance = readyChannels
      .filter((c) => getChannelAsset(c) === "RUSD")
      .reduce((acc, c) => acc + hexBaseUnitsToTokens(c.local_balance), 0);

    return {
      online: true,
      label: client.label,
      rpcUrl: client.rpcUrl,
      version: info.version,
      pubkey: info.pubkey,
      peersCount: Number(BigInt(info.peers_count || "0x0")),
      channelCount: channels.length,
      readyChannelCount: readyChannels.length,
      ckbLocalBalance: Number(ckbBalance.toFixed(4)),
      rusdLocalBalance: Number(rusdBalance.toFixed(4)),
      channels: channels.map((c) => ({
        channelId: c.channel_id,
        asset: getChannelAsset(c),
        state: c.state?.state_name ?? "Unknown",
        peerPubkey: c.pubkey,
        localBalance: Number(hexBaseUnitsToTokens(c.local_balance).toFixed(4)),
        remoteBalance: Number(hexBaseUnitsToTokens(c.remote_balance).toFixed(4)),
        fundingTxHash: extractFundingTxHash(c.channel_outpoint),
        enabled: c.enabled,
      })),
    };
  } catch (err) {
    return {
      online: false,
      label: client.label,
      rpcUrl: client.rpcUrl,
      error: err instanceof Error ? err.message : String(err),
      channels: [],
    };
  }
}

async function syncSessionChannelState(session: CallSession) {
  try {
    const [callerInfo, expertInfo, callerChannels] = await Promise.all([
      callerFiber.nodeInfo(),
      expertFiber.nodeInfo(),
      callerFiber.listChannels(),
    ]);
    session.callerPubkey = callerInfo.pubkey;
    session.expertPubkey = expertInfo.pubkey;
    const matching = callerChannels.find(
      (c) =>
        c.state?.state_name === "ChannelReady" &&
        getChannelAsset(c) === session.asset &&
        c.pubkey.toLowerCase() === expertInfo.pubkey.toLowerCase()
    ) ?? callerChannels.find((c) => c.state?.state_name === "ChannelReady" && getChannelAsset(c) === session.asset);

    if (matching) {
      session.channelId = matching.channel_id;
      session.fundingTxHash = extractFundingTxHash(matching.channel_outpoint);
      session.callerChannelBalance = Number(hexBaseUnitsToTokens(matching.local_balance).toFixed(6));
      session.expertChannelBalance = Number(hexBaseUnitsToTokens(matching.remote_balance).toFixed(6));
    }
  } catch (err) {
    console.warn("Could not sync Fiber channel state:", err instanceof Error ? err.message : err);
  }
}

function stopRoomTimer(room: ActiveRoom) {
  if (room.timer) {
    clearInterval(room.timer);
    room.timer = null;
  }
  if (room.pendingBrowserTick) {
    clearTimeout(room.pendingBrowserTick.timeoutHandle);
    room.pendingBrowserTick = undefined;
  }
}

function pauseCall(
  room: ActiveRoom,
  session: CallSession,
  status: "paused_low_balance" | "paused_payment_failed",
  reason: string
) {
  stopRoomTimer(room);
  room.tickInFlight = false;
  session.status = status;
  session.pauseReason = reason;
  store.save();
  broadcast(room, {
    type: "call-paused",
    status,
    reason,
    session,
  });
}

async function executeStreamingTick(room: ActiveRoom, session: CallSession) {
  if (room.tickInFlight || session.status !== "active") return;
  room.tickInFlight = true;

  try {
    const nextTotal = Number((session.totalPaidTokens + session.tickAmountTokens).toFixed(6));
    if (nextTotal > session.budgetCapTokens + 1e-9) {
      pauseCall(
        room,
        session,
        "paused_low_balance",
        `Session spending cap (${session.budgetCapTokens} ${session.asset}) reached. Top up cap to resume.`
      );
      return;
    }

    const tickNumber = session.ticks.filter((t) => t.status === "settled").length + 1;
    const expert = store.getExpertBySlug(session.expertSlug);
    const activeExpertFiber = expert?.expertRpcUrl
      ? new FiberRpcClient(expert.expertRpcUrl, "custom-expert-fnn")
      : expertFiber;

    // 1. Generate a REAL Fiber Testnet invoice on the Expert's node
    const invoice = await activeExpertFiber.newInvoice({
      amountTokens: session.tickAmountTokens,
      asset: session.asset,
      description: `Clocked call ${session.id} · tick #${tickNumber} (${session.tickIntervalSec}s)`,
      expirySeconds: 120,
    });

    const paymentHash = invoice.invoice.data.payment_hash;

    if (session.paymentMode === "browser_wasm") {
      // Send real Fiber invoice to Caller's Browser WASM Fiber node to pay
      const startedAt = Date.now();
      const delivered = sendToRole(room, "caller", {
        type: "invoice-request",
        tickNumber,
        amountTokens: session.tickAmountTokens,
        asset: session.asset,
        invoiceAddress: invoice.invoice_address,
        paymentHash,
      });

      if (!delivered) {
        pauseCall(
          room,
          session,
          "paused_payment_failed",
          "Caller browser Fiber node disconnected before tick invoice could be settled."
        );
        return;
      }

      const timeoutHandle = setTimeout(() => {
        if (room.pendingBrowserTick?.paymentHash === paymentHash) {
          room.pendingBrowserTick = undefined;
          pauseCall(
            room,
            session,
            "paused_payment_failed",
            "Browser Fiber WASM payment timed out waiting for settlement."
          );
        }
      }, 15_000);

      room.pendingBrowserTick = {
        tickNumber,
        paymentHash,
        paymentPreimage: invoice.payment_preimage,
        invoiceAddress: invoice.invoice_address,
        amountTokens: session.tickAmountTokens,
        startedAt,
        timeoutHandle,
      };
      return;
    }

    // 2. node_rpc mode: Execute REAL send_payment from Caller's Fiber Testnet node
    const payment = await callerFiber.sendPaymentAndWait(invoice.invoice_address, 15_000);

    if (payment.status !== "Success") {
      const failedTick: PaymentTick = {
        tickNumber,
        amountTokens: session.tickAmountTokens,
        asset: session.asset,
        invoiceAddress: invoice.invoice_address,
        paymentHash: payment.payment_hash || paymentHash,
        paymentPreimage: invoice.payment_preimage,
        feeTokens: hexBaseUnitsToTokens(payment.fee),
        latencyMs: payment.latencyMs ?? 0,
        status: "failed",
        error: payment.failed_error ?? `Payment ended with status ${payment.status}`,
        createdAt: new Date().toISOString(),
      };
      session.ticks.push(failedTick);
      pauseCall(
        room,
        session,
        "paused_payment_failed",
        `Real Fiber payment failed: ${failedTick.error}`
      );
      return;
    }

    const feeTokens = hexBaseUnitsToTokens(payment.fee);
    const settledTick: PaymentTick = {
      tickNumber,
      amountTokens: session.tickAmountTokens,
      asset: session.asset,
      invoiceAddress: invoice.invoice_address,
      paymentHash: payment.payment_hash,
      paymentPreimage: invoice.payment_preimage,
      feeTokens,
      latencyMs: payment.latencyMs ?? 0,
      status: "settled",
      createdAt: new Date().toISOString(),
      settledAt: new Date().toISOString(),
    };

    session.ticks.push(settledTick);
    session.totalPaidTokens = Number((session.totalPaidTokens + settledTick.amountTokens).toFixed(6));
    session.totalFeesTokens = Number((session.totalFeesTokens + feeTokens).toFixed(8));
