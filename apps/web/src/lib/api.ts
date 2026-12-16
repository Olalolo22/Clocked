export type AssetKind = "CKB" | "RUSD";
export type PaymentMode = "node_rpc" | "browser_wasm";
export type SessionStatus =
  | "waiting"
  | "active"
  | "paused_low_balance"
  | "paused_payment_failed"
  | "ended";

export interface ExpertProfile {
  id: string;
  slug: string;
  name: string;
  title: string;
  bio: string;
  asset: AssetKind;
  ratePerMinute: number;
  tickIntervalSec: number;
  expertRpcUrl?: string;
  createdAt: string;
}

export interface PaymentTick {
  tickNumber: number;
  amountTokens: number;
  asset: AssetKind;
  invoiceAddress: string;
  paymentHash: string;
  paymentPreimage: string;
  feeTokens: number;
  latencyMs: number;
  status: "pending" | "settled" | "failed";
  error?: string;
  createdAt: string;
  settledAt?: string;
}

export interface CallSession {
  id: string;
  expertId: string;
  expertSlug: string;
  expertName: string;
  expertTitle: string;
  callerName: string;
  asset: AssetKind;
  ratePerMinute: number;
  tickIntervalSec: number;
  tickAmountTokens: number;
  budgetCapTokens: number;
  paymentMode: PaymentMode;
  status: SessionStatus;
  pauseReason?: string;
  elapsedSeconds: number;
  billedSeconds: number;
  totalPaidTokens: number;
  totalFeesTokens: number;
  channelId?: string | null;
  fundingTxHash?: string | null;
  settlementTxHash?: string | null;
  settledOnChainAt?: string | null;
  callerPubkey?: string | null;
  expertPubkey?: string | null;
  callerChannelBalance?: number | null;
  expertChannelBalance?: number | null;
  ticks: PaymentTick[];
  createdAt: string;
  startedAt?: string;
  endedAt?: string;
}

export interface FiberNodeSnapshot {
  online: boolean;
  label: string;
  rpcUrl: string;
  version?: string;
  pubkey?: string;
  peersCount?: number;
  channelCount?: number;
  readyChannelCount?: number;
  ckbLocalBalance?: number;
  rusdLocalBalance?: number;
  error?: string;
  channels: Array<{
    channelId: string;
    asset: AssetKind | "OTHER";
    state: string;
    peerPubkey: string;
    localBalance: number;
    remoteBalance: number;
    fundingTxHash: string | null;
    enabled: boolean;
  }>;
}

export interface HealthResponse {
  status: string;
  network: string;
  nodes: {
    caller: FiberNodeSnapshot;
    expert: FiberNodeSnapshot;
  };
}

export const API_BASE = process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "") || "";

export function getWsUrl(sessionId: string, role: "caller" | "expert", name: string): string {
  const configured = process.env.NEXT_PUBLIC_WS_URL?.replace(/\/$/, "");
  let wsBase = configured;
  if (!wsBase) {
    if (typeof window !== "undefined") {
      const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
      wsBase = `${proto}//${window.location.hostname}:4000`;
    } else {
      wsBase = "ws://localhost:4000";
    }
  }
  const params = new URLSearchParams({ sessionId, role, name });
  return `${wsBase}/ws?${params.toString()}`;
}

export async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
    cache: "no-store",
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data as T;
}

export function formatDuration(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function formatTokens(amount: number, asset: AssetKind): string {
  const decimals = asset === "RUSD" ? 2 : amount < 1 ? 4 : 2;
  return `${amount.toFixed(decimals)} ${asset}`;
}

export function shortHash(hash: string | null | undefined, head = 10, tail = 6): string {
  if (!hash) return "—";
  if (hash.length <= head + tail + 3) return hash;
  return `${hash.slice(0, head)}…${hash.slice(-tail)}`;
}

export function pudgeExplorerTxUrl(txHash: string): string {
  return `https://pudge.explorer.nervos.org/transaction/${txHash}`;
}
