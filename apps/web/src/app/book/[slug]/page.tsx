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
