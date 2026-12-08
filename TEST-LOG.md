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

## Run 2026-12-08T20:21:47Z — PASS (resumed after WS confirm failure)

- Wallet: `66MBie5iDkPNdLzKCn6dMhK6EFHqLDaRWVcHDdcf4qEF` (0.1 SOL via Jumpbit devnet faucet, tx `4oexETUhGaKcobU6TMq2XjbgB8iYKVGxK434PioFnH4utWfbeckv8p44auHSRu8qDmJbLKjF5xHPQqNtDuEpY76X`; pm-AMM faucet deployment was 402 DEPLOYMENT_DISABLED, reserve authority held 11.50324997 SOL)
- Market: `AA5TsT5SSxsnWNgNtHda7dJowtHDq9fhLkbdvXortRzS` (id `104382393544594`) — "Hackathon Odds E2E 2026-12-08T20:21"
- Market URL: https://pm-amm-devnet.vercel.app/market/104382393544594
- CREATE tx: `JTxWyk6iepKpKjeZSuVvJMWLAXUdeMGimqNgec18Gv3CxKZKvTBpYPUrTUEFF759GS651b8hR2KPDE3AQSEsDpj` (finalized, slot 530941276; first attempt at durationSecs=300 failed simulation with InvalidDuration — on-chain requires end_ts > now + 300 strictly, fixed to 360; the 360 s create landed but WS confirmation died through the VM proxy, resumed via `scripts/e2e-resume.cjs` with HTTP polling confirmation)
- SWAP tx (buy YES 5 mUSDC, minOut 1): `WzASQaQGkv7MYfu9H7GfR5qJQiJpnJ17RPLjer1LvJgNq3qU1W45y7bZvgxUcNtgyTKyRsdUXFGLw5qSWayASdJ` — YES held after: 9.162228
- RESOLVE tx (YES, winningSide=1): `2qrKqV1oLZmZDNRn2cZz16hk4kfshDBDjjji6z6zEng1cYjoP1KEVaA21CXSQxcGyp26JCPFMBXm5iWVHadowjqk`
- CLAIM tx: `4Qj717HDJdDCKpL5njGLUvA2LJVMUDC3eCi2GwDrCnMnoE922HV3iDSYubQkFNWZeYiwUuw3EY54fY8D17nAHtUB` — mUSDC 10945.05 → 10954.212228 (+9.16222800000105)
- Result: **PASS** — full cycle create → swap → resolve → claim works on devnet.

## Seed 2026-12-08T20:30:50Z — demo markets

- "Demo: will this demo market resolve YES?" — market `2ovjjfvxcqBZQJY668NJr3LR2YBQVsSwYZPvVKiFUpkM` (id `182172533467620`), CREATE tx `3BGVRSAuJKp1a14hDtL4KrDziNo7ejueLa3JXxJEuT5i1eCP6skerJSkjYLZrJNJa5oARhFz2E4UZGsg3DAhyEQT`, SWAP (buy YES 5 mUSDC) tx `3y4Cqq8gGc51dJkYQSmvqf3ipaDGED5aue3qq4dorbdZL73Lh95zbG7Bh8uHa4vsQfVCSxwkW7PwVUEjV15NDs2Q`; resolve + claim appended below after expiry (20:40:24 UTC).
- "Will 100+ submissions be filed?" — market `6YxGb4rpaedYEHvxznNFz1tKKpSQxPBUXE8o2HK4oioy` (id `33769914526319`), CREATE tx `2vRbXKMPYxnpAxh8T2Yb3rNb1Cik8p6yxVUvUG6DmFdf6LhJCrQPxNPFUBgt5XYYv2eywKy6XKFVMWng6A13kmKi`, live until 2026-12-18 (through judging).
- Only 2 of the 4 planned seed markets were created: 0.0722 SOL remained after the e2e run and each createMarket locks ~0.0278 SOL of rent.
- Demo RESOLVE tx (YES, winningSide=1): `3qkAcoVtumBRWYy9cCQTLhgkiiq2pj5KWsF7LJ5yS2AyRoQArXqFTi3fU2rG9gH1pvay8T4aFyhywvr4vfXfKLsM`
- Demo CLAIM tx: `39bjPCg9aAmT9bxGLLUgXi39WwYUnFyMKgLorm2dpEPxRuXmJgNs7rxDLBePxHMKuL258YdvGZjQ32MnFgiHP8he` — mUSDC 10849.262228 → 10858.76513 (+9.502902)
- Submission e675221c-be0f-4c13-be55-fbd9e8d55baf edited with the e2e + seed proof at 20:30:08 UTC and 20:42:08 UTC (readback verified, before the 21:00 UTC deadline).
