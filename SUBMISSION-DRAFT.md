# Hackathon Odds — submission payload

> FINAL — submitted 1 Dec 2026 via hackathons.solana.com (main track).
> Editable until the deadline: **8 Dec 2026 21:00 UTC** (platform date).

## Title

**Hackathon Odds — prediction markets on the hackathon itself**

## Short description (247 chars)

Prediction markets on the Solana hackathon itself, powered by the pm-AMM: one-click
market creation (creator earns 50% of fees), one-tap burner trading, verifiable
resolution with public evidence. Live devnet board + labeled paper demo. $0 to try.

## Links

- Repo: https://github.com/bayusd/hackathon-odds-solana-perps (created 1 Dec 2026)
- Demo: https://bayusd.github.io/hackathon-odds-solana-perps/
- Video: GitHub release asset on the repo (see submission form)
- pm-AMM program: `GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y` (devnet)
- Hackathon: https://hackathons.solana.com/hackathons/perps-and-prediction-markets

## Tracks

- Main track only ($50,000 across 6 places, Solana Foundation judged).
- The PREDICT Spark $1,000 is an *investment*, not a grant — intentionally
  not applied for.

## Honest status (also stated in the submission form)

The pm-AMM devnet faucet's SOL reserve is empty (verified 29 Nov – 1 Dec
2026), so no fresh wallet can pay devnet fees right now (builder wallet:
5,000 mUSDC, 0 SOL). The app therefore runs a clearly labeled **paper demo
mode**: live devnet prices + official SDK math, simulated fills labeled
PAPER. The full on-chain integration (`createMarket / swap / resolve /
claim`) is wired to the same buttons and activates automatically once a
burner holds SOL. `npm run test:e2e` runs the complete on-chain cycle the
moment SOL lands; `TEST-LOG.md` records every attempt.

## If SOL lands before 8 Dec

1. `npm run test:e2e` → append tx signatures to `TEST-LOG.md`, push.
2. `npm run seed:demo` → on-chain demo markets appear on the Demo page; redeploy Pages.
3. Edit the submission ("Save changes") to add the Solscan proof links.
