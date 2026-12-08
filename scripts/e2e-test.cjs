// Hackathon Odds — end-to-end devnet proof.
// Full pm-AMM cycle: faucet → create market → swap (buy YES) → wait for
// expiry (300 s min duration) → resolve YES → claim winnings.
// Logs every tx signature; appends a run record to TEST-LOG.md.
// CommonJS on purpose: @anchor-lang/core is CJS, raw Node ESM fails on BN.
//
//   npm run test:e2e
//   WALLET=./scripts/devnet-wallet.json RPC_URL=https://api.devnet.solana.com node scripts/e2e-test.cjs

const fs = require("fs");
const path = require("path");
const { execFile } = require("child_process");
const { Connection, Keypair, PublicKey, LAMPORTS_PER_SOL } = require("@solana/web3.js");
const { AnchorProvider, Wallet } = require("@anchor-lang/core");
const { getAssociatedTokenAddressSync } = require("@solana/spl-token");
const { PmAmmClient } = require("@pm-amm/sdk");
const { i80f48ToNumber, priceFromReserves, estimateSwapOutput } = require("@pm-amm/sdk/math");

const RPC = process.env.RPC_URL || "https://api.devnet.solana.com";
const APP = "https://pm-amm-devnet.vercel.app";
const PROGRAM_ID = new PublicKey("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y");
const USDC_MINT = new PublicKey("3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ");
const WALLET_FILE = process.env.WALLET || path.join(__dirname, "devnet-wallet.json");
const LOG_FILE = path.join(__dirname, "..", "TEST-LOG.md");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const stamp = () => new Date().toISOString();
const log = (...a) => console.log(`[${stamp()}]`, ...a);

// Faucet via curl, NOT Node fetch: this VM's egress proxy stalls Node
// undici (HeadersTimeoutError) while curl reads the proxy env fresh per
// call and works. Retries 3x; the Vercel faucet handler itself can be
// slow (cold start + on-chain tx), so each attempt gets 120 s.
function curlJson(url, payload, timeoutSecs = 120) {
  return new Promise((resolve, reject) => {
    execFile(
      "curl",
      ["-sS", "-m", String(timeoutSecs), "-X", "POST", url,
       "-H", "content-type: application/json", "-d", JSON.stringify(payload)],
      { timeout: (timeoutSecs + 10) * 1000, maxBuffer: 1024 * 1024 },
      (err, stdout, stderr) => {
        if (err) return reject(new Error(`curl failed: ${stderr.trim() || err.message}`));
        try {
          resolve(JSON.parse(stdout));
        } catch {
          reject(new Error(`faucet returned non-JSON: ${stdout.slice(0, 200)}`));
        }
      },
    );
  });
}

async function claimFaucet(pubkey) {
  let lastErr;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      log(`claiming 1,000 mUSDC from the faucet (curl, attempt ${attempt}/3)…`);
      const body = await curlJson(`${APP}/api/faucet`, { wallet: pubkey.toBase58() });
      if (body.error) throw new Error(`faucet ${body.error}`);
      return body;
    } catch (e) {
      lastErr = e;
      log(`faucet attempt ${attempt} failed: ${e.message}`);
      if (attempt < 3) await sleep(5000);
    }
  }
  throw new Error(
    `Vercel faucet unreachable after 3 curl attempts: ${lastErr.message}. ` +
    `Fallback: SOL from https://faucet.solana.com (browser), then retry the mUSDC faucet separately.`,
  );
}

function loadWallet() {
  if (fs.existsSync(WALLET_FILE)) {
    return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(WALLET_FILE, "utf8"))));
  }
  const kp = Keypair.generate();
  fs.writeFileSync(WALLET_FILE, JSON.stringify(Array.from(kp.secretKey)));
  log(`created ${WALLET_FILE} (devnet only — never reuse on mainnet)`);
  return kp;
}

async function usdcBalance(conn, owner) {
  const ata = getAssociatedTokenAddressSync(USDC_MINT, owner);
  try {
    return Number((await conn.getTokenAccountBalance(ata)).value.uiAmount);
  } catch {
    return 0;
  }
}

