import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import type { AssetKind } from "./fiber.js";

export interface ExpertProfile {
  id: string;
  slug: string;
  name: string;
  title: string;
  bio: string;
  asset: AssetKind;
  ratePerMinute: number; // e.g., 6 CKB/min or 1.2 RUSD/min
  tickIntervalSec: number; // default 10s
  expertRpcUrl?: string; // optional custom Fiber node RPC URL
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

export type SessionStatus =
  | "waiting"
  | "active"
  | "paused_low_balance"
  | "paused_payment_failed"
  | "ended";

export type PaymentMode = "node_rpc" | "browser_wasm";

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

interface PersistedData {
  experts: Record<string, ExpertProfile>;
  sessions: Record<string, CallSession>;
}

const DATA_DIR = path.resolve(process.cwd(), "data");
const DATA_FILE = path.join(DATA_DIR, "clocked-store.json");

const DEFAULT_EXPERTS: ExpertProfile[] = [
  {
    id: "exp_amara",
    slug: "amara-ckb-auditor",
    name: "Amara Okafor",
    title: "CKB & Fiber Protocol Engineer",
    bio: "Smart contract reviews, xUDT cell architecture, and Fiber payment channel debugging. Pay only for the seconds we spend solving your blocker.",
    asset: "CKB",
    ratePerMinute: 6,
    tickIntervalSec: 10,
    createdAt: "2026-12-15T12:00:00.000Z",
  },
  {
    id: "exp_kenji",
    slug: "kenji-rust-tutor",
    name: "Kenji Takahashi",
    title: "Systems & Rust Mentor",
    bio: "Live pair programming for Rust async, WASM builds, and zero-copy serialization. Hang up the moment your bug is fixed.",
    asset: "CKB",
    ratePerMinute: 3,
    tickIntervalSec: 10,
    createdAt: "2026-12-15T12:05:00.000Z",
  },
  {
