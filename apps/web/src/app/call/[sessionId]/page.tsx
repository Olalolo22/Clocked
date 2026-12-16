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
  iceServers: [{ urls: "stun:stun.l.google.com:19302" }],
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

