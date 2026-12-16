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
    session.billedSeconds += session.tickIntervalSec;

    await syncSessionChannelState(session);
    store.save();

    broadcast(room, {
      type: "payment-settled",
      tick: settledTick,
      session,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    pauseCall(room, session, "paused_payment_failed", `Fiber RPC error: ${message}`);
  } finally {
    if (session.paymentMode === "node_rpc") {
      room.tickInFlight = false;
    }
  }
}

async function handleBrowserInvoicePaid(
  room: ActiveRoom,
  session: CallSession,
  paymentHash: string,
  feeTokens = 0
) {
  const pending = room.pendingBrowserTick;
  if (!pending || pending.paymentHash !== paymentHash) return;

  clearTimeout(pending.timeoutHandle);
  room.pendingBrowserTick = undefined;

  try {
    // Verify payment on the Expert's real Fiber node!
    const expert = store.getExpertBySlug(session.expertSlug);
    const activeExpertFiber = expert?.expertRpcUrl
      ? new FiberRpcClient(expert.expertRpcUrl, "custom-expert-fnn")
      : expertFiber;

    const invStatus = await activeExpertFiber.getInvoice(paymentHash);
    if (invStatus.status !== "Paid") {
      pauseCall(
        room,
        session,
        "paused_payment_failed",
        `Expert Fiber node reports invoice status "${invStatus.status}", not Paid.`
      );
      return;
    }

    const settledTick: PaymentTick = {
      tickNumber: pending.tickNumber,
      amountTokens: pending.amountTokens,
      asset: session.asset,
      invoiceAddress: pending.invoiceAddress,
      paymentHash,
      paymentPreimage: pending.paymentPreimage,
      feeTokens,
      latencyMs: Date.now() - pending.startedAt,
      status: "settled",
      createdAt: new Date(pending.startedAt).toISOString(),
      settledAt: new Date().toISOString(),
    };

    session.ticks.push(settledTick);
    session.totalPaidTokens = Number((session.totalPaidTokens + settledTick.amountTokens).toFixed(6));
    session.totalFeesTokens = Number((session.totalFeesTokens + feeTokens).toFixed(8));
    session.billedSeconds += session.tickIntervalSec;
    store.save();

    broadcast(room, {
      type: "payment-settled",
      tick: settledTick,
      session,
    });
  } catch (err) {
    pauseCall(
      room,
      session,
      "paused_payment_failed",
      `Invoice verification failed: ${err instanceof Error ? err.message : String(err)}`
    );
  } finally {
    room.tickInFlight = false;
  }
}

async function startOrResumeCall(room: ActiveRoom, session: CallSession) {
  if (session.status === "ended") return;
  if (session.status === "active" && room.timer) return;

  if (session.totalPaidTokens + session.tickAmountTokens > session.budgetCapTokens + 1e-9) {
    pauseCall(
      room,
      session,
      "paused_low_balance",
      `Remaining cap is below one ${session.tickIntervalSec}s tick (${session.tickAmountTokens} ${session.asset}). Top up to start.`
    );
    return;
  }

  await syncSessionChannelState(session);

  session.status = "active";
  session.pauseReason = undefined;
  if (!session.startedAt) {
    session.startedAt = new Date().toISOString();
  }
  store.save();

  broadcast(room, {
    type: "call-started",
    session,
  });

  // Trigger initial tick immediately upon call start if 0 ticks have been billed,
  // so both parties see real Fiber settlement right away and then every tickIntervalSec.
  if (session.ticks.filter((t) => t.status === "settled").length === 0) {
    void executeStreamingTick(room, session);
  }

  room.timer = setInterval(() => {
    if (session.status !== "active") {
      stopRoomTimer(room);
      return;
    }
    session.elapsedSeconds += 1;
    const mod = session.elapsedSeconds % session.tickIntervalSec;
    const nextTickIn = mod === 0 ? session.tickIntervalSec : session.tickIntervalSec - mod;

    broadcast(room, {
      type: "meter-tick",
      elapsedSeconds: session.elapsedSeconds,
      nextTickIn,
      totalPaidTokens: session.totalPaidTokens,
      budgetCapTokens: session.budgetCapTokens,
      status: session.status,
    });

    if (session.elapsedSeconds > 0 && mod === 0) {
      void executeStreamingTick(room, session);
    }
  }, 1000);
}

