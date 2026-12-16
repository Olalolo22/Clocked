"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useState } from "react";
import {
  ArrowRight,
  Check,
  Copy,
  ExternalLink,
  Plus,
  Receipt,
  ShieldCheck,
  Timer,
  Zap,
} from "lucide-react";
import { Navbar } from "@/components/Navbar";
import {
  apiFetch,
  formatDuration,
  formatTokens,
  type AssetKind,
  type CallSession,
  type ExpertProfile,
} from "@/lib/api";

const FiberWasmWidget = dynamic(
  () => import("@/components/FiberWasmWidget").then((m) => m.FiberWasmWidget),
  { ssr: false }
);

export default function HomePage() {
  const [experts, setExperts] = useState<ExpertProfile[]>([]);
  const [sessions, setSessions] = useState<CallSession[]>([]);
  const [loading, setLoading] = useState(true);
  const [wasmOpen, setWasmOpen] = useState(false);

  // Create expert link form
  const [name, setName] = useState("");
  const [title, setTitle] = useState("");
  const [bio, setBio] = useState("");
  const [asset, setAsset] = useState<AssetKind>("CKB");
  const [ratePerMinute, setRatePerMinute] = useState("6");
  const [creating, setCreating] = useState(false);
  const [createdExpert, setCreatedExpert] = useState<ExpertProfile | null>(null);
  const [copiedSlug, setCopiedSlug] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const [expRes, sessRes] = await Promise.all([
          apiFetch<{ experts: ExpertProfile[] }>("/api/experts"),
          apiFetch<{ sessions: CallSession[] }>("/api/sessions"),
        ]);
        if (active) {
          setExperts(expRes.experts);
          setSessions(sessRes.sessions);
        }
      } catch (err) {
        console.error(err);
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, []);

  async function handleCreateExpert(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    if (!name.trim()) {
      setFormError("Please enter your name.");
      return;
    }
    setCreating(true);
    try {
      const res = await apiFetch<{ expert: ExpertProfile }>("/api/experts", {
        method: "POST",
        body: JSON.stringify({
          name,
          title,
          bio,
          asset,
          ratePerMinute: Number(ratePerMinute),
          tickIntervalSec: 10,
        }),
      });
      setCreatedExpert(res.expert);
      setExperts((prev) => [res.expert, ...prev]);
      setName("");
      setTitle("");
      setBio("");
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Could not create booking link");
    } finally {
      setCreating(false);
    }
  }

  function copyBookingLink(slug: string) {
    const url = `${window.location.origin}/book/${slug}`;
    void navigator.clipboard.writeText(url);
    setCopiedSlug(slug);
    setTimeout(() => setCopiedSlug(null), 2000);
  }

  const per10sPreview = ((Number(ratePerMinute) || 0) / 60) * 10;

  return (
    <div className="min-h-screen bg-[#FAF9F6] text-[#141413]">
      <Navbar onOpenWasmDrawer={() => setWasmOpen(true)} />
      {wasmOpen && <FiberWasmWidget open={wasmOpen} onClose={() => setWasmOpen(false)} />}

      <main className="mx-auto max-w-6xl px-4 pb-24 pt-12 sm:px-6 sm:pt-16">
        {/* Hero */}
        <section className="grid gap-10 lg:grid-cols-12 lg:items-end">
          <div className="lg:col-span-7">
            <p className="mb-3 font-mono text-xs font-medium uppercase tracking-[0.14em] text-[#0D7A5F]">
              Nervos CKB · Fiber Payment Channels
            </p>
            <h1 className="font-serif text-5xl leading-[1.04] tracking-[-0.02em] text-[#141413] sm:text-6xl">
              Pay by the second while you talk.{" "}
              <span className="italic text-[#57544E]">Stop the moment you hang up.</span>
            </h1>
            <p className="mt-5 max-w-xl text-base leading-relaxed text-[#57544E]">
              Clocked eliminates two-way trust friction on live calls with tutors, developers, and
              consultants. Real off-chain Fiber Testnet payments stream every 10 seconds—no upfront
              lump sums, no unpaid overtime.
            </p>

            <div className="mt-7 flex flex-wrap items-center gap-3">
              <a
                href="#experts"
                className="inline-flex items-center gap-2 rounded-lg bg-[#141413] px-5 py-2.5 text-sm font-medium text-white transition hover:bg-[#2A2A28]"
              >
                Book an expert
                <ArrowRight className="h-4 w-4" />
              </a>
              <a
                href="#create-link"
                className="inline-flex items-center gap-2 rounded-lg border border-[#D8D4CB] bg-white px-5 py-2.5 text-sm font-medium text-[#141413] transition hover:border-[#141413]"
              >
                Create your expert link
              </a>
            </div>
          </div>

          {/* 3 Concrete Value Pillars */}
          <div className="grid gap-3 sm:grid-cols-3 lg:col-span-5 lg:grid-cols-1">
            <div className="flex items-start gap-3.5 rounded-xl border border-[#E6E3DC] bg-white p-4 shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
              <Zap className="mt-0.5 h-4 w-4 shrink-0 text-[#0D7A5F]" />
              <div>
                <h2 className="text-sm font-semibold text-[#141413]">Real 10-second Fiber ticks</h2>
                <p className="mt-0.5 text-xs leading-relaxed text-[#57544E]">
                  Sub-second off-chain HTLC settlements on CKB Pudge Testnet. Every tick produces a
                  verifiable payment hash and preimage.
                </p>
              </div>
            </div>
            <div className="flex items-start gap-3.5 rounded-xl border border-[#E6E3DC] bg-white p-4 shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#0D7A5F]" />
              <div>
                <h2 className="text-sm font-semibold text-[#141413]">Auto-pause protection</h2>
                <p className="mt-0.5 text-xs leading-relaxed text-[#57544E]">
                  Callers set a strict spending cap. If balance runs out mid-call, the call pauses
                  automatically instead of running unpaid.
                </p>
              </div>
            </div>
            <div className="flex items-start gap-3.5 rounded-xl border border-[#E6E3DC] bg-white p-4 shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
