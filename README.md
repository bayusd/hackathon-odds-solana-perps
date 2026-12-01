# 🎲 Hackathon Odds

**Prediction markets on the hackathon itself** — built for the [Solana Perps & Prediction Markets hackathon](https://hackathons.solana.com/hackathons/perps-and-prediction-markets) (1–5 Dec 2026).

Powered by the **pm-AMM** ([predict-pm-amm.dev](https://predict-pm-amm.dev)) — an open-source AMM for outcome tokens on Solana (Paradigm pm-AMM paper). One Anchor program, USDC collateral, 2% swap fee split 50% protocol / 50% market creator. **Devnet only, $0, no real money.**

- **Live demo:** https://bayusd.github.io/hackathon-odds-solana-perps/
- **Repo:** https://github.com/bayusd/hackathon-odds-solana-perps

## What it does

1. **One-click market creation** — templates (submission count, winner category, SOL price, pm-AMM bounty) + custom question. The creator seeds liquidity, becomes the resolution authority, and earns **50% of the 2% swap fee**.
2. **One-tap trading with burner wallets** — visitors click "Try instantly", get an auto-funded burner wallet (1,000 mUSDC from the pm-AMM faucet, devnet), and buy YES/NO in one tap. No wallet install, no popups.
3. **Verifiable resolution** — countdown to `endTs`; each market links its public evidence source (official submissions page / winners announcement / price data); the creator resolves; winners claim 1 mUSDC per winning token in one tap.
4. **Traction board** — live counters of markets, pool value, trades, volume and creator fees, read straight from devnet (`fetchAllMarkets`).

## Paper demo mode (full disclosure)

The pm-AMM devnet faucet currently drips mUSDC but its **SOL reserve is empty** (verified 29 Nov – 1 Dec 2026), and the public devnet airdrop is closed — so right now no fresh wallet can pay devnet transaction fees (our builder wallet holds 5,000 mUSDC, 0 SOL). Instead of faking on-chain success, the app runs in a clearly labeled **paper demo mode**:

- Prices for on-chain markets are **live devnet reads** (real pm-AMM pools, real reserves).
- Fills are simulated locally with the official `@pm-amm/sdk/math` (`priceFromReserves`, `estimateSwapOutput`, 2% fee, price impact) and labeled **PAPER** everywhere. Paper numbers are never mixed into on-chain traction counters.
- The complete real integration — `createMarket / swap / resolve / claim` via `@pm-amm/sdk` — is wired to the same buttons and **activates automatically** the moment a burner holds SOL (the banner flips to green).
- `npm run test:e2e` runs the full on-chain cycle (faucet → create → swap → resolve → claim) as soon as the builder wallet receives SOL; `TEST-LOG.md` records every attempt honestly, including the faucet failures.

## Judge flow (< 2 min)

1. Open the demo URL → open a featured paper market → **BUY YES 10** (price moves, position appears).
2. **Create** a market from a template (10-minute duration) → trade it → **Resolve → Claim** — full loop in one session.
3. Click **"Try instantly"** — burner wallet auto-created + funded with 1,000 mUSDC. With SOL it executes real devnet transactions; without, paper mode carries the demo.
4. Browse 2,000+ live pm-AMM pools on the Markets page (search included) and the live Traction board.

## Setup

```bash
npm install
cp .env.example .env   # optional — defaults already point at public devnet RPC + faucet
npm run dev            # http://localhost:5173
npm run build          # tsc + vite build → dist/
```

No paid keys, no Rust/Anchor needed — pure TypeScript via `@pm-amm/sdk` v0.2.0.

## Scripts

| Script | What it does |
|---|---|
| `npm run dev` | Vite dev server |
| `npm run build` | Type-check + production build |
| `npm run test:e2e` | Full devnet cycle: faucet → create → swap → wait 300 s → resolve → claim; logs tx signatures to `TEST-LOG.md` (needs SOL) |
| `npm run seed:demo` | Seed on-chain demo markets from the builder wallet → writes `public/demo-markets.json` (needs SOL) |

## Architecture

```
src/
  lib/
    pmamm.ts      # SDK wrapper: client init, faucet, create/swap/resolve/claim, live pricing
    paper.ts      # paper-demo engine: simulated fills w/ official SDK math, paper markets, resolve/claim
    burner.ts     # burner-wallet lifecycle (localStorage keypair, auto-fund, SOL-aware)
    templates.ts  # market templates + 64-byte question validation
    traction.ts   # traction board: on-chain counters + app-local trade log
  main.ts         # hash-router SPA: list / detail+trade / create / traction / demo
  style.css
scripts/
  e2e-test.cjs    # devnet proof (see TEST-LOG.md)
  seed-demo.cjs   # on-chain demo-market seeder (runs once SOL lands)
```

Key pm-AMM facts baked in: program `GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y`, devnet mUSDC mint `3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ`, markets ≥ 300 s, names 1–64 bytes, `send.*` takes human units except `send.swap` (raw 6-dp), quotes use `estimateSwapOutput` on 98% of input (2% fee) + 1% slippage, public devnet RPC is rate-limited (poll ≥ 15 s). Resolution is **manual by the market creator** — there is no oracle; each market links its public evidence source.

## Tracks

- **Main track** ($50,000 across 6 places: $9,900 / $9,000 / $8,500 / $8,000 / $7,500 / $7,100 — Solana Foundation judged, per the official hackathon page).

## Status

- [x] Scaffold + SDK integration (prep, 27 Nov 2026)
- [x] Paper demo mode + live devnet reads (1 Dec 2026)
- [x] Public repo + GitHub Pages deploy (1 Dec 2026)
- [x] Demo video (local render, see submission)
- [ ] On-chain e2e proof — blocked only by devnet SOL (faucet reserve empty); script ready, runs the moment SOL lands
- [ ] Submit by **5 Dec 12:00 UTC** (submissions close 5 Dec)

## License

MIT — same as the pm-AMM itself.