function endCall(room: ActiveRoom, session: CallSession, endedBy: string) {
  stopRoomTimer(room);
  room.tickInFlight = false;
  if (session.status !== "ended") {
    session.status = "ended";
    session.endedAt = new Date().toISOString();
    store.save();
  }
  broadcast(room, {
    type: "call-ended",
    endedBy,
    session,
  });
}

function sendJson(res: http.ServerResponse, status: number, body: unknown) {
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Cross-Origin-Resource-Policy": "cross-origin",
  });
  res.end(JSON.stringify(body));
}

async function readJsonBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  const raw = Buffer.concat(chunks).toString("utf-8");
  return raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
}

const server = http.createServer(async (req, res) => {
  if (!req.url) return sendJson(res, 400, { error: "Missing URL" });

  if (req.method === "OPTIONS") {
    res.writeHead(204, {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
    });
    res.end();
    return;
  }

  const url = new URL(req.url, `http://localhost:${PORT}`);
  const pathname = url.pathname;

  try {
    // Health & live Fiber Testnet status
    if (req.method === "GET" && pathname === "/api/health") {
      const [caller, expert] = await Promise.all([
        fetchFiberNodeSnapshot(callerFiber),
        fetchFiberNodeSnapshot(expertFiber),
      ]);
      return sendJson(res, 200, {
        status: "ok",
        network: "ckb-testnet-pudge",
        rusdScript: TESTNET_RUSD_SCRIPT,
        nodes: { caller, expert },
      });
    }

    // List experts
    if (req.method === "GET" && pathname === "/api/experts") {
      return sendJson(res, 200, { experts: store.listExperts() });
    }

    // Create expert booking link
    if (req.method === "POST" && pathname === "/api/experts") {
      const body = await readJsonBody(req);
      if (!body.name || typeof body.name !== "string") {
        return sendJson(res, 400, { error: "Expert name is required" });
      }
      const expert = store.createExpert({
        name: body.name,
        title: String(body.title ?? "Consultant"),
        bio: String(body.bio ?? ""),
        asset: (body.asset === "RUSD" ? "RUSD" : "CKB") as AssetKind,
        ratePerMinute: Number(body.ratePerMinute ?? 6),
        tickIntervalSec: Number(body.tickIntervalSec ?? 10),
        expertRpcUrl: typeof body.expertRpcUrl === "string" ? body.expertRpcUrl : undefined,
      });
      return sendJson(res, 201, { expert });
    }

    // Get expert by slug
    const expertMatch = pathname.match(/^\/api\/experts\/([^/]+)$/);
    if (req.method === "GET" && expertMatch) {
      const expert = store.getExpertBySlug(decodeURIComponent(expertMatch[1]));
      if (!expert) return sendJson(res, 404, { error: "Expert link not found" });
      return sendJson(res, 200, { expert });
    }

    // List recent sessions
    if (req.method === "GET" && pathname === "/api/sessions") {
      return sendJson(res, 200, { sessions: store.listSessions().slice(0, 20) });
    }

    // Create call session from booking link
    if (req.method === "POST" && pathname === "/api/sessions") {
      const body = await readJsonBody(req);
      const slug = String(body.expertSlug ?? "");
      const expert = store.getExpertBySlug(slug);
      if (!expert) return sendJson(res, 404, { error: "Expert booking link not found" });

      const session = store.createSession({
        expert,
        callerName: String(body.callerName ?? "Caller"),
        budgetCapTokens: Number(body.budgetCapTokens ?? expert.ratePerMinute),
        paymentMode: body.paymentMode === "browser_wasm" ? "browser_wasm" : "node_rpc",
      });

      await syncSessionChannelState(session);
      store.save();
      return sendJson(res, 201, { session });
    }

    // Get session / receipt
    const sessionMatch = pathname.match(/^\/api\/sessions\/([^/]+)$/);
    if (req.method === "GET" && sessionMatch) {
      const session = store.getSession(decodeURIComponent(sessionMatch[1]));
      if (!session) return sendJson(res, 404, { error: "Session not found" });
      return sendJson(res, 200, { session });
    }

    // Top up session spending cap & optionally resume
    const topupMatch = pathname.match(/^\/api\/sessions\/([^/]+)\/topup$/);
    if (req.method === "POST" && topupMatch) {
      const session = store.getSession(decodeURIComponent(topupMatch[1]));
      if (!session) return sendJson(res, 404, { error: "Session not found" });
      const body = await readJsonBody(req);
      const addTokens = Math.max(session.tickAmountTokens, Number(body.addTokens ?? session.ratePerMinute));
      session.budgetCapTokens = Number((session.budgetCapTokens + addTokens).toFixed(6));
      store.save();

      const room = rooms.get(session.id);
      if (room) {
        broadcast(room, { type: "session-updated", session });
        if (session.status === "paused_low_balance" || session.status === "paused_payment_failed") {
          await startOrResumeCall(room, session);
        }
      }

      return sendJson(res, 200, { session });
    }

    // Start / resume metered call via REST (works even when WS proxy is unavailable)
    const startMatch = pathname.match(/^\/api\/sessions\/([^/]+)\/start$/);
    if (req.method === "POST" && startMatch) {
      const session = store.getSession(decodeURIComponent(startMatch[1]));
      if (!session) return sendJson(res, 404, { error: "Session not found" });
      const room = getOrCreateRoom(session.id);
      await startOrResumeCall(room, session);
      return sendJson(res, 200, { session });
    }

    // Pause metered call via REST
    const pauseMatch = pathname.match(/^\/api\/sessions\/([^/]+)\/pause$/);
    if (req.method === "POST" && pauseMatch) {
      const session = store.getSession(decodeURIComponent(pauseMatch[1]));
      if (!session) return sendJson(res, 404, { error: "Session not found" });
      const body = await readJsonBody(req);
      const room = getOrCreateRoom(session.id);
      pauseCall(
        room,
        session,
        "paused_low_balance",
        `Paused by ${String(body.role ?? "participant")}.`
      );
      return sendJson(res, 200, { session });
    }

    // End metered call via REST
    const endMatch = pathname.match(/^\/api\/sessions\/([^/]+)\/end$/);
    if (req.method === "POST" && endMatch) {
      const session = store.getSession(decodeURIComponent(endMatch[1]));
      if (!session) return sendJson(res, 404, { error: "Session not found" });
      const body = await readJsonBody(req);
      const room = getOrCreateRoom(session.id);
      endCall(room, session, String(body.role ?? "participant"));
      return sendJson(res, 200, { session });
    }

    // Cooperative channel close / L1 cash-out for Expert
    const cashoutMatch = pathname.match(/^\/api\/sessions\/([^/]+)\/cashout$/);
    if (req.method === "POST" && cashoutMatch) {
      const session = store.getSession(decodeURIComponent(cashoutMatch[1]));
      if (!session) return sendJson(res, 404, { error: "Session not found" });
      if (!session.channelId) {
        return sendJson(res, 400, { error: "No Fiber channel associated with this session." });
      }
      const body = await readJsonBody(req);
      const expert = store.getExpertBySlug(session.expertSlug);
      const activeExpertFiber = expert?.expertRpcUrl
        ? new FiberRpcClient(expert.expertRpcUrl, "custom-expert-fnn")
        : expertFiber;

      const expertInfo = await activeExpertFiber.nodeInfo();
      const closeScript = {
        ...expertInfo.default_funding_lock_script,
        ...(typeof body.lockArgs === "string" && body.lockArgs.startsWith("0x")
          ? { args: body.lockArgs }
          : {}),
      };

      const shutdownRes = await activeExpertFiber.shutdownChannel({
        channelId: session.channelId,
        closeScript,
      });

      let txHash = shutdownRes?.tx_hash ?? null;
      if (!txHash) {
        await new Promise((r) => setTimeout(r, 1200));
        const channels = await activeExpertFiber.listChannels();
        const found = channels.find((c) => c.channel_id === session.channelId) as
          | (typeof channels[number] & { shutdown_transaction_hash?: string | null })
          | undefined;
        txHash = found?.shutdown_transaction_hash ?? null;
      }

      session.settlementTxHash = txHash;
      session.settledOnChainAt = new Date().toISOString();
      store.save();

      return sendJson(res, 200, { session, txHash });
    }

    return sendJson(res, 404, { error: "Not found" });
  } catch (err) {
    console.error("HTTP error:", err);
    return sendJson(res, 500, {
      error: err instanceof Error ? err.message : "Internal server error",
    });
  }
});

