"use client";

import { useEffect, useRef } from "react";
import { FiberNodeButton, useFiberNode, useFiberPayment, type UdtAsset } from "@fiber-pay/react";
import { Cpu } from "lucide-react";
import type { AssetKind } from "@/lib/api";

const RUSD_SCRIPT = {
  code_hash: "0x1142755a044bf2ee358cba9f2da187ce928c91cd4dc8692ded0337efa677d21a",
  hash_type: "type",
  args: "0x878fcc6f1f08d48e87bb1c3b3d5083f23f8a39c5d5c764f253b55b998526439b",
} as const;

interface PendingInvoice {
  tickNumber: number;
  invoiceAddress: string;
  paymentHash: string;
  amountTokens: number;
  asset: AssetKind;
}

interface BrowserWasmAutoPayerProps {
  asset: AssetKind;
  pendingInvoice: PendingInvoice | null;
  onPaid: (paymentHash: string, feeTokens: number) => void;
  onFailed: (paymentHash: string, error: string) => void;
}

export function BrowserWasmAutoPayer({
  asset,
  pendingInvoice,
  onPaid,
  onFailed,
}: BrowserWasmAutoPayerProps) {
  const fiber = useFiberNode({
    network: "testnet",
    walletId: "clocked-browser-wasm-v1",
    nodeConfig: {
      udtWhitelist: [
        {
          name: "RUSD",
          script: RUSD_SCRIPT,
          cellDeps: [
            {
              typeId: {
                code_hash:
                  "0x00000000000000000000000000000000000000000000000000545950455f4944",
                hash_type: "type",
                args: "0x97d30b723c0b2c66e9cb8d4d0df4ab5d7222cbb00d4a9a2055ce2e5d7f0d8b0f",
              },
            },
          ],
          autoAcceptAmount: "1000000000",
        },
      ],
    },
  });

  const udtAsset: UdtAsset =
    asset === "RUSD" ? { kind: "udt", name: "RUSD", script: RUSD_SCRIPT } : { kind: "ckb" };

  const { payInvoice } = useFiberPayment(fiber.node, {
    network: "testnet",
    asset: udtAsset,
  });

  const handledHashRef = useRef<string | null>(null);

  useEffect(() => {
    if (!pendingInvoice) return;
    if (handledHashRef.current === pendingInvoice.paymentHash) return;
    handledHashRef.current = pendingInvoice.paymentHash;

    if (fiber.state !== "running" || !fiber.node) {
      onFailed(
        pendingInvoice.paymentHash,
        "Browser Fiber WASM node is not connected. Connect your browser node first."
      );
      return;
    }

    (async () => {
      try {
        const res = await payInvoice(pendingInvoice.invoiceAddress);
        const feeHex = (res as { fee?: string } | undefined)?.fee;
        const feeTokens = feeHex ? Number(BigInt(feeHex)) / 1e8 : 0;
        onPaid(pendingInvoice.paymentHash, feeTokens);
      } catch (err) {
        onFailed(
          pendingInvoice.paymentHash,
          err instanceof Error ? err.message : "Browser Fiber payment failed"
        );
      }
    })();
  }, [pendingInvoice, fiber.state, fiber.node, payInvoice, onPaid, onFailed]);

  return (
    <div className="rounded-xl border border-[#E6E3DC] bg-white p-4">
      <div className="mb-2 flex items-center justify-between">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-[#141413]">
          <Cpu className="h-3.5 w-3.5 text-[#0D7A5F]" />
          Browser Fiber WASM Auto-Pay
        </div>
        <span className="font-mono text-[11px] text-[#57544E]">{fiber.state}</span>
      </div>
      <p className="mb-3 text-[11px] leading-relaxed text-[#57544E]">
        Connect your browser node to automatically settle each 10-second Fiber invoice directly from
        this tab.
      </p>
      <FiberNodeButton
        fiber={fiber}
        network="testnet"
        strategy="passkey"
        passkeyUsername="Clocked Caller"
        asset={udtAsset}
      />
    </div>
  );
}
