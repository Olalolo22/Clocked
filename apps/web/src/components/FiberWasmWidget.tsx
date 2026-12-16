"use client";

import { useState } from "react";
import { FiberNodeButton, NodeInfoPanel, useFiberNode, type UdtAsset } from "@fiber-pay/react";
import { X, Cpu, ShieldAlert } from "lucide-react";

const RUSD_SCRIPT = {
  code_hash: "0x1142755a044bf2ee358cba9f2da187ce928c91cd4dc8692ded0337efa677d21a",
  hash_type: "type",
  args: "0x878fcc6f1f08d48e87bb1c3b3d5083f23f8a39c5d5c764f253b55b998526439b",
} as const;

const RUSD_ASSET: UdtAsset = {
  kind: "udt",
  name: "RUSD",
  script: RUSD_SCRIPT,
};

interface FiberWasmWidgetProps {
  open: boolean;
  onClose: () => void;
}

export function FiberWasmWidget({ open, onClose }: FiberWasmWidgetProps) {
  const [strategy, setStrategy] = useState<"passkey" | "password">("password");
  const [password, setPassword] = useState("clocked-testnet-pass");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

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

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/30 backdrop-blur-[2px]">
      <div className="flex h-full w-full max-w-md flex-col border-l border-[#E6E3DC] bg-[#FAF9F6] shadow-2xl">
        <div className="flex items-center justify-between border-b border-[#E6E3DC] bg-white px-5 py-4">
          <div className="flex items-center gap-2">
            <Cpu className="h-4 w-4 text-[#0D7A5F]" />
            <h2 className="text-sm font-semibold text-[#141413]">
              Browser Fiber WASM Node
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1 text-[#57544E] hover:bg-[#F3F1EC] hover:text-[#141413]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          <p className="text-xs leading-relaxed text-[#57544E]">
            Run a full self-custodial <span className="font-mono text-[#141413]">@nervosnetwork/fiber-js</span>{" "}
            WASM node right inside your browser tab with Passkey or password encryption. Open CKB or RUSD channels on Pudge Testnet directly.
          </p>

          <div className="rounded-xl border border-[#E6E3DC] bg-white p-4 space-y-3">
            <div className="flex items-center justify-between text-xs font-medium text-[#141413]">
              <span>Key Unlock Strategy</span>
              <div className="inline-flex rounded-lg border border-[#E6E3DC] bg-[#FAF9F6] p-0.5">
                <button
                  type="button"
                  onClick={() => setStrategy("passkey")}
                  className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition ${
                    strategy === "passkey"
