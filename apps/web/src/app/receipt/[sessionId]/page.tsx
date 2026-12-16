"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import {
  ArrowLeft,
  CheckCircle2,
  Download,
  ExternalLink,
  Printer,
  ShieldCheck,
} from "lucide-react";
import { Navbar } from "@/components/Navbar";
import {
  apiFetch,
  formatDuration,
  formatTokens,
  pudgeExplorerTxUrl,
  shortHash,
  type CallSession,
} from "@/lib/api";

export default function ReceiptPage() {
  const params = useParams<{ sessionId: string }>();
  const sessionId = params.sessionId;
  const [session, setSession] = useState<CallSession | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const res = await apiFetch<{ session: CallSession }>(
          `/api/sessions/${encodeURIComponent(sessionId)}`
        );
        if (active) setSession(res.session);
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : "Receipt not found");
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [sessionId]);

  function downloadProofJson() {
    if (!session) return;
    const blob = new Blob([JSON.stringify(session, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `clocked-receipt-${session.id}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-[#FAF9F6]">
        <Navbar />
        <div className="mx-auto max-w-3xl px-4 py-20 text-center text-sm text-[#57544E]">
          Loading Fiber settlement receipt…
        </div>
      </div>
    );
  }

  if (!session) {
    return (
      <div className="min-h-screen bg-[#FAF9F6]">
        <Navbar />
        <div className="mx-auto max-w-xl px-4 py-20 text-center">
          <h1 className="font-serif text-3xl text-[#141413]">Receipt not found</h1>
          <p className="mt-2 text-sm text-[#57544E]">{error}</p>
          <Link
            href="/"
            className="mt-5 inline-flex items-center gap-2 rounded-lg bg-[#141413] px-4 py-2 text-sm font-medium text-white"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to Clocked
          </Link>
        </div>
      </div>
    );
  }

  const settledTicks = session.ticks.filter((t) => t.status === "settled");
  const avgLatency =
    settledTicks.length > 0
      ? Math.round(settledTicks.reduce((acc, t) => acc + t.latencyMs, 0) / settledTicks.length)
      : 0;

  return (
    <div className="min-h-screen bg-[#FAF9F6] text-[#141413]">
      <Navbar />

      <main className="mx-auto max-w-4xl px-4 py-10 sm:px-6 sm:py-14">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#57544E] hover:text-[#141413]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Clocked
          </Link>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={downloadProofJson}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E6E3DC] bg-white px-3 py-1.5 text-xs font-medium text-[#141413] hover:bg-[#FAF9F6]"
            >
              <Download className="h-3.5 w-3.5" />
              Export JSON Proof
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#141413] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#2C2C2A]"
            >
              <Printer className="h-3.5 w-3.5" />
              Print Receipt
            </button>
          </div>
        </div>

        <div className="rounded-2xl border border-[#E6E3DC] bg-white p-6 shadow-[0_2px_10px_rgba(0,0,0,0.03)] sm:p-8">
          {/* Header */}
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#F0EDE6] pb-6">
            <div>
              <div className="inline-flex items-center gap-1.5 rounded bg-[#0D7A5F]/10 px-2.5 py-1 font-mono text-[11px] font-medium text-[#0D7A5F]">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Verified Fiber Network Receipt
              </div>
              <h1 className="mt-3 font-serif text-4xl tracking-tight text-[#141413]">
                {session.callerName} → {session.expertName}
              </h1>
              <p className="mt-1 text-sm text-[#57544E]">
                {session.expertTitle} · Session <span className="font-mono">{session.id}</span>
              </p>
            </div>

            <div className="text-right">
              <div className="font-mono text-3xl font-semibold tabular-nums text-[#0D7A5F]">
                {formatTokens(session.totalPaidTokens, session.asset)}
              </div>
              <div className="mt-0.5 font-mono text-xs text-[#57544E]">
                {settledTicks.length} settled ticks · avg {avgLatency}ms
              </div>
            </div>
          </div>

          {/* Summary Grid */}
          <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-xl border border-[#E6E3DC] bg-[#FAF9F6] p-3.5">
              <div className="text-[11px] uppercase tracking-wider text-[#8A867E]">Call Duration</div>
              <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-[#141413]">
                {formatDuration(session.elapsedSeconds)}
              </div>
            </div>
            <div className="rounded-xl border border-[#E6E3DC] bg-[#FAF9F6] p-3.5">
              <div className="text-[11px] uppercase tracking-wider text-[#8A867E]">
                Billed Seconds
              </div>
              <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-[#141413]">
