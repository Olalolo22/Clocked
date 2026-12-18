# Clocked — Pay-Per-Second Expert Calls on Nervos Fiber Network

> *"Book a tutor, dev, or consultant, pay by the second while you talk, and the meter stops the moment you hang up."*

Built for the **Nervos Community Catalyst — "Show Me the Use Case" Fiber Network Product Hackathon**.

## Demo

[Watch the Clocked demo on YouTube](https://youtu.be/8GvklZpgl1U) · [Open Clocked](https://clocked-beige.vercel.app)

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

## Quickstart

### 1. Run Two Fiber Testnet Nodes (`fnn v0.10.1`)

Download `fnn` from [`nervosnetwork/fiber` releases](https://github.com/nervosnetwork/fiber/releases), fund both testnet addresses via:
- **CKB Faucet**: https://faucet.nervos.org
- **RUSD Faucet** (for stablecoin channels): https://testnet0815.stablepp.xyz/faucet

Run Caller `fnn` on RPC `127.0.0.1:8227` and Expert `fnn` on RPC `127.0.0.1:8237`, connect peers, and open a channel.

Verify real 10-second streaming settlement directly:
```bash
npm run verify:fiber
```

### 2. Start Backend & Frontend

```bash
# Terminal 1 — Signaling & Fiber streaming server (port 4000)
cd apps/server && npm install && npm run dev

# Terminal 2 — Next.js App Router frontend (port 3000)
cd apps/web && npm install && npm run dev
```

### Environment Variables

| Service | Variable | Default | Description |
| --- | --- | --- | --- |
| `apps/server` | `PORT` | `4000` | HTTP + WebSocket port |
| `apps/server` | `CALLER_FIBER_RPC_URL` | `http://127.0.0.1:8227` | Caller `fnn` JSON-RPC URL |
| `apps/server` | `EXPERT_FIBER_RPC_URL` | `http://127.0.0.1:8237` | Expert `fnn` JSON-RPC URL |
| `apps/web` | `NEXT_PUBLIC_API_URL` | `http://127.0.0.1:4000` | Clocked backend HTTP URL |
| `apps/web` | `NEXT_PUBLIC_WS_URL` | `ws://127.0.0.1:4000` | Clocked backend WebSocket URL |

---

## User Flow

1. **Expert** creates a shareable booking link (`/book/[slug]`) with their rate in `CKB` or `RUSD`.
2. **Caller** opens the link, inspects live Fiber Testnet channel liquidity, sets a spending cap (e.g. `30 sec`, `1 min`, `2 min`), and enters the room.
3. Click **"Open Expert Tab"** to view both sides of the live WebRTC call side by side.
4. Click **"Start Metered Call"** — a real Fiber Testnet payment settles immediately and every 10 seconds (~170ms latency), updating both screens and live channel balances.
5. When the spending cap is reached, the call **auto-pauses** until topped up.
6. Click **"Hang Up"** — the meter stops instantly and generates a shareable **Cryptographic Receipt** (`/receipt/[sessionId]`) with every `payment_hash`, `payment_preimage`, and CKB Pudge Explorer link.


---

## Roadmap

### Exact-second billing

The current prototype charges a full 10-second increment immediately when a call starts, then attempts another payment every 10 seconds. A call that ends partway through an increment can therefore be charged for the full increment.

Planned improvement

- Track active billable seconds, excluding pauses.
- Settle completed 10-second intervals over Fiber and settle any remaining whole seconds when the call ends.
- Calculate charges from the agreed per-minute rate using integer asset base units and a documented rounding rule.
- Enforce the spending cap and handle failed or in-flight payments before finalizing the receipt.
- Test short calls, partial intervals, pause/resume, cap boundaries and payment failures on testnet.

This is planned work. The current demo uses fixed 10-second billing increments.

---

## Hosted Deployment (Docker + Vercel)

1. **Backend + Fiber Nodes (Railway / Fly.io / VPS)**:
   - Deploy `apps/server/Dockerfile` (or run `docker compose up -d` from the repo root) with a persistent volume mounted at `/data`.
   - Fund the generated `nodeA` and `nodeB` addresses once via `https://faucet.nervos.org` and open a channel between them; `/data` preserves keys and channels across restarts.
2. **Frontend (Vercel)**:
   - Import `Olalolo22/Clocked` in Vercel with **Root Directory** set to `apps/web`.
   - Set `BACKEND_URL` (e.g. `https://your-backend.up.railway.app`) and `NEXT_PUBLIC_WS_URL` (e.g. `wss://your-backend.up.railway.app`). See `apps/web/.env.example`.
