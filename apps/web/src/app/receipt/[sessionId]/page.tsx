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
  const [cashingOut, setCashingOut] = useState(false);
  const [cashoutError, setCashoutError] = useState<string | null>(null);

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

  async function handleCashOut() {
    if (!session) return;
    if (
      !window.confirm(
        "Cooperatively close this Fiber channel on CKB Pudge Testnet and settle balances on-chain to L1?"
      )
    ) {
      return;
    }
    setCashingOut(true);
    setCashoutError(null);
    try {
      const res = await apiFetch<{ session: CallSession; txHash: string | null }>(
        `/api/sessions/${encodeURIComponent(session.id)}/cashout`,
        { method: "POST", body: JSON.stringify({}) }
      );
      setSession(res.session);
    } catch (err) {
      setCashoutError(err instanceof Error ? err.message : "Channel shutdown failed");
    } finally {
      setCashingOut(false);
    }
  }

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
                Billed ({session.tickIntervalSec}s ticks)
              </div>
              <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-[#141413]">
                {session.billedSeconds}s
              </div>
            </div>
            <div className="rounded-xl border border-[#E6E3DC] bg-[#FAF9F6] p-3.5">
              <div className="text-[11px] uppercase tracking-wider text-[#8A867E]">Rate</div>
              <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-[#141413]">
                {formatTokens(session.ratePerMinute, session.asset)}/m
              </div>
            </div>
            <div className="rounded-xl border border-[#E6E3DC] bg-[#FAF9F6] p-3.5">
              <div className="text-[11px] uppercase tracking-wider text-[#8A867E]">
                Total Fiber Fees
              </div>
              <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-[#141413]">
                {session.totalFeesTokens.toFixed(6)}
              </div>
            </div>
          </div>

          {/* On-chain Channel Anchor & L1 Cash-Out */}
          {session.channelId && (
            <div className="mt-6 space-y-2 rounded-xl border border-[#0D7A5F]/25 bg-[#0D7A5F]/5 px-4 py-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-[#0D7A5F]">
                  <ShieldCheck className="h-4 w-4 shrink-0" />
                  <span className="font-mono">
                    Fiber Channel {shortHash(session.channelId, 14, 10)} (CKB Pudge Testnet)
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  {session.fundingTxHash && (
                    <a
                      href={pudgeExplorerTxUrl(session.fundingTxHash)}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 font-mono font-medium text-[#0D7A5F] underline underline-offset-2"
                    >
                      Funding tx
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  )}
                  {!session.settledOnChainAt && (
                    <button
                      id="cashout-l1-button"
                      type="button"
                      disabled={cashingOut}
                      onClick={() => void handleCashOut()}
                      className="rounded-lg bg-[#141413] px-3 py-1.5 font-sans text-[11px] font-semibold text-white transition hover:bg-[#0D7A5F] disabled:opacity-60"
                    >
                      {cashingOut ? "Closing channel…" : "Settle & Cash Out to CKB L1"}
                    </button>
                  )}
                </div>
              </div>

              {session.settledOnChainAt && (
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#0D7A5F]/20 pt-2 font-mono text-[11px] text-[#0D7A5F]">
                  <span>✓ Channel cooperatively closed & settled to L1</span>
                  {session.settlementTxHash && (
                    <a
                      href={pudgeExplorerTxUrl(session.settlementTxHash)}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 underline underline-offset-2"
                    >
                      L1 Settlement tx ({shortHash(session.settlementTxHash, 10, 6)})
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                </div>
              )}

              {cashoutError && (
                <p className="text-[11px] text-[#B42318]">{cashoutError}</p>
              )}
            </div>
          )}

          {/* Tick-by-tick Payment Proofs */}
          <div className="mt-8">
            <h2 className="mb-3 text-xs font-semibold uppercase tracking-wider text-[#57544E]">
              Cryptographic Tick Ledger ({session.ticks.length} off-chain Fiber HTLCs)
            </h2>
            <div className="overflow-x-auto rounded-xl border border-[#E6E3DC]">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#E6E3DC] bg-[#FAF9F6] font-mono text-[11px] text-[#8A867E]">
                  <tr>
                    <th className="px-3.5 py-2.5 font-medium">Tick</th>
                    <th className="px-3.5 py-2.5 font-medium">Amount</th>
                    <th className="px-3.5 py-2.5 font-medium">Payment Hash</th>
                    <th className="px-3.5 py-2.5 font-medium">Preimage Proof</th>
                    <th className="px-3.5 py-2.5 font-medium">Latency</th>
                    <th className="px-3.5 py-2.5 text-right font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F0EDE6] font-mono text-[11px]">
                  {session.ticks.map((tick) => (
                    <tr key={`${tick.tickNumber}-${tick.paymentHash}`}>
                      <td className="px-3.5 py-2.5 font-semibold text-[#141413]">
                        #{tick.tickNumber}
                      </td>
                      <td className="px-3.5 py-2.5 tabular-nums text-[#141413]">
                        {formatTokens(tick.amountTokens, tick.asset)}
                      </td>
                      <td className="px-3.5 py-2.5 text-[#57544E]">
                        {shortHash(tick.paymentHash, 12, 8)}
                      </td>
                      <td className="px-3.5 py-2.5 text-[#57544E]">
                        {shortHash(tick.paymentPreimage, 12, 8)}
                      </td>
                      <td className="px-3.5 py-2.5 tabular-nums text-[#57544E]">
                        {tick.latencyMs}ms
                      </td>
                      <td className="px-3.5 py-2.5 text-right">
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                            tick.status === "settled"
                              ? "bg-[#0D7A5F]/10 text-[#0D7A5F]"
                              : "bg-[#B42318]/10 text-[#B42318]"
                          }`}
                        >
                          {tick.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                  {session.ticks.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-4 py-6 text-center text-[#8A867E]">
                        No Fiber ticks were billed in this session.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