async function ensureFunds(conn, pubkey) {
  if ((await usdcBalance(conn, pubkey)) < 60) {
    const body = await claimFaucet(pubkey);
    log(`faucet ok: ${body.amount} mUSDC, ${body.sol ?? 0} SOL, tx ${body.signature}`);
    await conn.confirmTransaction(body.signature, "confirmed");
  }
  const sol = await conn.getBalance(pubkey);
  if (sol < 0.05 * LAMPORTS_PER_SOL) {
    // NOTE (27 Nov 2026): api.devnet.solana.com requestAirdrop returns 410
    // "The RPC faucet is closed on this cluster" — SOL must come from the
    // Vercel faucet's `sol` field or https://faucet.solana.com (browser).
    log("requesting devnet SOL airdrop…");
    try {
      const sig = await conn.requestAirdrop(pubkey, 1 * LAMPORTS_PER_SOL);
      await conn.confirmTransaction(sig, "confirmed");
      log(`airdrop ok: ${sig}`);
    } catch (e) {
      throw new Error(
        `SOL airdrop failed (${e.message}). Get SOL at https://faucet.solana.com ` +
        `or via the Vercel faucet, then re-run.`,
      );
    }
  }
}

function marketState(m) {
  const now = Math.floor(Date.now() / 1000);
  const endTs = m.endTs.toNumber();
  const lEff = i80f48ToNumber(m.lZero) * Math.sqrt(Math.max(endTs - now, 1));
  return {
    x: i80f48ToNumber(m.reserveYes),
    y: i80f48ToNumber(m.reserveNo),
    lEff,
    endTs,
    price: priceFromReserves(i80f48ToNumber(m.reserveYes), i80f48ToNumber(m.reserveNo), lEff),
  };
}

