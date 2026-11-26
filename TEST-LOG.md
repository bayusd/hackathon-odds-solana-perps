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
