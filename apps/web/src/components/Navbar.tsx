"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Clock, ExternalLink, Radio, ShieldCheck, Wallet } from "lucide-react";
import { apiFetch, pudgeExplorerTxUrl, shortHash, type HealthResponse } from "@/lib/api";

interface NavbarProps {
  onOpenWasmDrawer?: () => void;
}

export function Navbar({ onOpenWasmDrawer }: NavbarProps) {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [showInspector, setShowInspector] = useState(false);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const res = await apiFetch<HealthResponse>("/api/health");
        if (active) setHealth(res);
      } catch {
        if (active) setHealth(null);
      }
    };
    void load();
    const id = setInterval(load, 12_000);
    return () => {
      active = false;
      clearInterval(id);
    };
  }, []);

  const callerOnline = health?.nodes.caller.online ?? false;
  const expertOnline = health?.nodes.expert.online ?? false;
  const bothOnline = callerOnline && expertOnline;
  const readyChannel = health?.nodes.caller.channels.find((c) => c.state === "ChannelReady");

  return (
    <header className="sticky top-0 z-40 border-b border-[#E6E3DC] bg-[#FAF9F6]/90 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
        <Link href="/" className="flex items-center gap-2.5 group">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#141413] text-[#FAF9F6] transition-transform group-hover:scale-105">
            <Clock className="h-4 w-4" />
          </span>
          <span className="text-lg font-semibold tracking-tight text-[#141413]">Clocked</span>
          <span className="hidden rounded border border-[#E6E3DC] bg-[#F3F1EC] px-2 py-0.5 font-mono text-[11px] font-medium text-[#57544E] sm:inline-block">
            Fiber Testnet
          </span>
        </Link>

        <div className="flex items-center gap-2.5">
          <div className="relative">
            <button
              type="button"
              id="fiber-status-button"
              onClick={() => setShowInspector((v) => !v)}
              className="flex items-center gap-2 rounded-lg border border-[#E6E3DC] bg-white px-3 py-1.5 text-xs font-medium text-[#141413] shadow-[0_1px_2px_rgba(0,0,0,0.03)] transition hover:border-[#CFCBC2]"
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  bothOnline ? "bg-[#0D7A5F]" : "bg-[#B85D19]"
                }`}
              />
              <span className="hidden sm:inline">
                {bothOnline
                  ? `Fiber v${health?.nodes.caller.version ?? "0.10"} · ${
                      health?.nodes.caller.ckbLocalBalance?.toFixed(1) ?? "0"
                    } CKB`
                  : "Checking Fiber nodes…"}
              </span>
              <span className="sm:hidden">{bothOnline ? "Live" : "Offline"}</span>