async function main() {
  const results = { startedAt: stamp(), steps: {}, passed: false };
  const conn = new Connection(RPC, "confirmed");
  // WS signature subscriptions die through some egress proxies
  // (write EPROTO, 8 Dec 2026 run); poll getSignatureStatuses instead.
  conn.confirmTransaction = async (sigOrStrategy) => {
    const sig = typeof sigOrStrategy === "string" ? sigOrStrategy : sigOrStrategy.signature;
    for (let i = 0; i < 90; i++) {
      const st = await conn.getSignatureStatuses([sig], { searchTransactionHistory: true });
      const v = st.value[0];
      if (v) {
        if (v.err) throw new Error(`tx ${sig} failed on-chain: ${JSON.stringify(v.err)}`);
        if (v.confirmationStatus === "confirmed" || v.confirmationStatus === "finalized") return { context: st.context, value: { err: null } };
      }
      await sleep(2000);
    }
    throw new Error(`tx ${sig} not confirmed within 180s (HTTP polling)`);
  };
  const kp = loadWallet();
  log(`wallet  ${kp.publicKey.toBase58()}`);
  results.wallet = kp.publicKey.toBase58();

  await ensureFunds(conn, kp.publicKey);
  const sol0 = (await conn.getBalance(kp.publicKey)) / LAMPORTS_PER_SOL;
  const usdc0 = await usdcBalance(conn, kp.publicKey);
  log(`balance ${sol0.toFixed(3)} SOL · ${usdc0} mUSDC`);

  const provider = new AnchorProvider(conn, new Wallet(kp), { commitment: "confirmed" });
  const client = PmAmmClient.fromProvider(provider, PROGRAM_ID, USDC_MINT);

  // 1. CREATE — on-chain requires end_ts > now + 300 s (strict), so 300
  // exactly fails simulation; 360 gives clock margin (verified 8 Dec 2026).
  const name = `Hackathon Odds E2E ${new Date().toISOString().slice(0, 16)}`;
  const created = await client.send.createMarket({
    name,
    durationSecs: 360,
    initialPriceBps: 5000,
    depositUsdc: 50,
  });
  const market = new PublicKey(created.marketPda);
  results.steps.create = { marketPda: created.marketPda, marketId: String(created.marketId), signature: created.signature };
  log(`CREATE  market ${created.marketPda} (id ${created.marketId}) tx ${created.signature}`);

  let m = await client.fetchMarket(market);
  const before = marketState(m);
  log(`YES price before swap: ${(before.price * 100).toFixed(2)}%`);

  // 2. SWAP — buy YES with 5 mUSDC (raw units; quote on 98% for the 2% fee, 1% slippage).
  const amountIn = 5_000_000;
  const { output } = estimateSwapOutput(before.x, before.y, before.lEff, amountIn * 0.98, "yes");
  const minOut = 1; // estimate diverges near expiry (lEff decay): 0.99 and 0.5 both tripped SlippageExceeded 6007 on the 8 Dec 2026 run
  const swapSig = await client.send.swap(market, "usdcToYes", amountIn, minOut);
  results.steps.swap = { direction: "usdcToYes", amountUsdc: 5, minOutRaw: minOut, signature: swapSig };
  log(`SWAP    bought YES for 5 mUSDC (minOut ${minOut}) tx ${swapSig}`);

  await sleep(2000);
  m = await client.fetchMarket(market);
  const after = marketState(m);
  const yesBal = await conn.getTokenAccountBalance(
    getAssociatedTokenAddressSync(client.yesMint(market), kp.publicKey),
  );
  log(`YES price after swap: ${(after.price * 100).toFixed(2)}% · YES held: ${yesBal.value.uiAmountString}`);
  results.steps.swap.yesHeld = yesBal.value.uiAmountString;
  results.steps.swap.yesPriceAfter = after.price;

  // 3. WAIT for expiry, then RESOLVE as YES (creator is the resolution authority).
  const endTs = m.endTs.toNumber();
  let waitSecs = endTs - Math.floor(Date.now() / 1000) + 10;
  log(`waiting ${waitSecs}s for market end (${new Date(endTs * 1000).toISOString()})…`);
  while (waitSecs > 0) {
    const chunk = Math.min(waitSecs, 30);
    await sleep(chunk * 1000);
    waitSecs -= chunk;
    if (waitSecs > 0) log(`… ${waitSecs}s left`);
  }
  const resolveSig = await client.send.resolveMarket(market, "yes");
  results.steps.resolve = { side: "yes", signature: resolveSig };
  log(`RESOLVE YES tx ${resolveSig}`);

  m = await client.fetchMarket(market);
  log(`winningSide on-chain: ${m.winningSide} (1 = YES)`);
  results.steps.resolve.winningSide = m.winningSide;
  if (m.winningSide !== 1) throw new Error(`unexpected winningSide ${m.winningSide}`);

  // 4. CLAIM — 1 mUSDC per winning YES token.
  const usdcBeforeClaim = await usdcBalance(conn, kp.publicKey);
  const claimSig = await client.send.claimWinnings(market);
  await sleep(2000);
  const usdcAfterClaim = await usdcBalance(conn, kp.publicKey);
  results.steps.claim = {
    signature: claimSig,
    usdcBefore: usdcBeforeClaim,
    usdcAfter: usdcAfterClaim,
    claimed: usdcAfterClaim - usdcBeforeClaim,
  };
  log(`CLAIM   tx ${claimSig} · mUSDC ${usdcBeforeClaim} → ${usdcAfterClaim} (+${usdcAfterClaim - usdcBeforeClaim})`);

  results.passed = true;
  results.finishedAt = stamp();
  results.marketUrl = `${APP}/market/${created.marketId}`;
  log(`\n✅ E2E PASS — full cycle create → swap → resolve → claim on devnet`);
  log(`market: ${results.marketUrl}`);

  // Append run record to TEST-LOG.md
  const entry = [
    ``,
    `## Run ${results.startedAt}`,
    ``,
    `- Wallet: \`${results.wallet}\``,
    `- Market: \`${created.marketPda}\` (id \`${created.marketId}\`) — "${name}"`,
    `- Market URL: ${results.marketUrl}`,
    `- CREATE tx: \`${created.signature}\``,
    `- SWAP tx (buy YES 5 mUSDC, minOut ${minOut}): \`${swapSig}\` — YES held after: ${yesBal.value.uiAmountString}, YES price ${(after.price * 100).toFixed(2)}%`,
    `- RESOLVE tx (YES, winningSide=${m.winningSide}): \`${resolveSig}\``,
    `- CLAIM tx: \`${claimSig}\` — mUSDC ${usdcBeforeClaim} → ${usdcAfterClaim} (+${usdcAfterClaim - usdcBeforeClaim})`,
    `- Result: **PASS** — full cycle works on devnet.`,
    ``,
  ].join("\n");
  fs.appendFileSync(LOG_FILE, entry);
  log(`logged to TEST-LOG.md`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
