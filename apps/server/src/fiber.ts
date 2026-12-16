import crypto from "node:crypto";

export type AssetKind = "CKB" | "RUSD";

export interface UdtTypeScript {
  code_hash: string;
  hash_type: "type" | "data" | "data1" | "data2";
  args: string;
}

/**
 * Official CKB Pudge Testnet RUSD xUDT Type Script
 * Matches nervosnetwork/fiber config/testnet/config.yml
 */
export const TESTNET_RUSD_SCRIPT: UdtTypeScript = {
  code_hash: "0x1142755a044bf2ee358cba9f2da187ce928c91cd4dc8692ded0337efa677d21a",
  hash_type: "type",
  args: "0x878fcc6f1f08d48e87bb1c3b3d5083f23f8a39c5d5c764f253b55b998526439b",
};

export const TESTNET_PUBLIC_NODES = {
  node1: {
    pubkey: "02b6d4e3ab86a2ca2fad6fae0ecb2e1e559e0b911939872a90abdda6d20302be71",
    label: "Fiber Testnet Relay 1",
  },
  node2: {
    pubkey: "0291a6576bd5a94bd74b27080a48340875338fff9f6d6361fe6b8db8d0d1912fcc",
    label: "Fiber Testnet Relay 2",
  },
};

export const ASSET_DECIMALS = 8;
export const BASE_UNITS_PER_TOKEN = 100_000_000n; // 1e8 shannons per CKB / base units per RUSD

export interface FiberChannel {
  channel_id: string;
  is_public: boolean;
  is_acceptor: boolean;
  channel_outpoint: string | null;
  pubkey: string;
  funding_udt_type_script: UdtTypeScript | null;
  state: {
    state_name: string;
    state_flags?: string[];
  };
  local_balance: string;
  offered_tlc_balance: string;
  remote_balance: string;
  received_tlc_balance: string;
  enabled: boolean;
  created_at: string;
}

export interface FiberNodeInfo {
  version: string;
  pubkey: string;
  node_name?: string;
  addresses: string[];
  chain_hash: string;
  channel_count: string;
  pending_channel_count: string;
  peers_count: string;
  default_funding_lock_script: UdtTypeScript;
  udt_cfg_infos: Array<{
    name: string;
    script: UdtTypeScript;
    auto_accept_amount?: string;
  }>;
}

export interface FiberInvoiceResult {
  invoice_address: string;
  invoice: {
    currency: string;
    amount?: string;
    data: {
      timestamp: string;
      payment_hash: string;
      attrs: unknown[];
    };
  };
  payment_preimage: string;
}

export interface FiberPaymentResult {
  payment_hash: string;
  status: "Created" | "Inflight" | "Success" | "Failed";
  created_at: string;
  last_updated_at: string;
  failed_error?: string | null;
  fee: string;
  latencyMs?: number;
}

export function tokensToHexBaseUnits(amount: number): string {
  const baseUnits = BigInt(Math.max(1, Math.round(amount * 1e8)));
  return "0x" + baseUnits.toString(16);
}

export function hexBaseUnitsToTokens(hex: string | undefined | null): number {
  if (!hex) return 0;
  try {
    return Number(BigInt(hex)) / 1e8;
  } catch {
    return 0;
  }
}

export function extractFundingTxHash(outpoint: string | null | undefined): string | null {
  if (!outpoint || !outpoint.startsWith("0x") || outpoint.length < 66) return null;
  return outpoint.slice(0, 66);
}

export function isRusdChannel(ch: FiberChannel): boolean {
  const udt = ch.funding_udt_type_script;
  if (!udt) return false;
  return (
    udt.code_hash.toLowerCase() === TESTNET_RUSD_SCRIPT.code_hash.toLowerCase() &&
    udt.args.toLowerCase() === TESTNET_RUSD_SCRIPT.args.toLowerCase()
  );
}

export function getChannelAsset(ch: FiberChannel): AssetKind | "OTHER" {
  if (!ch.funding_udt_type_script) return "CKB";
  return isRusdChannel(ch) ? "RUSD" : "OTHER";
}

export class FiberRpcClient {
  constructor(public readonly rpcUrl: string, public readonly label: string) {}

