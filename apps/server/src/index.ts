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
