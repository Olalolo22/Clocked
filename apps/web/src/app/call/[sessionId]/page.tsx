"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  Mic,
  MicOff,
  Pause,
  PhoneOff,
  Play,
  PlusCircle,
  Receipt,
  User,
  Video,
  VideoOff,
  Zap,
} from "lucide-react";
import {
  apiFetch,
  formatDuration,
  formatTokens,
  getWsUrl,
  pudgeExplorerTxUrl,
  shortHash,
  type AssetKind,
  type CallSession,
  type PaymentTick,
} from "@/lib/api";

const BrowserWasmAutoPayer = dynamic(
  () => import("@/components/BrowserWasmAutoPayer").then((m) => m.BrowserWasmAutoPayer),
  { ssr: false }
);

const ICE_SERVERS: RTCConfiguration = {
  iceServers: [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" },
    { urls: "stun:stun.cloudflare.com:3478" },
    ...(process.env.NEXT_PUBLIC_TURN_URL
      ? [
          {
            urls: process.env.NEXT_PUBLIC_TURN_URL,
            username: process.env.NEXT_PUBLIC_TURN_USERNAME,
            credential: process.env.NEXT_PUBLIC_TURN_CREDENTIAL,
          },
        ]
      : []),
  ],
};

interface PendingInvoice {
  tickNumber: number;
  invoiceAddress: string;
  paymentHash: string;
  amountTokens: number;
  asset: AssetKind;
}

