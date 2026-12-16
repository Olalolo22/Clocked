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
