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

interface PersistedData {
  experts: Record<string, ExpertProfile>;
  sessions: Record<string, CallSession>;
}

const DATA_DIR = path.resolve(process.env.CLOCKED_DATA_DIR || path.join(process.cwd(), "data"));
const DATA_FILE = path.join(DATA_DIR, "clocked-store.json");

const DEFAULT_EXPERTS: ExpertProfile[] = [
  {
    id: "exp_amara",
    slug: "amara-french-tutor",
    name: "Amara Okafor",
    title: "French Language Tutor",
    bio: "Practice French conversation, pronunciation, or grammar in a live one-on-one session. End the call when your questions are answered.",
    asset: "CKB",
    ratePerMinute: 6,
    tickIntervalSec: 10,
    createdAt: "2026-12-15T12:10:00.000Z",
  },
  {
    id: "exp_zara",
    slug: "zara-nutrition-fitness",
    name: "Zara Mensah",
    title: "Nutrition & Fitness Specialist",
    bio: "Discuss general nutrition habits, workout planning, and fitness goals. Get focused guidance in a short live consultation.",
    asset: "RUSD",
    ratePerMinute: 0.6,
    tickIntervalSec: 10,
    createdAt: "2026-12-15T12:05:00.000Z",
  },
  {
    id: "exp_kenji",
    slug: "lena-german-tutor",
    name: "Lena Weber",
    title: "German Language Tutor",
    bio: "Practice everyday German, clarify grammar, or prepare for a conversation with a one-on-one tutor.",
    asset: "CKB",
    ratePerMinute: 3,
    tickIntervalSec: 10,
    createdAt: "2026-12-15T12:00:00.000Z",
  },
];