const wss = new WebSocketServer({ server, path: "/ws" });

wss.on("connection", (ws, req) => {
  const url = new URL(req.url ?? "/ws", `http://localhost:${PORT}`);
  const sessionId = url.searchParams.get("sessionId") ?? "";
  const role = (url.searchParams.get("role") === "expert" ? "expert" : "caller") as PeerRole;
  const name = url.searchParams.get("name") ?? (role === "expert" ? "Expert" : "Caller");

  const session = store.getSession(sessionId);
  if (!session) {
    ws.send(JSON.stringify({ type: "error", message: "Session not found" }));
    ws.close();
    return;
  }

  const room = getOrCreateRoom(sessionId);
  const client: RoomClient = { ws, role, name };
  room.clients.add(client);

  // Send initial snapshot
  ws.send(
    JSON.stringify({
      type: "session-snapshot",
      session,
      presence: getPresence(room),
    })
  );

  // Notify peer of arrival
  broadcast(
    room,
    {
      type: "peer-joined",
      role,
      name,
      presence: getPresence(room),
    },
    ws
  );

  ws.on("message", async (raw) => {
    try {
      const msg = JSON.parse(raw.toString("utf-8")) as Record<string, unknown>;
      const type = String(msg.type ?? "");

      switch (type) {
        case "webrtc-offer":
        case "webrtc-answer":
        case "webrtc-ice":
        case "media-state":
          broadcast(room, { ...msg, fromRole: role }, ws);
          break;

        case "start-call":
          await startOrResumeCall(room, session);
          break;

        case "pause-call":
          pauseCall(room, session, "paused_low_balance", `Paused by ${role}.`);
          break;

        case "end-call":
          endCall(room, session, role);
          break;

        case "invoice-paid":
          await handleBrowserInvoicePaid(
            room,
            session,
            String(msg.paymentHash ?? ""),
            Number(msg.feeTokens ?? 0)
          );
          break;

        case "invoice-failed":
          pauseCall(
            room,
            session,
            "paused_payment_failed",
            String(msg.error ?? "Browser Fiber payment failed")
          );
          break;
      }
    } catch (err) {
      console.error("WS message error:", err);
    }
  });

  ws.on("close", () => {
    room.clients.delete(client);
    broadcast(room, {
      type: "peer-left",
      role,
      name,
      presence: getPresence(room),
    });
  });
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`Clocked signaling & Fiber streaming server listening on http://0.0.0.0:${PORT}`);
  console.log(`  Caller Fiber RPC: ${CALLER_FIBER_RPC_URL}`);
  console.log(`  Expert Fiber RPC: ${EXPERT_FIBER_RPC_URL}`);
});
