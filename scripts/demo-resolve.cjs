// Resolve the seeded demo market YES + claim winnings after expiry.
const fs = require("fs");
const path = require("path");
const { Connection, Keypair, PublicKey } = require("@solana/web3.js");
const { AnchorProvider, Wallet } = require("@anchor-lang/core");
const { getAssociatedTokenAddressSync } = require("@solana/spl-token");
const { PmAmmClient } = require("@pm-amm/sdk");

const MARKET = new PublicKey("2ovjjfvxcqBZQJY668NJr3LR2YBQVsSwYZPvVKiFUpkM");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const conn = new Connection("https://api.devnet.solana.com", "confirmed");
  conn.confirmTransaction = async (s) => {
    const sig = typeof s === "string" ? s : s.signature;
    for (let i = 0; i < 90; i++) {
      const st = await conn.getSignatureStatuses([sig], { searchTransactionHistory: true });
      const v = st.value[0];
      if (v) {
        if (v.err) throw new Error(`tx ${sig} failed: ${JSON.stringify(v.err)}`);
        if (v.confirmationStatus === "confirmed" || v.confirmationStatus === "finalized") return { context: st.context, value: { err: null } };
      }
      await sleep(2000);
    }
    throw new Error(`tx ${sig} not confirmed in 180s`);
  };
  const kp = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(path.join(__dirname, "devnet-wallet.json"), "utf8"))));
  const client = PmAmmClient.fromProvider(new AnchorProvider(conn, new Wallet(kp), { commitment: "confirmed" }), new PublicKey("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y"), new PublicKey("3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ"));
  let m = await client.fetchMarket(MARKET);
  const endTs = m.endTs.toNumber();
  let wait = endTs - Math.floor(Date.now() / 1000) + 8;
  console.log(`endTs=${endTs} wait=${wait}s`);
  while (wait > 0) { const c = Math.min(wait, 20); await sleep(c * 1000); wait -= c; }
  const resolveSig = await client.send.resolveMarket(MARKET, "yes");
  console.log("DEMO RESOLVE tx", resolveSig);
  m = await client.fetchMarket(MARKET);
  console.log("winningSide", m.winningSide);
  const ata = getAssociatedTokenAddressSync(new PublicKey("3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ"), kp.publicKey);
  const before = Number((await conn.getTokenAccountBalance(ata)).value.uiAmount);
  const claimSig = await client.send.claimWinnings(MARKET);
  await sleep(3000);
  const after = Number((await conn.getTokenAccountBalance(ata)).value.uiAmount);
  console.log("DEMO CLAIM tx", claimSig, `mUSDC ${before} -> ${after} (+${after - before})`);
  fs.writeFileSync("/tmp/demo-resolve.json", JSON.stringify({ resolveTx: resolveSig, claimTx: claimSig, winningSide: m.winningSide, usdcBefore: before, usdcAfter: after, at: new Date().toISOString() }, null, 2));
}
main().catch((e) => { console.error(e); process.exit(1); });
