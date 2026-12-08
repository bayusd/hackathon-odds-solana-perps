// Hackathon Odds — seed the pre-seeded demo markets for the judge flow.
// Creates short-duration markets from the builder wallet (same wallet as the
// e2e test) and writes public/demo-markets.json so the /demo page lists them.
// Run on 1 Dec (after the hackathon opens), NOT during prep — demo markets
// only need to be fresh for judging week.
//
//   npm run seed:demo
//   WALLET=./scripts/devnet-wallet.json node scripts/seed-demo.cjs

const fs = require("fs");
const path = require("path");
const { Connection, Keypair, PublicKey, LAMPORTS_PER_SOL } = require("@solana/web3.js");
const { AnchorProvider, Wallet } = require("@anchor-lang/core");
const { PmAmmClient } = require("@pm-amm/sdk");

const RPC = process.env.RPC_URL || "https://api.devnet.solana.com";
const APP = "https://pm-amm-devnet.vercel.app";
const PROGRAM_ID = new PublicKey("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y");
const USDC_MINT = new PublicKey("3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ");
const WALLET_FILE = process.env.WALLET || path.join(__dirname, "devnet-wallet.json");
const OUT_FILE = path.join(__dirname, "..", "public", "demo-markets.json");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Demo markets: short durations so the resolve → claim loop is showable
// inside a judging session. The "instant" market ends 10 min after seeding;
// the others are live featured markets for the judge to trade.
// Seeded 8 Dec 2026 with 0.0722 SOL left after the e2e run: each
// createMarket locks ~0.0278 SOL of rent, so only 2 markets fit.
const DEMO_MARKETS = [
  {
    name: "Demo: will this demo market resolve YES?",
    durationSecs: 600, // 10 min — creator resolves YES + claims right after seeding
    initialPriceBps: 5000,
    depositUsdc: 50,
    note: "Pre-seeded for the judge flow: seeded 8 Dec 2026, resolved YES by the creator ~10 min later with winnings claimed — a completed resolve → claim loop on devnet.",
  },
  {
    name: "Will 100+ submissions be filed?",
    durationSecs: 10 * 86400, // live through judging (15 Dec)
    initialPriceBps: 5000,
    depositUsdc: 50,
    note: "Featured market — buy YES/NO with the burner wallet. Resolves on the official submissions count.",
  },
];

async function main() {
  if (!fs.existsSync(WALLET_FILE)) {
    console.error(`No builder wallet at ${WALLET_FILE} — run npm run test:e2e first (it creates + funds one).`);
    process.exit(1);
  }
  const kp = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(WALLET_FILE, "utf8"))));
  const conn = new Connection(RPC, "confirmed");
  // WS confirmations die through this VM's proxy; poll HTTP instead.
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
  const provider = new AnchorProvider(conn, new Wallet(kp), { commitment: "confirmed" });
  const client = PmAmmClient.fromProvider(provider, PROGRAM_ID, USDC_MINT);
  console.log(`builder wallet ${kp.publicKey.toBase58()}`);

  const seeded = [];
  for (const d of DEMO_MARKETS) {
    const created = await client.send.createMarket({
      name: d.name,
      durationSecs: d.durationSecs,
      initialPriceBps: d.initialPriceBps,
      depositUsdc: d.depositUsdc,
    });
    const m = await client.fetchMarket(new PublicKey(created.marketPda));
    const rec = {
      pda: created.marketPda,
      marketId: String(created.marketId),
      name: d.name,
      note: d.note,
      endTs: m.endTs.toNumber(),
      createTx: created.signature,
      url: `${APP}/market/${created.marketId}`,
    };
    seeded.push(rec);
    console.log(`seeded "${d.name}" → ${created.marketPda} tx ${created.signature}`);
    await sleep(1500); // gentle on the public devnet RPC
  }

  fs.writeFileSync(OUT_FILE, JSON.stringify({ seededAt: new Date().toISOString(), markets: seeded }, null, 2));
  console.log(`wrote ${OUT_FILE} (${seeded.length} markets)`);
  console.log(`\nAlso append these to TEST-LOG.md after seeding.`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
