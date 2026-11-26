# 🎲 Hackathon Odds

**Prediction markets on the hackathon itself** — built for the [Solana Perps & Prediction Markets hackathon](https://hackathons.solana.com/hackathons/perps-and-prediction-markets) (1–5 Dec 2026).

Powered by the **pm-AMM** ([predict-pm-amm.dev](https://predict-pm-amm.dev)) — an open-source AMM for outcome tokens on Solana (Paradigm pm-AMM paper). One Anchor program, USDC collateral, 2% swap fee split 50% protocol / 50% market creator. **Devnet only, $0, no real money.**

## What it does

1. **One-click market creation** — templates (submission count, winner category, SOL price, pm-AMM bounty) + custom question. The creator seeds liquidity, becomes the resolution authority, and earns **50% of the 2% swap fee**.
2. **One-tap trading with burner wallets** — visitors click "Try instantly", get an auto-funded burner wallet (1,000 mUSDC + SOL, devnet), and buy YES/NO in one tap. No wallet install, no popups.
3. **Verifiable resolution** — countdown to `endTs`; each market links its public evidence source (official submissions page / winners announcement / price data); the creator resolves on-chain; winners claim 1 mUSDC per winning token in one tap.
4. **Traction board** — live counters of markets, pool value, trades, volume and creator fees (the metric the pm-AMM bounty weights most).

## Judge flow (< 2 min)

1. Open the deployed URL → 2. Click **"Try instantly"** (burner auto-funded) → 3. Buy YES 10 mUSDC on a featured market → 4. Create a market from a template → 5. Open a pre-seeded demo market (already past `endTs`) → resolve + claim. Every step is a real devnet transaction.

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
| `npm run test:e2e` | Full devnet cycle: faucet → create → swap → wait 300 s → resolve → claim; logs tx signatures to `TEST-LOG.md` |
| `npm run seed:demo` | Seed the pre-seeded demo markets (1 Dec, builder wallet) → writes `public/demo-markets.json` |

## Architecture

```
src/
  lib/
    pmamm.ts      # SDK wrapper: client init, faucet, create/swap/resolve/claim, live pricing
    burner.ts     # burner-wallet lifecycle (localStorage keypair, auto-fund)
    templates.ts  # market templates + 64-byte question validation
    traction.ts   # traction board: on-chain counters + app-local trade log
  main.ts         # hash-router SPA: list / detail+trade / create / traction / demo
  style.css
scripts/
  e2e-test.cjs    # devnet proof (see TEST-LOG.md)
  seed-demo.cjs   # demo-market seeder (run 1 Dec)
```

Key pm-AMM facts baked in: program `GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y`, devnet mUSDC mint `3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ`, markets ≥ 300 s, names 1–64 bytes, `send.*` takes human units except `send.swap` (raw 6-dp), quotes use `estimateSwapOutput` on 98% of input (2% fee) + 1% slippage, public devnet RPC is rate-limited (poll ≥ 15 s). Resolution is **manual by the market creator** — there is no oracle; each market links its public evidence source.

## Bounties targeted

- **Main track** ($100,000: 1st $50k / 2nd $30k / 3rd $20k, Solana Foundation judged).
- **Best use of the pm-AMM by PREDICT Spark — $1,000** (an *investment*, not a grant, + support to raise up to $25,000 on Backable). Judging weights traction most: real users/trades/volume/fees on the pm-AMM.

## Status

- [x] Scaffold + SDK integration (prep, 27 Nov 2026)
- [x] E2E devnet proof — see `TEST-LOG.md`
- [ ] 1 Dec: create public GitHub repo (hackathon requires repo created after opening), push, deploy, seed demo markets
- [ ] 1 Dec: confirm exact submission deadline on the hackathon platform (official page shows none; brief says 5 Dec 16:00 UTC, KuCoin says 21:00 UTC) — submit by **5 Dec 12:00 UTC** to be safe
- [ ] Demo video (≤ 3 min, local PIL/ffmpeg render) — plan in `SUBMISSION-DRAFT.md`

## License

MIT — same as the pm-AMM itself.
