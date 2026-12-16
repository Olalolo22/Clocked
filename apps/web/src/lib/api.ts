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