  async call<T = unknown>(method: string, params: unknown[] = []): Promise<T> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15_000);
    try {
      const res = await fetch(this.rpcUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: Date.now() + Math.floor(Math.random() * 1000),
          jsonrpc: "2.0",
          method,
          params,
        }),
        signal: controller.signal,
      });

      if (!res.ok) {
        throw new Error(`Fiber RPC HTTP ${res.status} on ${this.label} (${method})`);
      }

      const json = (await res.json()) as {
        result?: T;
        error?: { code: number; message: string; data?: unknown };
      };

      if (json.error) {
        throw new Error(
          `Fiber RPC error [${json.error.code}] on ${this.label}.${method}: ${json.error.message}`
        );
      }

      return json.result as T;
    } finally {
      clearTimeout(timeout);
    }
  }

  async nodeInfo(): Promise<FiberNodeInfo> {
    return this.call<FiberNodeInfo>("node_info", []);
  }

  async listChannels(pubkey?: string): Promise<FiberChannel[]> {
    const res = await this.call<{ channels: FiberChannel[] }>("list_channels", [
      pubkey ? { pubkey } : {},
    ]);
    return res.channels ?? [];
  }

  async connectPeer(addressOrPubkey: { address?: string; pubkey?: string }): Promise<void> {
    await this.call("connect_peer", [addressOrPubkey]);
  }

  async openChannel(opts: {
    pubkey: string;
    fundingAmountTokens: number;
    asset: AssetKind;
    isPublic?: boolean;
  }): Promise<{ temporary_channel_id: string }> {
    const param: Record<string, unknown> = {
      pubkey: opts.pubkey,
      funding_amount: tokensToHexBaseUnits(opts.fundingAmountTokens),
      public: opts.isPublic ?? true,
    };
    if (opts.asset === "RUSD") {
      param.funding_udt_type_script = TESTNET_RUSD_SCRIPT;
    }
    return this.call<{ temporary_channel_id: string }>("open_channel", [param]);
  }

  async newInvoice(opts: {
    amountTokens: number;
    asset: AssetKind;
    description: string;
    expirySeconds?: number;
  }): Promise<FiberInvoiceResult> {
    const preimage = "0x" + crypto.randomBytes(32).toString("hex");
    const param: Record<string, unknown> = {
      amount: tokensToHexBaseUnits(opts.amountTokens),
      currency: "Fibt",
      description: opts.description,
      expiry: "0x" + (opts.expirySeconds ?? 300).toString(16),
      final_cltv: "0x28",
      payment_preimage: preimage,
      hash_algorithm: "sha256",
    };
    if (opts.asset === "RUSD") {
      param.udt_type_script = TESTNET_RUSD_SCRIPT;
    }
    const result = await this.call<Omit<FiberInvoiceResult, "payment_preimage">>(
      "new_invoice",
      [param]
    );
    return {
      ...result,
      payment_preimage: preimage,
    };
  }

  async sendPaymentAndWait(invoiceAddress: string, timeoutMs = 15_000): Promise<FiberPaymentResult> {
    const t0 = Date.now();
    const initial = await this.call<FiberPaymentResult>("send_payment", [
      { invoice: invoiceAddress },
    ]);

    let current = initial;
    while (
      (current.status === "Created" || current.status === "Inflight") &&
      Date.now() - t0 < timeoutMs
    ) {
      await new Promise((r) => setTimeout(r, 150));
      current = await this.call<FiberPaymentResult>("get_payment", [
        { payment_hash: initial.payment_hash },
      ]);
    }

    return {
      ...current,
      latencyMs: Date.now() - t0,
    };
  }

  async getPayment(paymentHash: string): Promise<FiberPaymentResult> {
    return this.call<FiberPaymentResult>("get_payment", [{ payment_hash: paymentHash }]);
  }

  async getInvoice(paymentHash: string): Promise<{
    invoice_address: string;
    status: "Open" | "Received" | "Paid" | "Expired" | "Cancelled";
  }> {
    return this.call("get_invoice", [{ payment_hash: paymentHash }]);
  }

  async shutdownChannel(opts: {
    channelId: string;
    closeScript: UdtTypeScript;
    feeRate?: string;
  }): Promise<{ tx_hash?: string }> {
    return this.call("shutdown_channel", [
      {
        channel_id: opts.channelId,
        close_script: opts.closeScript,
        fee_rate: opts.feeRate ?? "0x3FC",
      },
    ]);
  }
}