/** Refresh only untouched legacy demo profiles. Keep their slugs for existing links. */
const LEGACY_DEMO_PROFILES = [
  {
    id: "exp_amara",
    slug: "amara-ckb-auditor",
    name: "Amara Okafor",
    title: "CKB & Fiber Protocol Engineer",
    bio: "Smart contract reviews, xUDT cell architecture, and Fiber payment channel debugging. Pay only for the 10-second intervals we spend solving your blocker.",
    asset: "CKB",
    ratePerMinute: 6,
    tickIntervalSec: 10,
    createdAt: "2026-12-15T12:10:00.000Z",
  },
  {
    id: "exp_zara",
    slug: "zara-product-design",
    name: "Zara Mensah",
    title: "Fintech Product & UX Advisor",
    bio: "Rapid pitch deck critiques, onboarding teardowns, and stablecoin checkout flows billed in RUSD via Browser Fiber WASM channels.",
    asset: "RUSD",
    ratePerMinute: 0.6,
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
] as const;

function refreshLegacyDemoProfiles(experts: Record<string, ExpertProfile>): boolean {
  let changed = false;
  for (const legacy of LEGACY_DEMO_PROFILES) {
    const current = experts[legacy.slug];
    if (!current || current.expertRpcUrl ||
      !Object.entries(legacy).every(([key, value]) =>
        key === "createdAt" ||
        (key === "bio" && (
          (legacy.id === "exp_amara" && current.bio === "Smart contract reviews, xUDT cell architecture, and Fiber payment channel debugging. Pay only for the seconds we spend solving your blocker.") ||
          (legacy.id === "exp_zara" && current.bio === "Rapid pitch deck critiques, onboarding teardowns, and stablecoin checkout flows billed in RUSD over Fiber channels.")
        )) ||
        current[key as keyof ExpertProfile] === value
      )) {
      continue;
    }
    const replacement = DEFAULT_EXPERTS.find((profile) => profile.id === legacy.id);
    if (!replacement) continue;
    experts[legacy.slug] = {
      ...current,
      name: replacement.name,
      title: replacement.title,
      bio: replacement.bio,
    };
    changed = true;
  }
  return changed;
}

class Store {
  private data: PersistedData = { experts: {}, sessions: {} };

  constructor() {
    this.load();
  }

  private load() {
    try {
      if (fs.existsSync(DATA_FILE)) {
        const raw = fs.readFileSync(DATA_FILE, "utf-8");
        const parsed = JSON.parse(raw) as PersistedData;
        this.data = {
          experts: parsed.experts ?? {},
          sessions: parsed.sessions ?? {},
        };
      }
    } catch {
      this.data = { experts: {}, sessions: {} };
    }

    if (refreshLegacyDemoProfiles(this.data.experts)) {
      this.save();
    }

    if (Object.keys(this.data.experts).length === 0) {
      for (const exp of DEFAULT_EXPERTS) {
        this.data.experts[exp.slug] = exp;
      }
      this.save();
    }
  }

  save() {
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.writeFileSync(DATA_FILE, JSON.stringify(this.data, null, 2));
    } catch (err) {
      console.error("Failed to persist store:", err);
    }
  }

  listExperts(): ExpertProfile[] {
    return Object.values(this.data.experts).sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt)
    );
  }

  getExpertBySlug(slug: string): ExpertProfile | undefined {
    return this.data.experts[slug];
  }

  createExpert(input: {
    name: string;
    title: string;
    bio: string;
    asset: AssetKind;
    ratePerMinute: number;
    tickIntervalSec?: number;
    expertRpcUrl?: string;
  }): ExpertProfile {
    const baseSlug = input.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 28);
    const suffix = crypto.randomBytes(2).toString("hex");
    const slug = `${baseSlug || "expert"}-${suffix}`;

    const expert: ExpertProfile = {
      id: "exp_" + crypto.randomBytes(4).toString("hex"),
      slug,
      name: input.name.trim(),
      title: input.title.trim() || "Independent Expert",
      bio:
        input.bio.trim() ||
        "Live 1-on-1 metered consultation settled every 10 seconds over Nervos Fiber Network.",
      asset: input.asset === "RUSD" ? "RUSD" : "CKB",
      ratePerMinute: Math.max(0.06, Number(input.ratePerMinute) || 6),
      tickIntervalSec: Math.max(5, Math.min(60, Math.round(input.tickIntervalSec ?? 10))),
      expertRpcUrl: input.expertRpcUrl?.trim() || undefined,
      createdAt: new Date().toISOString(),
    };

    this.data.experts[slug] = expert;
    this.save();
    return expert;
  }

  createSession(input: {
    expert: ExpertProfile;
    callerName: string;
    budgetCapTokens: number;
    paymentMode: PaymentMode;
  }): CallSession {
    const id = "clk_" + crypto.randomBytes(5).toString("hex");
    const tickAmountTokens = Number(
      ((input.expert.ratePerMinute / 60) * input.expert.tickIntervalSec).toFixed(6)
    );
    const session: CallSession = {
      id,
      expertId: input.expert.id,
      expertSlug: input.expert.slug,
      expertName: input.expert.name,
      expertTitle: input.expert.title,
      callerName: input.callerName.trim() || "Caller",
      asset: input.expert.asset,
      ratePerMinute: input.expert.ratePerMinute,
      tickIntervalSec: input.expert.tickIntervalSec,
      tickAmountTokens,
      budgetCapTokens: Math.max(tickAmountTokens, Number(input.budgetCapTokens) || tickAmountTokens * 6),
      paymentMode: input.paymentMode === "browser_wasm" ? "browser_wasm" : "node_rpc",
      status: "waiting",
      elapsedSeconds: 0,
      billedSeconds: 0,
      totalPaidTokens: 0,
      totalFeesTokens: 0,
      ticks: [],
      createdAt: new Date().toISOString(),
    };

    this.data.sessions[id] = session;
    this.save();
    return session;
  }

  getSession(id: string): CallSession | undefined {
    return this.data.sessions[id];
  }

  listSessions(): CallSession[] {
    return Object.values(this.data.sessions).sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt)
    );
  }
}

export const store = new Store();