export default function LiveCallPage() {
  const params = useParams<{ sessionId: string }>();
  const searchParams = useSearchParams();
  const sessionId = params.sessionId;
  const role = searchParams.get("role") === "expert" ? "expert" : "caller";

  const [session, setSession] = useState<CallSession | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [presence, setPresence] = useState({ callerOnline: false, expertOnline: false });
  const [nextTickIn, setNextTickIn] = useState(10);
  const [lastSettledId, setLastSettledId] = useState<string | null>(null);
  const [copiedPeerLink, setCopiedPeerLink] = useState(false);
  const [toppingUp, setToppingUp] = useState(false);
  const [pendingInvoice, setPendingInvoice] = useState<PendingInvoice | null>(null);

  // Media / WebRTC state
  const [micEnabled, setMicEnabled] = useState(true);
  const [camEnabled, setCamEnabled] = useState(true);
  const [hasLocalMedia, setHasLocalMedia] = useState(false);
  const [hasRemoteMedia, setHasRemoteMedia] = useState(false);
  const [rtcState, setRtcState] = useState<string>("idle");

  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const wsRef = useRef<WebSocket | null>(null);

  const sendWs = useCallback((payload: Record<string, unknown>) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(payload));
    }
  }, []);

  const createPeerConnection = useCallback(() => {
    if (pcRef.current) return pcRef.current;
    const pc = new RTCPeerConnection(ICE_SERVERS);

    if (localStreamRef.current) {
      for (const track of localStreamRef.current.getTracks()) {
        pc.addTrack(track, localStreamRef.current);
      }
    }

    pc.ontrack = (ev) => {
      if (remoteVideoRef.current && ev.streams[0]) {
        remoteVideoRef.current.srcObject = ev.streams[0];
        setHasRemoteMedia(true);
      }
    };

    pc.onicecandidate = (ev) => {
      if (ev.candidate) {
        sendWs({ type: "webrtc-ice", candidate: ev.candidate });
      }
    };

    pc.onconnectionstatechange = () => {
      setRtcState(pc.connectionState);
    };

    pcRef.current = pc;
    return pc;
  }, [sendWs]);

  // Acquire local camera/mic gracefully (never blocks if headless or permission denied)
  useEffect(() => {
    let cancelled = false;
    async function initMedia() {
      if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) return;
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: true });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        localStreamRef.current = stream;
        setHasLocalMedia(true);
        if (localVideoRef.current) {
          localVideoRef.current.srcObject = stream;
        }
      } catch {
        // Fallback to audio-only or studio signal mode
        try {
          const audioOnly = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
          if (cancelled) {
            audioOnly.getTracks().forEach((t) => t.stop());
            return;
          }
          localStreamRef.current = audioOnly;
          setHasLocalMedia(true);
          setCamEnabled(false);
        } catch {
          setHasLocalMedia(false);
          setCamEnabled(false);
        }
      }
    }
    void initMedia();

    return () => {
      cancelled = true;
      localStreamRef.current?.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
      pcRef.current?.close();
      pcRef.current = null;
    };
  }, []);

  // Load initial session and connect WebSocket
  useEffect(() => {
    let active = true;
    let ws: WebSocket | null = null;

    async function connect() {
      try {
        const res = await apiFetch<{ session: CallSession }>(
          `/api/sessions/${encodeURIComponent(sessionId)}`
        );
        if (!active) return;
        setSession(res.session);
        setNextTickIn(res.session.tickIntervalSec);
        setLoading(false);

        const displayName = role === "expert" ? res.session.expertName : res.session.callerName;
        ws = new WebSocket(getWsUrl(sessionId, role, displayName));
        wsRef.current = ws;

        ws.onmessage = async (event) => {
          const msg = JSON.parse(event.data as string) as Record<string, unknown>;
          switch (msg.type) {
            case "session-snapshot": {
              const s = msg.session as CallSession;
              setSession(s);
              if (msg.presence) {
                setPresence(msg.presence as { callerOnline: boolean; expertOnline: boolean });
              }
              break;
            }
            case "peer-joined": {
              if (msg.presence) {
                setPresence(msg.presence as { callerOnline: boolean; expertOnline: boolean });
              }
              // Caller initiates WebRTC offer when expert arrives
              if (role === "caller") {
                try {
                  const pc = createPeerConnection();
                  const offer = await pc.createOffer({
                    offerToReceiveAudio: true,
                    offerToReceiveVideo: true,
                  });
                  await pc.setLocalDescription(offer);
                  sendWs({ type: "webrtc-offer", sdp: offer });
                } catch {
                  // Ignore if no media
                }
              }
              break;
            }
            case "peer-left": {
              if (msg.presence) {
                setPresence(msg.presence as { callerOnline: boolean; expertOnline: boolean });
              }
              setHasRemoteMedia(false);
              break;
            }
            case "webrtc-offer": {
              try {
                const pc = createPeerConnection();
                await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp as RTCSessionDescriptionInit));
                const answer = await pc.createAnswer();
                await pc.setLocalDescription(answer);
                sendWs({ type: "webrtc-answer", sdp: answer });
              } catch {
                // Ignore
              }
              break;
            }
            case "webrtc-answer": {
              try {
                const pc = pcRef.current;
                if (pc) {
                  await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp as RTCSessionDescriptionInit));
                }
              } catch {
                // Ignore
              }
              break;
            }
            case "webrtc-ice": {
              try {
                const pc = createPeerConnection();
                if (msg.candidate) {
                  await pc.addIceCandidate(new RTCIceCandidate(msg.candidate as RTCIceCandidateInit));
                }
              } catch {
                // Ignore
              }
              break;
            }
            case "call-started":
            case "session-updated": {
              setSession(msg.session as CallSession);
              break;
            }
            case "meter-tick": {
              setNextTickIn(Number(msg.nextTickIn ?? 10));
              setSession((prev) =>
                prev
                  ? {
                      ...prev,
                      elapsedSeconds: Number(msg.elapsedSeconds ?? prev.elapsedSeconds),
                      totalPaidTokens: Number(msg.totalPaidTokens ?? prev.totalPaidTokens),
                      budgetCapTokens: Number(msg.budgetCapTokens ?? prev.budgetCapTokens),
                    }
                  : prev
              );
              break;
            }
            case "payment-settled": {
              const tick = msg.tick as PaymentTick;
              setSession(msg.session as CallSession);
              setLastSettledId(tick.paymentHash);
              setPendingInvoice(null);
              break;
            }
            case "invoice-request": {
              setPendingInvoice({
                tickNumber: Number(msg.tickNumber),
                invoiceAddress: String(msg.invoiceAddress),
                paymentHash: String(msg.paymentHash),
                amountTokens: Number(msg.amountTokens),
                asset: (msg.asset === "RUSD" ? "RUSD" : "CKB") as AssetKind,
              });
              break;
            }
            case "call-paused": {
              setSession(msg.session as CallSession);
              setPendingInvoice(null);
              // Mute local tracks while paused so neither side talks unpaid
              localStreamRef.current?.getAudioTracks().forEach((t) => {
                t.enabled = false;
              });
              setMicEnabled(false);
              break;
            }
            case "call-ended": {
              setSession(msg.session as CallSession);
              setPendingInvoice(null);
              localStreamRef.current?.getTracks().forEach((t) => t.stop());
              pcRef.current?.close();
              break;
            }
          }
        };
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : "Could not load session");
          setLoading(false);
        }
      }
    }

    void connect();

    return () => {
      active = false;
      ws?.close();
    };
  }, [sessionId, role, createPeerConnection, sendWs]);

  // Resilient 1-second HTTP sync when WebSocket isn't OPEN (e.g. single-origin proxy)
  useEffect(() => {
    const id = setInterval(async () => {
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) return;
      try {
        const res = await apiFetch<{ session: CallSession }>(
          `/api/sessions/${encodeURIComponent(sessionId)}`
        );
        setSession(res.session);
        const mod = res.session.elapsedSeconds % res.session.tickIntervalSec;
        setNextTickIn(mod === 0 ? res.session.tickIntervalSec : res.session.tickIntervalSec - mod);
        const lastSettled = [...res.session.ticks].reverse().find((t) => t.status === "settled");
        if (lastSettled) setLastSettledId(lastSettled.paymentHash);
      } catch {
        // Ignore transient poll errors
      }
    }, 1000);
    return () => clearInterval(id);
  }, [sessionId]);

  async function handleStartCall() {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      sendWs({ type: "start-call" });
      return;
    }
    try {
      const res = await apiFetch<{ session: CallSession }>(
        `/api/sessions/${encodeURIComponent(sessionId)}/start`,
        { method: "POST", body: JSON.stringify({ role }) }
      );
      setSession(res.session);
    } catch (err) {
      console.error(err);
    }
  }

  async function handlePauseCall() {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      sendWs({ type: "pause-call" });
      return;
    }
    try {
      const res = await apiFetch<{ session: CallSession }>(
        `/api/sessions/${encodeURIComponent(sessionId)}/pause`,
        { method: "POST", body: JSON.stringify({ role }) }
      );
      setSession(res.session);
    } catch (err) {
      console.error(err);
    }
  }

  async function handleEndCall() {
    localStreamRef.current?.getTracks().forEach((t) => t.stop());
    pcRef.current?.close();
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      sendWs({ type: "end-call" });
      return;
    }
    try {
      const res = await apiFetch<{ session: CallSession }>(
        `/api/sessions/${encodeURIComponent(sessionId)}/end`,
        { method: "POST", body: JSON.stringify({ role }) }
      );
      setSession(res.session);
    } catch (err) {
      console.error(err);
    }
  }

  function toggleMic() {
    const next = !micEnabled;
    localStreamRef.current?.getAudioTracks().forEach((t) => {
      t.enabled = next;
    });
    setMicEnabled(next);
  }

  function toggleCam() {
    const next = !camEnabled;
    localStreamRef.current?.getVideoTracks().forEach((t) => {
      t.enabled = next;
    });
    setCamEnabled(next);
  }

  async function handleTopUp() {
    if (!session) return;
    setToppingUp(true);
    try {
      await apiFetch(`/api/sessions/${session.id}/topup`, {
        method: "POST",
        body: JSON.stringify({ addTokens: session.ratePerMinute }),
      });
    } catch (err) {
      console.error(err);
    } finally {
      setToppingUp(false);
    }
  }

  function copyOtherRoleLink() {
    const otherRole = role === "caller" ? "expert" : "caller";
    const url = `${window.location.origin}/call/${sessionId}?role=${otherRole}`;
    void navigator.clipboard.writeText(url);
    setCopiedPeerLink(true);
    setTimeout(() => setCopiedPeerLink(false), 2000);
  }

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#FAF9F6] text-sm text-[#57544E]">
        Connecting to Clocked room & Fiber Testnet…
      </div>
    );
  }

  if (!session) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-[#FAF9F6] px-4 text-center">
        <h1 className="font-serif text-3xl text-[#141413]">Call room not found</h1>
        <p className="mt-2 text-sm text-[#57544E]">{error}</p>
        <Link
          href="/"
          className="mt-5 rounded-lg bg-[#141413] px-4 py-2 text-sm font-medium text-white"
        >
          Back to Clocked
        </Link>
      </div>
    );
  }

  const capRatio = Math.min(100, (session.totalPaidTokens / Math.max(session.budgetCapTokens, 1e-6)) * 100);
  const tickProgress =
    session.status === "active"
      ? ((session.tickIntervalSec - nextTickIn) / session.tickIntervalSec) * 100
      : 0;
  const isPaused =
    session.status === "paused_low_balance" || session.status === "paused_payment_failed";
  const otherRole = role === "caller" ? "expert" : "caller";
  const otherRoleUrl = `/call/${session.id}?role=${otherRole}`;
  const peerLabel = role === "caller" ? session.expertName : session.callerName;
  const peerOnline = role === "caller" ? presence.expertOnline : presence.callerOnline;

  return (
    <div className="flex min-h-screen flex-col bg-[#FAF9F6] text-[#141413]">
      {/* Call Header */}
      <header className="border-b border-[#E6E3DC] bg-white px-4 py-3 sm:px-6">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Link
              href="/"
              className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#141413] text-white"
            >
              <Clock className="h-4 w-4" />
            </Link>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-sm font-semibold text-[#141413]">
                  {session.expertName} · {session.expertTitle}
                </h1>
                <span className="rounded bg-[#F3F1EC] px-2 py-0.5 font-mono text-[11px] uppercase text-[#57544E]">
                  {role} view
                </span>
              </div>
              <p className="font-mono text-[11px] text-[#8A867E]">
                {formatTokens(session.ratePerMinute, session.asset)}/min ·{" "}
                {formatTokens(session.tickAmountTokens, session.asset)} every{" "}
                {session.tickIntervalSec}s · Real Fiber Testnet
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Live status pill */}
            <span
              id="call-status-badge"
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 font-mono text-xs font-medium ${
                session.status === "active"
                  ? "border-[#0D7A5F]/30 bg-[#0D7A5F]/10 text-[#0D7A5F]"
                  : isPaused
                  ? "border-[#B85D19]/30 bg-[#B85D19]/10 text-[#B85D19]"
                  : session.status === "ended"
                  ? "border-[#E6E3DC] bg-[#F3F1EC] text-[#57544E]"
                  : "border-[#E6E3DC] bg-[#FAF9F6] text-[#57544E]"
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  session.status === "active"
                    ? "bg-[#0D7A5F]"
                    : isPaused
                    ? "bg-[#B85D19]"
                    : "bg-[#8A867E]"
                }`}
              />
              {session.status === "active"
                ? "Meter Running"
                : session.status === "paused_low_balance"
                ? "Paused · Cap Reached"
                : session.status === "paused_payment_failed"
                ? "Paused · Payment Failed"
                : session.status === "ended"
                ? "Call Ended"
                : "Ready to Start"}
            </span>

            <button
              type="button"
              onClick={copyOtherRoleLink}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E6E3DC] bg-white px-3 py-1.5 text-xs font-medium text-[#141413] hover:bg-[#FAF9F6]"
            >
              {copiedPeerLink ? (
                <>
                  <Check className="h-3.5 w-3.5 text-[#0D7A5F]" />
                  Copied {otherRole} link
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  Copy {otherRole} link
                </>
              )}
            </button>

            <a
              href={otherRoleUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#141413] bg-[#141413] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#2C2C2A]"
            >
              Open {otherRole === "expert" ? "Expert" : "Caller"} Tab
              <ExternalLink className="h-3 w-3" />
            </a>
          </div>
        </div>
      </header>

      {/* Main Split Workspace */}
      <main className="mx-auto grid w-full max-w-7xl flex-1 gap-6 px-4 py-6 lg:grid-cols-12 sm:px-6">
        {/* Left: Live WebRTC Video Stage */}
        <section className="flex flex-col gap-4 lg:col-span-7">
          <div className="relative aspect-[16/10] w-full overflow-hidden rounded-2xl border border-[#2A2926] bg-[#161614] text-white shadow-lg">
            {/* Remote Video */}
            <video
              ref={remoteVideoRef}
              autoPlay
              playsInline
              className={`h-full w-full object-cover ${hasRemoteMedia ? "opacity-100" : "opacity-0"}`}
            />

            {/* Remote Studio Fallback Tile */}
            {!hasRemoteMedia && (
              <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center">
                <div className="flex h-20 w-20 items-center justify-center rounded-full border border-white/15 bg-white/5">
                  <User className="h-9 w-9 text-white/70" />
                </div>
                <p className="mt-4 text-lg font-medium text-white">{peerLabel}</p>
                <p className="mt-1 font-mono text-xs text-white/60">
                  {peerOnline
                    ? `Connected in room · WebRTC ${rtcState}`
                    : `Waiting for ${otherRole} to open their tab (or start meter solo to test)`}
                </p>
              </div>
            )}

            {/* Top-left Peer Presence Badge */}
            <div className="absolute left-4 top-4 flex items-center gap-2 rounded-lg bg-black/55 px-3 py-1.5 font-mono text-[11px] backdrop-blur-sm">
              <span
                className={`h-2 w-2 rounded-full ${peerOnline ? "bg-[#10B981]" : "bg-[#F59E0B]"}`}
              />
              <span>
                {peerLabel}: {peerOnline ? "Online" : "Not joined yet"}
              </span>
            </div>

            {/* Local Picture-in-Picture */}
            <div className="absolute bottom-4 right-4 h-28 w-40 overflow-hidden rounded-xl border border-white/20 bg-[#22211E] shadow-lg">
              <video
                ref={localVideoRef}
                autoPlay
                muted
                playsInline
                className={`h-full w-full object-cover ${
                  hasLocalMedia && camEnabled ? "opacity-100" : "opacity-0"
                }`}
              />
              {(!hasLocalMedia || !camEnabled) && (
                <div className="absolute inset-0 flex flex-col items-center justify-center text-[11px] text-white/60">
                  <VideoOff className="mb-1 h-4 w-4" />
                  <span>You ({role})</span>
                </div>
              )}
            </div>

            {/* Auto-Pause Overlay */}
            {isPaused && (
              <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-[#141413]/85 p-6 text-center backdrop-blur-sm">
                <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[#B85D19]/20 text-[#F59E0B]">
                  <AlertTriangle className="h-6 w-6" />
                </div>
                <h2 className="mt-3 font-serif text-3xl text-white">Call Paused — Meter Stopped</h2>
                <p className="mt-2 max-w-md text-xs leading-relaxed text-white/75">
                  {session.pauseReason ??
                    "The caller's session balance ran out. No unpaid seconds are running."}
                </p>

                {role === "caller" ? (
                  <div className="mt-5 flex flex-wrap justify-center gap-3">
                    <button
                      id="topup-resume-button"
                      type="button"
                      disabled={toppingUp}
                      onClick={handleTopUp}
                      className="inline-flex items-center gap-2 rounded-lg bg-[#0D7A5F] px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-[#0A644D] disabled:opacity-60"
                    >
                      <PlusCircle className="h-4 w-4" />
                      {toppingUp
                        ? "Topping up…"
                        : `Add +${formatTokens(session.ratePerMinute, session.asset)} Cap & Resume`}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleEndCall()}
                      className="rounded-lg border border-white/25 px-4 py-2.5 text-sm font-medium text-white hover:bg-white/10"
                    >
                      End & Get Receipt
                    </button>
                  </div>
                ) : (
                  <p className="mt-4 font-mono text-xs text-[#F59E0B]">
                    Waiting for {session.callerName} to top up their spending cap…
                  </p>
                )}
              </div>
            )}

            {/* Call Ended Overlay */}
            {session.status === "ended" && (
              <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-[#141413]/90 p-6 text-center backdrop-blur-sm">
                <CheckCircle2 className="h-10 w-10 text-[#10B981]" />
                <h2 className="mt-3 font-serif text-3xl text-white">Call Ended Cleanly</h2>
                <p className="mt-1.5 font-mono text-sm text-white/80">
                  {formatDuration(session.elapsedSeconds)} elapsed ·{" "}
                  {formatTokens(session.totalPaidTokens, session.asset)} settled across{" "}
                  {session.ticks.filter((t) => t.status === "settled").length} Fiber ticks
                </p>
                <Link
                  id="view-receipt-button"
                  href={`/receipt/${session.id}`}
                  className="mt-6 inline-flex items-center gap-2 rounded-lg bg-[#0D7A5F] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#0A644D]"
                >
                  <Receipt className="h-4 w-4" />
                  Open Cryptographic Receipt
                </Link>
              </div>
            )}
          </div>

          {/* Call Controls Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E6E3DC] bg-white px-4 py-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={toggleMic}
                disabled={session.status === "ended"}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition ${
                  micEnabled
                    ? "border-[#E6E3DC] bg-[#FAF9F6] text-[#141413] hover:bg-[#F0EDE6]"
                    : "border-[#B42318]/30 bg-[#B42318]/10 text-[#B42318]"
                }`}
              >
                {micEnabled ? <Mic className="h-4 w-4" /> : <MicOff className="h-4 w-4" />}
                {micEnabled ? "Mic On" : "Muted"}
              </button>

              <button
                type="button"
                onClick={toggleCam}
                disabled={session.status === "ended"}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition ${
                  camEnabled
                    ? "border-[#E6E3DC] bg-[#FAF9F6] text-[#141413] hover:bg-[#F0EDE6]"
                    : "border-[#E6E3DC] bg-[#F3F1EC] text-[#8A867E]"
                }`}
              >
                {camEnabled ? <Video className="h-4 w-4" /> : <VideoOff className="h-4 w-4" />}
                {camEnabled ? "Cam On" : "Cam Off"}
              </button>
            </div>

            <div className="flex items-center gap-2">
              {session.status === "waiting" && (
                <button
                  id="start-metered-call-button"
                  type="button"
                  onClick={() => void handleStartCall()}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#0D7A5F] px-5 py-2 text-sm font-semibold text-white transition hover:bg-[#0A644D]"
                >
                  <Play className="h-4 w-4" />
                  Start Metered Call
                </button>
              )}

              {session.status === "active" && (
                <button
                  type="button"
                  onClick={() => void handlePauseCall()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#E6E3DC] bg-white px-3.5 py-2 text-xs font-medium text-[#141413] hover:bg-[#FAF9F6]"
                >
                  <Pause className="h-3.5 w-3.5" />
                  Pause
                </button>
              )}

              {session.status !== "ended" ? (
                <button
                  id="end-call-button"
                  type="button"
                  onClick={() => void handleEndCall()}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#B42318] px-4 py-2 text-sm font-semibold text-white transition hover:bg-[#911C13]"
                >
                  <PhoneOff className="h-4 w-4" />
                  Hang Up
                </button>
              ) : (
                <Link
                  href={`/receipt/${session.id}`}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#141413] px-4 py-2 text-xs font-semibold text-white"
                >
                  <Receipt className="h-3.5 w-3.5" />
                  View Receipt
                </Link>
              )}
            </div>
          </div>

          {/* Browser WASM Auto-Pay Widget when caller chose browser_wasm */}
          {session.paymentMode === "browser_wasm" && role === "caller" && (
            <BrowserWasmAutoPayer
              asset={session.asset}
              pendingInvoice={pendingInvoice}
              onPaid={(paymentHash, feeTokens) =>
                sendWs({ type: "invoice-paid", paymentHash, feeTokens })
              }
              onFailed={(paymentHash, err) =>
                sendWs({ type: "invoice-failed", paymentHash, error: err })
              }
            />
          )}
        </section>

        {/* Right: Synchronized Real Fiber Meter & Live Settlement Ledger */}
        <aside className="flex flex-col gap-4 lg:col-span-5">
          {/* Primary Live Meter Card */}
          <div
            className={`rounded-2xl border bg-white p-5 shadow-[0_2px_8px_rgba(0,0,0,0.03)] transition ${
              lastSettledId ? "border-[#0D7A5F]/40" : "border-[#E6E3DC]"
            }`}
          >
            <div className="flex items-start justify-between">
              <div>
                <p className="font-mono text-[11px] uppercase tracking-wider text-[#8A867E]">
                  {role === "caller" ? "Total Paid on Fiber" : "Total Earned on Fiber"}
                </p>
                <div
                  id="meter-total-amount"
                  key={lastSettledId ?? "init"}
                  className="animate-tick-settle mt-1 font-mono text-3xl font-semibold tabular-nums text-[#141413]"
                >
                  {formatTokens(session.totalPaidTokens, session.asset)}
                </div>
              </div>

              <div className="text-right">
                <p className="font-mono text-[11px] uppercase tracking-wider text-[#8A867E]">
                  Call Duration
                </p>
                <div
                  id="meter-elapsed-time"
                  className="mt-1 font-mono text-3xl font-semibold tabular-nums text-[#141413]"
                >
                  {formatDuration(session.elapsedSeconds)}
                </div>
              </div>
            </div>

            {/* Next 10s Fiber Tick Bar */}
            <div className="mt-5">
              <div className="mb-1.5 flex items-center justify-between font-mono text-[11px]">
                <span className="flex items-center gap-1 font-medium text-[#0D7A5F]">
                  <Zap className="h-3.5 w-3.5" />
                  Next Fiber tick ({formatTokens(session.tickAmountTokens, session.asset)})
                </span>
                <span className="tabular-nums text-[#57544E]">
                  {session.status === "active" ? `in ${nextTickIn}s` : "stopped"}
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-[#F0EDE6]">
                <div
                  className="h-full rounded-full bg-[#0D7A5F] transition-all duration-700"
                  style={{ width: `${tickProgress}%` }}
                />
              </div>
            </div>

            {/* Session Cap Progress */}
            <div className="mt-4 border-t border-[#F0EDE6] pt-4">
              <div className="mb-1.5 flex items-center justify-between text-xs">
                <span className="text-[#57544E]">Session Spending Cap</span>
                <span className="font-mono font-medium tabular-nums text-[#141413]">
                  {formatTokens(session.totalPaidTokens, session.asset)} /{" "}
                  {formatTokens(session.budgetCapTokens, session.asset)}
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-[#F0EDE6]">
                <div
                  className={`h-full rounded-full transition-all duration-500 ${
                    capRatio >= 85 ? "bg-[#B85D19]" : "bg-[#141413]"
                  }`}
                  style={{ width: `${capRatio}%` }}
                />
              </div>
            </div>

            {/* Live Channel Liquidity */}
            {session.channelId && (
              <div className="mt-4 rounded-xl border border-[#E6E3DC] bg-[#FAF9F6] p-3 text-[11px]">
                <div className="flex items-center justify-between font-mono text-[#57544E]">
                  <span>Channel {shortHash(session.channelId, 8, 6)}</span>
                  {session.fundingTxHash && (
                    <a
                      href={pudgeExplorerTxUrl(session.fundingTxHash)}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-[#0D7A5F] hover:underline"
                    >
                      Explorer <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                </div>
                <div className="mt-2 grid grid-cols-2 gap-2 font-mono">
                  <div className="rounded bg-white px-2.5 py-1.5 border border-[#E6E3DC]">
                    <div className="text-[10px] text-[#8A867E]">Caller Channel Bal</div>
                    <div className="font-semibold tabular-nums text-[#141413]">
                      {session.callerChannelBalance != null
                        ? formatTokens(session.callerChannelBalance, session.asset)
                        : "—"}
                    </div>
                  </div>
                  <div className="rounded bg-white px-2.5 py-1.5 border border-[#E6E3DC]">
                    <div className="text-[10px] text-[#8A867E]">Expert Channel Bal</div>
                    <div className="font-semibold tabular-nums text-[#0D7A5F]">
                      {session.expertChannelBalance != null
                        ? formatTokens(session.expertChannelBalance, session.asset)
                        : "—"}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Live Fiber Settlement Feed */}
          <div className="flex flex-1 flex-col rounded-2xl border border-[#E6E3DC] bg-white p-5">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-[#57544E]">
                Live Fiber Settlement Feed
              </h2>
              <span className="font-mono text-[11px] text-[#8A867E]">
                {session.ticks.length} {session.ticks.length === 1 ? "tick" : "ticks"}
              </span>
            </div>

            {session.ticks.length === 0 ? (
              <div className="flex flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-[#E6E3DC] bg-[#FAF9F6] p-6 text-center text-xs text-[#8A867E]">
                <Zap className="mb-2 h-5 w-5 text-[#CFCBC2]" />
                Click <strong className="text-[#141413]">Start Metered Call</strong> to stream real
                10-second Fiber Testnet payments.
              </div>
            ) : (
              <div className="max-h-80 space-y-2 overflow-y-auto pr-1">
                {[...session.ticks].reverse().map((tick) => (
                  <div
                    key={`${tick.tickNumber}-${tick.paymentHash}`}
                    className="flex items-center justify-between rounded-xl border border-[#E6E3DC] bg-[#FAF9F6] px-3.5 py-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-semibold text-[#141413]">
                          Tick #{tick.tickNumber}
                        </span>
                        <span
                          className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-medium ${
                            tick.status === "settled"
                              ? "bg-[#0D7A5F]/10 text-[#0D7A5F]"
                              : "bg-[#B42318]/10 text-[#B42318]"
                          }`}
                        >
                          {tick.status === "settled" ? `✓ ${tick.latencyMs}ms` : "Failed"}
                        </span>
                      </div>
                      <div className="mt-0.5 truncate font-mono text-[10px] text-[#8A867E]">
                        hash: {shortHash(tick.paymentHash, 14, 8)}
                      </div>
                    </div>

                    <div className="shrink-0 text-right font-mono">
                      <div className="font-semibold tabular-nums text-[#141413]">
                        {role === "caller" ? "-" : "+"}
                        {formatTokens(tick.amountTokens, tick.asset)}
                      </div>
                      <div className="text-[10px] text-[#8A867E]">
                        fee: {tick.feeTokens.toFixed(6)}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </aside>
      </main>
    </div>
  );
}
