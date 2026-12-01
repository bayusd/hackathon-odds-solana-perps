# Hackathon Odds — devnet test log

End-to-end proof runs of the full pm-AMM cycle
(faucet → create → swap → resolve → claim) on Solana devnet.
Each run appends its market address + all tx signatures below.

Program: `GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y`
mUSDC mint: `3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ`
RPC: `https://api.devnet.solana.com` · Faucet: `POST https://pm-amm-devnet.vercel.app/api/faucet`

Run with: `npm run test:e2e`

## Run 2026-11-26T20:47:49Z — INCOMPLETE (faucet timeout, no retry per approval timeout)

- Wallet: `66MBie5iDkPNdLzKCn6dMhK6EFHqLDaRWVcHDdcf4qEF` (fresh, `scripts/devnet-wallet.json`)
- Step failed: faucet `POST https://pm-amm-devnet.vercel.app/api/faucet` → `TypeError: fetch failed`, cause `HeadersTimeoutError: Headers Timeout Error` (undici, Node fetch).
- Verified after: wallet holds 0 SOL, no mUSDC token account — the faucet claim never landed.
- No market created, no tx signatures this run. E2E script itself is ready (`scripts/e2e-test.cjs`); re-run on 1 Dec. If the faucet keeps timing out from Node, try `curl` (egress proxy reads env fresh) or faucet.solana.com for SOL + faucet retry.
- NOTE: a retry of this run was NOT attempted — an approval for the action timed out unanswered; retry needs explicit go-ahead.

## Run 2026-11-26T20:58:49Z — FAIL (Vercel faucet POST hangs; retry blocked by timed-out approval)

- Wallet: `66MBie5iDkPNdLzKCn6dMhK6EFHqLDaRWVcHDdcf4qEF` (same as 03:47 run)
- Verified before run: wallet holds 0 SOL (getBalance via curl RPC, slot 526636060) and no mUSDC.
- Faucet via curl (the planned fix): `curl -m 90 -X POST https://pm-amm-devnet.vercel.app/api/faucet -d '{"wallet":"66MBie..."}'` → `curl: (28) Operation timed out after 90001 ms with 0 bytes received`. Same stall as Node fetch — NOT a Node-only problem.
- BUT: the site itself is alive via curl — homepage `GET /` = 200 in 1.7s, `GET /api/faucet` = 405 (POST-only) in 3.1s. So the POST handler itself hangs (cold start / on-chain step stall), not the host.
- The curl faucet attempt needed an approval that timed out unanswered — the POST retry is BLOCKED pending approval; do not re-run it without one.
- SOL fallback tried: `requestAirdrop` via curl RPC → HTTP 410 `{"code":410,"message":"The RPC faucet is closed on this cluster. Request test SOL at https://faucet.solana.com"}`. faucet.solana.com is reachable (200, Next.js app) but needs a browser form fill — subagent cannot do that; needs a browser task.
- Patch applied (27 Nov 03:58 WIB): `scripts/e2e-test.cjs` now calls the faucet via `curl` (child_process execFile, 3 attempts × 120 s) instead of Node fetch, and `ensureFunds` fails fast with a clear message when the RPC airdrop is closed. Syntax checked (`node --check` OK).
- `npm run build` re-run after the patch: PASS (tsc + vite, 253 modules, built in 8.51 s).
- No market created, no tx signatures this run. `npm run seed:demo` NOT run — wallet unfunded.
- Next step: (1) approve + retry the Vercel faucet POST (curl, longer timeout), or (2) browser task: claim SOL at faucet.solana.com for the wallet, then retry the mUSDC faucet separately. E2E cannot proceed without mUSDC — it is the only source.
