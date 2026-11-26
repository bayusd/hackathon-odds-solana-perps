# Hackathon Odds — submission payload draft

> DRAFT — prepared 27 Nov 2026 (prep only). Fill in the repo/demo/video links on
> 1 Dec after the repo is created and the app is deployed. DO NOT submit before
> the hackathon opens. Aim to submit by **5 Dec 12:00 UTC** (safe margin — exact
> deadline still to confirm, see "Open items").

## Title

**Hackathon Odds — prediction markets on the hackathon itself**

## Short description (≤ 280 chars)

Prediction markets on the Solana hackathon itself, powered by the pm-AMM: one-tap
trading with auto-funded burner wallets, one-click market creation (creator earns
50% of fees), and verifiable resolution with public evidence. Devnet, $0 to try.

## Description

Hackathon Odds turns the hackathon into a tradeable event. Anyone can open the
app and, in under two minutes, trade YES/NO on verifiable hackathon outcomes —
"Will 100+ submissions be filed?", "Will a prediction-market entry take 1st
place?", "Will the pm-AMM bounty get a winner?" — or create their own market in
one click from a template.

Built on the pm-AMM (Paradigm pm-AMM paper, open-source Anchor program):
- **One-click creation** — templates + custom question; the creator seeds
  liquidity, becomes resolution authority, and earns 50% of the 2% swap fee.
- **One-tap trading** — burner wallets auto-created and funded with 1,000 mUSDC
  + SOL from the faucet; no wallet install, no popups. Judges trade in seconds.
- **Verifiable resolution** — every market links its public evidence source
  (official submissions page, winners announcement, price data); the creator
  resolves on-chain after `endTs`; winners claim 1:1 in one tap.
- **Traction board** — live markets, pool value, trades, volume and creator
  fees, the metric the pm-AMM bounty weights most.

Why the pm-AMM: it is the only sponsor primitive that is genuinely usable from
a web demo with zero setup — pure TypeScript SDK, devnet faucet, burner-wallet
kit, full create → trade → resolve → claim cycle in ~5 minutes. The manual
resolution weakness is addressed in-product: each market must cite a public
evidence source, and the resolution panel shows it next to the resolve button.

Tech: Vite + TypeScript, `@pm-amm/sdk` v0.2.0, Solana devnet. No Rust, no
custom program, no paid infra.

## Links

- Repo: `https://github.com/<org>/hackathon-odds` ← CREATE ON 1 DEC (hackathon requires repo created after opening)
- Demo URL: `<deployed URL>` ← deploy 1 Dec (Vercel/Netlify free tier, devnet)
- Demo video: `<video URL>` ← render 1 Dec, ≤ 3 min (see plan below)
- pm-AMM program: `GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y` (devnet)

## Tracks / bounties

- Main track ($100,000)
- Best use of the pm-AMM by PREDICT Spark — $1,000 investment

## Demo-video plan (render 1 Dec, ≤ 3 min, local PIL/ffmpeg)

Renderer: PIL 2D canvas + TTS narration, same pattern as `~/workspace/anim-engine/`
(720×1280 or 1280×720, 12 fps, captions + lower-thirds). Record the real app
in the browser for the trading shots; animate the rest.

| # | Scene | Visual | Narration / caption |
|---|---|---|---|
| 1 | Hook (0:00–0:15) | Title card "Hackathon Odds" + hackathon logo motif, odds ticking | "What if you could bet on the hackathon itself?" |
| 2 | Try instantly (0:15–0:45) | Screen capture: open URL → "Try instantly" → burner funded 1,000 mUSDC | "No wallet. No install. One tap and you're trading." |
| 3 | Buy YES (0:45–1:15) | Screen capture: featured market, BUY YES 10 mUSDC, price moves, position appears | "Real pm-AMM pool, real devnet transaction." |
| 4 | Create a market (1:15–1:45) | Screen capture: template pick → launch → market live | "One click to create. The creator earns half the fee." |
| 5 | Resolve + claim (1:45–2:30) | Screen capture: demo market past end → resolve YES → claim, balance rises | "Resolution cites public evidence. Winners claim 1:1." |
| 6 | Traction board (2:30–2:50) | Traction board counters animating up | "Every trade is traction on the pm-AMM." |
| 7 | Outro (2:50–3:00) | Title + repo/demo links | "Hackathon Odds — trade the hackathon." |

## Open items (confirm 1 Dec)

1. **Exact submission deadline** — official page shows none; brief says 5 Dec
   16:00 UTC; KuCoin news says Dec 5 21:00 UTC. Confirm on the hackathon
   platform; submit by 5 Dec 12:00 UTC regardless.
2. **Repo creation** — must be created after the hackathon opens (1 Dec); push
   this scaffold then.
3. **Deployment** — deploy `dist/` to Vercel/Netlify free tier on 1 Dec; verify
   the judge flow end-to-end on the deployed URL (burner + faucet live).
4. **Demo markets** — run `npm run seed:demo` on 1 Dec; the 10-min demo market
   must be re-seeded shortly before any judging/demo recording.
5. **OrbitFlare free RPC** (optional) — claim Developer plan free for 1 week at
   hackathon start if the public devnet RPC rate-limits during judging.
