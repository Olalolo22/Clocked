"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Cpu,
  ExternalLink,
  Server,
  ShieldCheck,
} from "lucide-react";
import { Navbar } from "@/components/Navbar";
import {
  apiFetch,
  formatTokens,
  pudgeExplorerTxUrl,
  type CallSession,
  type ExpertProfile,
  type HealthResponse,
  type PaymentMode,
} from "@/lib/api";

export default function BookExpertPage() {
  const params = useParams<{ slug: string }>();
  const router = useRouter();
  const slug = params.slug;

  const [expert, setExpert] = useState<ExpertProfile | null>(null);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [callerName, setCallerName] = useState("Alex");
  const [minutesCap, setMinutesCap] = useState(2);
  const [paymentMode, setPaymentMode] = useState<PaymentMode>("node_rpc");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const [expRes, healthRes] = await Promise.all([
          apiFetch<{ expert: ExpertProfile }>(`/api/experts/${encodeURIComponent(slug)}`),
          apiFetch<HealthResponse>("/api/health").catch(() => null),
        ]);
        if (active) {
          setExpert(expRes.expert);
          setHealth(healthRes);
          if (
            expRes.expert.asset === "RUSD" &&
            (healthRes?.nodes.caller.rusdLocalBalance ?? 0) <= 0
          ) {
            setPaymentMode("browser_wasm");
          }
        }
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : "Expert not found");
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [slug]);

  async function handleStartSession(e: React.FormEvent) {
    e.preventDefault();
    if (!expert) return;
    setSubmitting(true);
    setError(null);
    try {
      const budgetCapTokens = Number((expert.ratePerMinute * minutesCap).toFixed(6));
      const res = await apiFetch<{ session: CallSession }>("/api/sessions", {
        method: "POST",
        body: JSON.stringify({
          expertSlug: expert.slug,
          callerName: callerName.trim() || "Caller",
          budgetCapTokens,
          paymentMode,
        }),
      });
      router.push(`/call/${res.session.id}?role=caller`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create session");
      setSubmitting(false);
    }
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-[#FAF9F6]">
        <Navbar />
        <div className="mx-auto max-w-2xl px-4 py-20 text-center text-sm text-[#57544E]">
          Loading booking link…
        </div>
      </div>
    );
  }

  if (!expert) {
    return (
      <div className="min-h-screen bg-[#FAF9F6]">
        <Navbar />
        <div className="mx-auto max-w-xl px-4 py-20 text-center">
          <h1 className="font-serif text-3xl text-[#141413]">Booking link not found</h1>
          <p className="mt-2 text-sm text-[#57544E]">{error ?? "This expert link does not exist."}</p>
          <Link
            href="/"
            className="mt-6 inline-flex items-center gap-2 rounded-lg bg-[#141413] px-4 py-2 text-sm font-medium text-white"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to Clocked
          </Link>
        </div>
      </div>
    );
  }

  const tickAmount = (expert.ratePerMinute / 60) * expert.tickIntervalSec;
  const budgetCap = Number((expert.ratePerMinute * minutesCap).toFixed(6));
  const callerBalance =
    expert.asset === "RUSD"
      ? health?.nodes.caller.rusdLocalBalance ?? 0
      : health?.nodes.caller.ckbLocalBalance ?? 0;
  const readyChannel = health?.nodes.caller.channels.find(
    (c) => c.state === "ChannelReady" && c.asset === expert.asset
  );
  const insufficientNodeLiquidity = paymentMode === "node_rpc" && callerBalance < tickAmount;

  return (
    <div className="min-h-screen bg-[#FAF9F6] text-[#141413]">
      <Navbar />

      <main className="mx-auto max-w-3xl px-4 py-10 sm:px-6 sm:py-14">
        <Link
          href="/"
          className="mb-6 inline-flex items-center gap-1.5 text-xs font-medium text-[#57544E] hover:text-[#141413]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          All experts
        </Link>

        <div className="rounded-2xl border border-[#E6E3DC] bg-white p-6 shadow-[0_2px_8px_rgba(0,0,0,0.03)] sm:p-8">
          {/* Expert header */}
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#F0EDE6] pb-6">
            <div>
              <p className="font-mono text-[11px] uppercase tracking-wider text-[#0D7A5F]">
                Live Metered Call · {expert.asset} over Fiber
              </p>
              <h1 className="mt-1 font-serif text-4xl tracking-tight text-[#141413]">
                {expert.name}
              </h1>
              <p className="mt-0.5 text-sm font-medium text-[#57544E]">{expert.title}</p>
              <p className="mt-3 max-w-xl text-sm leading-relaxed text-[#57544E]">{expert.bio}</p>
            </div>

            <div className="rounded-xl border border-[#E6E3DC] bg-[#FAF9F6] px-4 py-3 text-right">
              <div className="font-mono text-2xl font-semibold tabular-nums text-[#141413]">
                {formatTokens(expert.ratePerMinute, expert.asset)}
                <span className="text-xs font-normal text-[#8A867E]">/min</span>
              </div>
              <div className="mt-0.5 font-mono text-xs tabular-nums text-[#0D7A5F]">
                {formatTokens(tickAmount, expert.asset)} / {expert.tickIntervalSec}s tick
              </div>
            </div>
          </div>

          <form onSubmit={handleStartSession} className="mt-6 space-y-6">
            <div>
              <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-[#57544E]">
                Your Name
              </label>
              <input
                id="caller-name-input"
                type="text"
                required
                value={callerName}
                onChange={(e) => setCallerName(e.target.value)}
                className="w-full rounded-lg border border-[#E6E3DC] bg-[#FAF9F6] px-3.5 py-2.5 text-sm text-[#141413] focus:border-[#141413] focus:bg-white focus:outline-none"
              />
            </div>

            {/* Session Spending Cap */}
            <div>
              <div className="mb-2 flex items-baseline justify-between">
                <label className="text-xs font-semibold uppercase tracking-wider text-[#57544E]">
                  Session Spending Cap
                </label>
                <span className="font-mono text-sm font-semibold tabular-nums text-[#141413]">
                  {formatTokens(budgetCap, expert.asset)}{" "}
                  <span className="text-xs font-normal text-[#8A867E]">
                    ({minutesCap} min max)
                  </span>
                </span>
              </div>

              <div className="grid grid-cols-4 gap-2">
                {[0.5, 1, 2, 5].map((mins) => (
                  <button
                    key={mins}
                    type="button"
                    onClick={() => setMinutesCap(mins)}
                    className={`rounded-lg border px-3 py-2 text-center font-mono text-xs transition ${
                      minutesCap === mins
                        ? "border-[#141413] bg-[#141413] font-semibold text-white"
                        : "border-[#E6E3DC] bg-[#FAF9F6] text-[#141413] hover:border-[#CFCBC2]"
                    }`}
                  >
                    <div>{mins === 0.5 ? "30 sec" : `${mins} min`}</div>
                    <div
                      className={`mt-0.5 text-[10px] ${
                        minutesCap === mins ? "text-white/75" : "text-[#8A867E]"
                      }`}
                    >
                      {formatTokens(expert.ratePerMinute * mins, expert.asset)}
                    </div>
                  </button>
                ))}
              </div>
              <p className="mt-2 text-xs text-[#57544E]">
                You only pay for the exact 10-second intervals talked. When your cap is reached, the
                call automatically pauses so you never overspend.
              </p>
            </div>

            {/* Payment Execution Mode */}
            <div>
              <label className="mb-2 block text-xs font-semibold uppercase tracking-wider text-[#57544E]">
                Fiber Payment Node
              </label>
              <div className="grid gap-3 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => setPaymentMode("node_rpc")}
                  className={`flex items-start gap-3 rounded-xl border p-3.5 text-left transition ${
                    paymentMode === "node_rpc"
                      ? "border-[#0D7A5F] bg-[#0D7A5F]/5"
                      : "border-[#E6E3DC] bg-white hover:border-[#CFCBC2]"
                  }`}
                >
                  <Server className="mt-0.5 h-4 w-4 shrink-0 text-[#0D7A5F]" />
                  <div>
                    <div className="text-xs font-semibold text-[#141413]">
                      Live Testnet fnn Node (RPC)
                    </div>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-[#57544E]">
                      Streams real payments over the connected CKB Pudge Testnet channel (
                      <span className="font-mono font-medium text-[#141413]">
                        {callerBalance.toFixed(2)} {expert.asset}
                      </span>{" "}
                      available).
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setPaymentMode("browser_wasm")}
                  className={`flex items-start gap-3 rounded-xl border p-3.5 text-left transition ${
                    paymentMode === "browser_wasm"
                      ? "border-[#0D7A5F] bg-[#0D7A5F]/5"
                      : "border-[#E6E3DC] bg-white hover:border-[#CFCBC2]"
                  }`}
                >
                  <Cpu className="mt-0.5 h-4 w-4 shrink-0 text-[#0D7A5F]" />
                  <div>
                    <div className="text-xs font-semibold text-[#141413]">
                      Browser Fiber WASM Node
                    </div>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-[#57544E]">
                      Self-custodial <span className="font-mono">@fiber-pay/react</span> node in
                      your browser auto-pays each 10s invoice directly.
                    </p>
                  </div>
                </button>
              </div>
            </div>

            {/* Live Channel Verification Banner */}
            {readyChannel && paymentMode === "node_rpc" && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#0D7A5F]/25 bg-[#0D7A5F]/5 px-4 py-3 text-xs text-[#0D7A5F]">
                <div className="flex items-center gap-2 font-medium">
                  <ShieldCheck className="h-4 w-4 shrink-0" />
                  <span>
                    Real Fiber Testnet {expert.asset} channel ready ({readyChannel.localBalance}{" "}
                    {expert.asset} local liquidity)
                  </span>
                </div>
                {readyChannel.fundingTxHash && (
                  <a
                    href={pudgeExplorerTxUrl(readyChannel.fundingTxHash)}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-mono text-[11px] underline underline-offset-2"
                  >
                    Pudge Explorer <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>
            )}

            {insufficientNodeLiquidity && (
              <div className="flex items-start gap-2.5 rounded-xl border border-[#B85D19]/30 bg-[#B85D19]/5 px-4 py-3 text-xs text-[#B85D19]">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <p className="font-semibold">
                    No funded {expert.asset} channel on connected testnet node yet.
                  </p>
                  <p className="mt-0.5 text-[#57544E]">
                    Because Clocked uses strict real Fiber Testnet channels (zero mocks),{" "}
                    {expert.asset === "RUSD"
                      ? "fund an RUSD channel via testnet0815.stablepp.xyz/faucet or switch to a CKB expert / Browser WASM node."
                      : "fund the testnet node via faucet.nervos.org."}
                  </p>
                </div>
              </div>
            )}

            {error && <p className="text-xs text-[#B42318]">{error}</p>}

            <button
              id="launch-session-button"
              type="submit"
              disabled={submitting}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#141413] px-5 py-3.5 text-sm font-semibold text-white transition hover:bg-[#0D7A5F] disabled:opacity-60"
            >
              {submitting ? "Creating metered room…" : "Enter Live Call Room"}
              <ArrowRight className="h-4 w-4" />
            </button>
          </form>
        </div>
      </main>
    </div>
  );
}
