# Clocked — Pay-Per-Second Expert Calls on Nervos Fiber Network

> *"Book a tutor, dev, or consultant, pay by the second while you talk, and the meter stops the moment you hang up."*

Built for the **Nervos Community Catalyst — "Show Me the Use Case" Fiber Network Product Hackathon**.

---

## Why Clocked Needs Fiber Network

1. **Fixes two-way trust on live calls**: Today, callers pay upfront and risk a bad or short session, or experts talk first and risk not getting paid. With money streaming every 10 seconds over a Fiber payment channel, neither side is ever owed more than a few cents.
2. **Impossible on cards or L1**: You cannot charge a credit card every 10 seconds, and settling on-chain every 10 seconds would drown in L1 fees and block latency. Fiber settles off-chain HTLC invoices in **~170–200ms** with near-zero fees.
3. **Auto-pause protection + cryptographic receipts**: Callers set a strict session spending cap. If balance runs out mid-call, the call pauses automatically (muting tracks) until topped up. On hang-up, both parties get a verifiable receipt with every `payment_hash`, `payment_preimage`, and the on-chain CKB Pudge Testnet channel funding transaction.

---

## Transparency: Real vs. Simulated

- **Zero mocked or simulated payments.** Every single 10-second tick generates a real `new_invoice` on the Expert's Fiber Testnet node (`currency: "Fibt"`) and executes a real `send_payment` over a funded `ChannelReady` channel on **CKB Pudge Testnet** (`fnn v0.10.1`).
- **Dual Real Fiber Execution Modes**:
  - **Connected Testnet `fnn` Nodes (JSON-RPC)**: Uses live `fnn v0.10.1` nodes connected on CKB Pudge Testnet (supports both **CKB** and **RUSD xUDT** channels).
  - **Self-Custodial Browser Fiber WASM Node (`@fiber-pay/react` + `@nervosnetwork/fiber-js`)**: Callers can boot a full Fiber WASM node directly inside the browser (Passkey or Password) to auto-pay incoming 10-second invoices.
- **Real WebRTC Audio/Video**: Peer-to-peer `RTCPeerConnection` audio/video over WebSocket signaling (gracefully falls back to studio signal mode on devices without camera/mic permissions).

---

## Architecture

```
┌────────────────────────────┐         WebRTC P2P Audio/Video         ┌────────────────────────────┐
│  Caller Browser (Next.js)  │ ◀────────────────────────────────────▶ │  Expert Browser (Next.js)  │
│  + Optional Fiber WASM     │                                        │  + Live Meter & Receipt    │
└─────────────┬──────────────┘                                        └─────────────┬──────────────┘
              │ WebSocket (/ws)                                                     │ WebSocket (/ws)
              └──────────────────────────────┐        ┌─────────────────────────────┘
                                             ▼        ▼
                              ┌────────────────────────────────────┐
                              │  Clocked Signaling & Meter Server  │
                              │  (Node.js + TypeScript + ws)       │
                              └────────┬──────────────────┬────────┘
                                       │ JSON-RPC         │ JSON-RPC
                                       ▼                  ▼
                        ┌──────────────────────┐  ┌──────────────────────┐
                        │ Caller fnn v0.10.1   │  │ Expert fnn v0.10.1   │
                        │ (CKB Pudge Testnet)  │══│ (CKB Pudge Testnet)  │
                        └──────────────────────┘  └──────────────────────┘
                             Real Fiber Channel (CKB & RUSD xUDT)
```

---
