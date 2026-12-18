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
  const [copyFailedSlug, setCopyFailedSlug] = useState<string | null>(null);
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

  async function copyBookingLink(slug: string) {
    const url = `${window.location.origin}/book/${slug}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopyFailedSlug(null);
      setCopiedSlug(slug);
      setTimeout(() => setCopiedSlug(null), 2000);
    } catch {
      setCopiedSlug(null);
      setCopyFailedSlug(slug);
    }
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
              Live expert consultations
            </p>
            <h1 className="font-serif text-5xl leading-[1.04] tracking-[-0.02em] text-[#141413] sm:text-6xl">
              Get expert help.{" "}
              <span className="italic text-[#57544E]">Pay as you talk.</span>
            </h1>
            <p className="mt-5 max-w-xl text-base leading-relaxed text-[#57544E]">
              Book a live call with a tutor or specialist. Set your budget, get the help you need,
              and pay in 10-second increments as you talk.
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
                <h2 className="text-sm font-semibold text-[#141413]">Small, clear payments</h2>
                <p className="mt-0.5 text-xs leading-relaxed text-[#57544E]">
                  See each successful payment as the call progresses.
                </p>
              </div>
            </div>
            <div className="flex items-start gap-3.5 rounded-xl border border-[#E6E3DC] bg-white p-4 shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#0D7A5F]" />
              <div>
                <h2 className="text-sm font-semibold text-[#141413]">Your budget, your limit</h2>
                <p className="mt-0.5 text-xs leading-relaxed text-[#57544E]">
                  Set a spending limit. The call pauses if the next payment would exceed it.
                </p>
              </div>
            </div>
            <div className="flex items-start gap-3.5 rounded-xl border border-[#E6E3DC] bg-white p-4 shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
              <Timer className="mt-0.5 h-4 w-4 shrink-0 text-[#0D7A5F]" />
              <div>
                <h2 className="text-sm font-semibold text-[#141413]">Live calls and receipts</h2>
                <p className="mt-0.5 text-xs leading-relaxed text-[#57544E]">
                  Talk face to face, follow the meter together and review your payment receipt when you hang up.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* How it works */}
        <section aria-labelledby="how-it-works-title" className="mt-16">
          <div className="mb-5">
            <p className="mb-2 font-mono text-xs font-medium uppercase tracking-[0.14em] text-[#0D7A5F]">
              Three simple steps
            </p>
            <h2 id="how-it-works-title" className="text-2xl font-semibold tracking-tight">
              How it works
            </h2>
          </div>
          <ol className="grid gap-4 md:grid-cols-3">
            {[
              {
                title: "Choose an expert",
                description: "Choose someone who can help, review their rate and set your budget.",
              },
              {
                title: "Start the call",
                description: "Join the room together. Talk together and watch payments update in 10-second increments.",
              },
              {
                title: "Review your receipt",
                description: "Hang up to stop the session and review the settled payments in the receipt.",
              },
            ].map((step, index) => (
              <li key={step.title} className="rounded-xl border border-[#E6E3DC] bg-white p-5">
                <span className="mb-3 inline-flex h-8 w-8 items-center justify-center rounded-full bg-[#E8F3EF] font-mono text-sm font-semibold text-[#0D7A5F]">
                  {index + 1}
                </span>
                <h3 className="text-base font-semibold">{step.title}</h3>
                <p className="mt-1 text-sm leading-relaxed text-[#57544E]">{step.description}</p>
              </li>
            ))}
          </ol>
        </section>

        <details className="mt-5 rounded-xl border border-[#E6E3DC] bg-white px-5 py-4">
          <summary className="cursor-pointer text-sm font-medium text-[#0D7A5F]">
            Technology behind Clocked
          </summary>
          <div className="mt-3 space-y-2 text-sm leading-relaxed text-[#57544E]">
            <p>
              Clocked uses Nervos Fiber payment channels on CKB Testnet to settle each
              10-second payment. The session receipt records successful payment hashes
              and settlement details.
            </p>
            <p>
              WebRTC carries live audio and video. The server coordinates the room,
              spending limit and payment updates for both participants.
            </p>
          </div>
        </details>

        {/* Directory + Expert Link Creator */}
        <section id="experts" className="mt-16 grid gap-8 lg:grid-cols-12">
          {/* Experts List */}
          <div className="lg:col-span-7">
            <div className="mb-4 flex items-baseline justify-between">
              <div>
                <h2 className="text-xl font-semibold tracking-tight text-[#141413]">
                  Available Experts
                </h2>
                <p className="text-xs text-[#57544E]">
                  Explore the demo profiles or book an expert. Set a spending cap before starting a call.
                </p>
              </div>
              <span className="font-mono text-xs text-[#8A867E]">
                {experts.length} {experts.length === 1 ? "link" : "links"}
              </span>
            </div>

            {loading ? (
              <div className="space-y-3">
                {[1, 2, 3].map((n) => (
                  <div
                    key={n}
                    className="h-32 animate-pulse rounded-xl border border-[#E6E3DC] bg-white"
                  />
                ))}
              </div>
            ) : (
              <div className="space-y-3">
                {experts.map((exp) => {
                  const per10s = (exp.ratePerMinute / 60) * exp.tickIntervalSec;
                  return (
                    <article
                      key={exp.id}
                      className="group rounded-xl border border-[#E6E3DC] bg-white p-5 transition hover:border-[#CFCBC2] hover:shadow-[0_4px_16px_rgba(0,0,0,0.04)]"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-4">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <h3 className="text-base font-semibold text-[#141413]">{exp.name}</h3>
                            <span className="rounded bg-[#F3F1EC] px-2 py-0.5 font-mono text-[11px] font-medium text-[#57544E]">
                              {exp.asset}
                            </span>
                            {["exp_amara", "exp_zara", "exp_kenji"].includes(exp.id) && (
                              <span className="rounded bg-[#E8F3EF] px-2 py-0.5 text-[11px] font-medium text-[#0D7A5F]">
                                Demo
                              </span>
                            )}
                          </div>
                          <p className="text-xs font-medium text-[#0D7A5F]">{exp.title}</p>
                          <p className="mt-2 text-xs leading-relaxed text-[#57544E]">{exp.bio}</p>
                        </div>

                        <div className="shrink-0 text-right">
                          <div className="font-mono text-lg font-semibold tabular-nums text-[#141413]">
                            {formatTokens(exp.ratePerMinute, exp.asset)}
                            <span className="text-xs font-normal text-[#8A867E]">/min</span>
                          </div>
                          <div className="font-mono text-[11px] tabular-nums text-[#57544E]">
                            {formatTokens(per10s, exp.asset)} every {exp.tickIntervalSec}s
                          </div>
                        </div>
                      </div>

                      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#F0EDE6] pt-3.5">
                        <button
                          type="button"
                          onClick={() => void copyBookingLink(exp.slug)}
                          aria-label={`Copy booking link for ${exp.name}`}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[#D8D4CB] bg-white px-3.5 py-1.5 text-xs font-medium text-[#141413] transition hover:border-[#141413]"
                        >
                          {copiedSlug === exp.slug ? (
                            <><Check className="h-3.5 w-3.5 text-[#0D7A5F]" /> Link copied!</>
                          ) : (
                            <><Copy className="h-3.5 w-3.5" /> Copy Link</>
                          )}
                        </button>

                        <Link
                          href={`/book/${exp.slug}`}
                          id={`book-${exp.slug}`}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-[#141413] px-3.5 py-1.5 text-xs font-medium text-white transition hover:bg-[#0D7A5F]"
                        >
                          Book a Call
                          <ArrowRight className="h-3.5 w-3.5" />
                        </Link>
                        {copyFailedSlug === exp.slug && (
                          <p role="alert" className="w-full text-xs text-[#B42318]">
                            Could not copy the link. Please try again or copy the address from the booking page.
                          </p>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>

          {/* Create Expert Link Card */}
          <div id="create-link" className="lg:col-span-5">
            <div className="rounded-xl border border-[#E6E3DC] bg-white p-6 shadow-[0_1px_3px_rgba(0,0,0,0.03)]">
              <div className="mb-4">
                <h2 className="text-lg font-semibold tracking-tight text-[#141413]">
                  Create Expert Booking Link
                </h2>
                <p className="mt-0.5 text-xs text-[#57544E]">
                  Set your per-minute rate and get a shareable link for 10-second metered calls.
                </p>
              </div>

              <form onSubmit={handleCreateExpert} className="space-y-4">
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#141413]">Your Name</label>
                  <input
                    id="expert-name-input"
                    type="text"
                    required
                    placeholder="e.g. Tunde Balogun"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="w-full rounded-lg border border-[#E6E3DC] bg-[#FAF9F6] px-3 py-2 text-sm text-[#141413] placeholder:text-[#A39F97] focus:border-[#141413] focus:bg-white focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-[#141413]">
                    Specialty / Role
                  </label>
                  <input
                    id="expert-title-input"
                    type="text"
                    placeholder="e.g. French Language Tutor"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    className="w-full rounded-lg border border-[#E6E3DC] bg-[#FAF9F6] px-3 py-2 text-sm text-[#141413] placeholder:text-[#A39F97] focus:border-[#141413] focus:bg-white focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-[#141413]">
                    What callers can ask you
                  </label>
                  <textarea
                    rows={2}
                    placeholder="French conversation, pronunciation, or grammar practice..."
                    value={bio}
                    onChange={(e) => setBio(e.target.value)}
                    className="w-full rounded-lg border border-[#E6E3DC] bg-[#FAF9F6] px-3 py-2 text-sm text-[#141413] placeholder:text-[#A39F97] focus:border-[#141413] focus:bg-white focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-[#141413]">
                      Settlement Asset
                    </label>
                    <select
                      id="expert-asset-select"
                      value={asset}
                      onChange={(e) => {
                        const next = e.target.value as AssetKind;
                        setAsset(next);
                        setRatePerMinute(next === "RUSD" ? "0.6" : "6");
                      }}
                      className="w-full rounded-lg border border-[#E6E3DC] bg-[#FAF9F6] px-3 py-2 text-sm font-medium text-[#141413] focus:border-[#141413] focus:bg-white focus:outline-none"
                    >
                      <option value="CKB">CKB (Testnet Ready)</option>
                      <option value="RUSD">RUSD (Stablecoin UDT)</option>
                    </select>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-medium text-[#141413]">
                      Rate ({asset} / min)
                    </label>
                    <input
                      id="expert-rate-input"
                      type="number"
                      step="0.05"
                      min="0.06"
                      required
                      value={ratePerMinute}
                      onChange={(e) => setRatePerMinute(e.target.value)}
                      className="w-full rounded-lg border border-[#E6E3DC] bg-[#FAF9F6] px-3 py-2 font-mono text-sm text-[#141413] focus:border-[#141413] focus:bg-white focus:outline-none"
                    />
                  </div>
                </div>

                <div className="rounded-lg border border-[#E6E3DC] bg-[#FAF9F6] px-3.5 py-2.5 text-xs text-[#57544E]">
                  Meter streams{" "}
                  <span className="font-mono font-semibold text-[#141413]">
                    {formatTokens(per10sPreview, asset)}
                  </span>{" "}
                  every <span className="font-mono font-semibold text-[#141413]">10 seconds</span>{" "}
                  over Fiber Network.
                </div>

                {formError && <p className="text-xs text-[#B42318]">{formError}</p>}

                <button
                  id="create-expert-submit"
                  type="submit"
                  disabled={creating}
                  className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#0D7A5F] px-4 py-2.5 text-sm font-medium text-white transition hover:bg-[#0A644D] disabled:opacity-60"
                >
                  <Plus className="h-4 w-4" />
                  {creating ? "Generating link…" : "Generate Shareable Link"}
                </button>
              </form>

              {createdExpert && (
                <div className="mt-4 rounded-lg border border-[#0D7A5F]/30 bg-[#0D7A5F]/5 p-3.5">
                  <p className="text-xs font-semibold text-[#0D7A5F]">Booking link live!</p>
                  <div className="mt-2 flex items-center justify-between gap-2">
                    <code className="truncate font-mono text-xs text-[#141413]">
                      /book/{createdExpert.slug}
                    </code>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => copyBookingLink(createdExpert.slug)}
                        className="rounded border border-[#0D7A5F]/30 bg-white px-2 py-1 text-[11px] font-medium text-[#0D7A5F] hover:bg-[#0D7A5F] hover:text-white"
                      >
                        Copy
                      </button>
                      <Link
                        href={`/book/${createdExpert.slug}`}
                        className="rounded bg-[#141413] px-2.5 py-1 text-[11px] font-medium text-white hover:bg-[#2C2C2A]"
                      >
                        Open →
                      </Link>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Recent Settled Sessions */}
        {sessions.length > 0 && (
          <section className="mt-16">
            <div className="mb-4 flex items-center gap-2">
              <Receipt className="h-4 w-4 text-[#0D7A5F]" />
              <h2 className="text-lg font-semibold tracking-tight text-[#141413]">
                Recent Metered Calls & Receipts
              </h2>
            </div>

            <div className="overflow-hidden rounded-xl border border-[#E6E3DC] bg-white">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[#E6E3DC] bg-[#FAF9F6] text-[11px] uppercase tracking-wider text-[#8A867E]">
                    <tr>
                      <th className="px-4 py-3 font-medium">Session</th>
                      <th className="px-4 py-3 font-medium">Participants</th>
                      <th className="px-4 py-3 font-medium">Duration</th>
                      <th className="px-4 py-3 font-medium">Settled on Fiber</th>
                      <th className="px-4 py-3 font-medium">Status</th>
                      <th className="px-4 py-3 text-right font-medium">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F0EDE6]">
                    {sessions.slice(0, 6).map((s) => (
                      <tr key={s.id} className="hover:bg-[#FAF9F6]">
                        <td className="px-4 py-3 font-mono text-[11px] text-[#57544E]">{s.id}</td>
                        <td className="px-4 py-3">
                          <span className="font-medium text-[#141413]">{s.callerName}</span>
                          <span className="mx-1.5 text-[#A39F97]">→</span>
                          <span className="text-[#57544E]">{s.expertName}</span>
                        </td>
                        <td className="px-4 py-3 font-mono tabular-nums text-[#141413]">
                          {formatDuration(s.elapsedSeconds)}
                        </td>
                        <td className="px-4 py-3 font-mono font-medium tabular-nums text-[#0D7A5F]">
                          {formatTokens(s.totalPaidTokens, s.asset)} ({s.ticks.length} ticks)
                        </td>
                        <td className="px-4 py-3">
                          <span className="rounded bg-[#F3F1EC] px-2 py-0.5 font-mono text-[11px] text-[#57544E]">
                            {s.status}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right">
                          <Link
                            href={s.status === "ended" ? `/receipt/${s.id}` : `/call/${s.id}?role=caller`}
                            className="inline-flex items-center gap-1 font-medium text-[#0D7A5F] hover:underline"
                          >
                            {s.status === "ended" ? "View Receipt" : "Rejoin"}
                            <ExternalLink className="h-3 w-3" />
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
