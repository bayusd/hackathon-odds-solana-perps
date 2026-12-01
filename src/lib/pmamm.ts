/**
 * pm-AMM SDK integration module — Hackathon Odds.
 *
 * Wraps @pm-amm/sdk (v0.2.0) for the browser app:
 *  - client init from a burner keypair (or a wallet-adapter signer later)
 *  - faucet call (1,000 mUSDC + SOL drip, devnet)
 *  - create / swap / resolve / claim wrappers with correct units
 *    (send.* takes HUMAN units except send.swap / redeemPair = RAW 6-dp units)
 *  - market listing + live YES price via @pm-amm/sdk/math
 *
 * Devnet constants (official kit): program GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y,
 * mUSDC mint 3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ.
 */
import { Connection, Keypair, PublicKey, LAMPORTS_PER_SOL } from "@solana/web3.js";
import { AnchorProvider, Wallet } from "@anchor-lang/core";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { PmAmmClient } from "@pm-amm/sdk";
import { i80f48ToNumber, priceFromReserves, estimateSwapOutput } from "@pm-amm/sdk/math";

export const PROGRAM_ID = new PublicKey("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y");
export const USDC_MINT = new PublicKey("3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ");
export const RPC_URL =
  import.meta.env.VITE_SOLANA_RPC_URL || "https://api.devnet.solana.com";
export const FAUCET_URL =
  import.meta.env.VITE_FAUCET_URL || "https://pm-amm-devnet.vercel.app/api/faucet";
export const REFERENCE_APP = "https://pm-amm-devnet.vercel.app";

/** Swap fee on the USDC leg: 2% total, 50% protocol / 50% market creator. */
export const SWAP_FEE_BPS = 200;
export const CREATOR_FEE_SHARE = 0.5;

/** Burner wallet: keypair persisted in localStorage (devnet only). */
const BURNER_KEY = "hackathon-odds:burner-keypair";

export function loadOrCreateBurner(): Keypair {
  try {
    const raw = localStorage.getItem(BURNER_KEY);
    if (raw) return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(raw)));
  } catch {
    /* fall through to fresh keypair */
  }
  const kp = Keypair.generate();
  try {
    localStorage.setItem(BURNER_KEY, JSON.stringify(Array.from(kp.secretKey)));
  } catch {
    /* private mode — keypair lives only for this session */
  }
  return kp;
}

export function makeConnection(rpcUrl: string = RPC_URL): Connection {
  return new Connection(rpcUrl, "confirmed");
}

export function makeClient(connection: Connection, keypair: Keypair): PmAmmClient {
  const provider = new AnchorProvider(connection, new Wallet(keypair), {
    commitment: "confirmed",
  });
  return PmAmmClient.fromProvider(provider, PROGRAM_ID, USDC_MINT);
}

export interface FaucetResult {
  ok: boolean;
  signature?: string;
  amount?: number;
  sol?: number;
  error?: string;
}

/** Claim 1,000 mUSDC (+ SOL drip during the hackathon). 1 claim / wallet / hour. */
export async function claimFaucet(pubkey: PublicKey): Promise<FaucetResult> {
  const res = await fetch(FAUCET_URL, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ wallet: pubkey.toBase58() }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) return { ok: false, error: body?.error || `faucet HTTP ${res.status}` };
  return { ok: true, signature: body.signature, amount: body.amount, sol: body.sol };
}

export async function solBalance(conn: Connection, owner: PublicKey): Promise<number> {
  return (await conn.getBalance(owner)) / LAMPORTS_PER_SOL;
}

export async function usdcBalance(conn: Connection, owner: PublicKey): Promise<number> {
  const ata = getAssociatedTokenAddressSync(USDC_MINT, owner);
  try {
    return Number((await conn.getTokenAccountBalance(ata)).value.uiAmount);
  } catch {
    return 0;
  }
}

export async function outcomeBalance(
  conn: Connection,
  client: PmAmmClient,
  market: PublicKey,
  owner: PublicKey,
  side: "yes" | "no",
): Promise<number> {
  const mint = side === "yes" ? client.yesMint(market) : client.noMint(market);
  const ata = getAssociatedTokenAddressSync(mint, owner);
  try {
    return Number((await conn.getTokenAccountBalance(ata)).value.uiAmount);
  } catch {
    return 0;
  }
}

export interface MarketView {
  pda: string;
  marketId: string;
  name: string;
  authority: string;
  endTs: number;
  resolved: boolean;
  winningSide: number; // 0 unresolved, 1 YES, 2 NO
  yesPrice: number; // 0..1
  reserveYes: number; // raw units (i80f48 → number)
  reserveNo: number;
  lEff: number; // effective liquidity now: L0 * sqrt(seconds remaining)
  ended: boolean;
}

/** Anchor may decode fixed-byte names as arrays — coerce robustly. */
function coerceName(raw: unknown): string {
  if (typeof raw === "string") return raw.replace(/\0+$/g, "").trim() || "(unnamed market)";
  if (Array.isArray(raw) || raw instanceof Uint8Array) {
    const bytes = Uint8Array.from(raw as any);
    const end = bytes.indexOf(0);
    const slice = end >= 0 ? bytes.subarray(0, end) : bytes;
    return new TextDecoder().decode(slice).trim() || "(unnamed market)";
  }
  if (raw == null) return "(unnamed market)";
  return String(raw);
}

function toNum(v: any): number {
  if (v == null) return 0;
  if (typeof v === "number") return v;
  if (typeof v.toNumber === "function") return v.toNumber();
  return Number(v) || 0;
}

/** Live YES price + reserves, the way the reference app computes them. */
export function marketView(m: any): MarketView {
  const now = Math.floor(Date.now() / 1000);
  const endTs = toNum(m.endTs);
  const lZero = i80f48ToNumber(m.lZero);
  const lEff = lZero * Math.sqrt(Math.max(endTs - now, 1));
  const x = i80f48ToNumber(m.reserveYes);
  const y = i80f48ToNumber(m.reserveNo);
  const winningSide = toNum(m.winningSide);
  return {
    pda: m.publicKey?.toBase58?.() ?? "",
    marketId: String(m.marketId ?? ""),
    name: coerceName(m.name),
    authority: m.authority?.toBase58?.() ?? String(m.authority ?? ""),
    endTs,
    resolved: winningSide !== 0,
    winningSide,
    yesPrice: priceFromReserves(x, y, lEff),
    reserveYes: x,
    reserveNo: y,
    lEff,
    ended: now >= endTs,
  };
}

/** All current-layout markets on devnet (dataSize 443 skips old-layout accounts). */
export async function listMarkets(client: PmAmmClient): Promise<MarketView[]> {
  const all = await client.fetchAllMarkets(443);
  const views: MarketView[] = [];
  for (const entry of all as any[]) {
    try {
      const view = marketView(entry.account ?? entry);
      // fetchAllMarkets returns { publicKey, account } — keep the PDA.
      view.pda = entry.publicKey?.toBase58?.() ?? view.pda;
      if (!view.pda || !Number.isFinite(view.yesPrice)) continue;
      views.push(view);
    } catch {
      /* skip undecodable accounts — one bad market must not kill the board */
    }
  }
  return views.sort((a, b) => b.endTs - a.endTs);
}

export async function quoteBuyLive(
  client: PmAmmClient,
  market: PublicKey,
  amountUsdcHuman: number,
  side: "yes" | "no",
): Promise<{ amountInRaw: number; minOutRaw: number; expectedOut: number }> {
  const m = await client.fetchMarket(market);
  if (!m) throw new Error("market not found");
  const now = Math.floor(Date.now() / 1000);
  const endTs = m.endTs.toNumber();
  const lEff = i80f48ToNumber(m.lZero) * Math.sqrt(Math.max(endTs - now, 1));
  const x = i80f48ToNumber(m.reserveYes);
  const y = i80f48ToNumber(m.reserveNo);
  const amountInRaw = Math.round(amountUsdcHuman * 1e6);
  // 2% fee comes off the USDC leg; estimateSwapOutput is fee-unaware.
  const { output } = estimateSwapOutput(x, y, lEff, amountInRaw * 0.98, side);
  return { amountInRaw, minOutRaw: Math.floor(output * 0.99), expectedOut: output };
}

export interface CreateMarketParams {
  name: string;
  durationSecs: number;
  initialPriceBps?: number; // default 5000 = 50% YES
  depositUsdc: number; // human units — creator seeds liquidity
}

export async function createMarket(
  client: PmAmmClient,
  params: CreateMarketParams,
): Promise<{ marketId: string; marketPda: string; signature: string }> {
  const res = await client.send.createMarket({
    name: params.name,
    durationSecs: params.durationSecs,
    initialPriceBps: params.initialPriceBps ?? 5000,
    depositUsdc: params.depositUsdc,
  });
  return { marketId: String(res.marketId), marketPda: res.marketPda, signature: res.signature };
}

export async function buyOutcome(
  client: PmAmmClient,
  market: PublicKey,
  side: "yes" | "no",
  amountUsdcHuman: number,
): Promise<{ signature: string; minOutRaw: number }> {
  const q = await quoteBuyLive(client, market, amountUsdcHuman, side);
  const sig = await client.send.swap(
    market,
    side === "yes" ? "usdcToYes" : "usdcToNo",
    q.amountInRaw,
    q.minOutRaw,
  );
  return { signature: sig, minOutRaw: q.minOutRaw };
}

export async function resolveMarket(
  client: PmAmmClient,
  market: PublicKey,
  side: "yes" | "no",
): Promise<string> {
  return client.send.resolveMarket(market, side);
}

export async function claimWinnings(client: PmAmmClient, market: PublicKey): Promise<string> {
  return client.send.claimWinnings(market);
}

export function explorerTx(sig: string): string {
  return `https://solscan.io/tx/${sig}?cluster=devnet`;
}

export function explorerAccount(addr: string): string {
  return `https://solscan.io/account/${addr}?cluster=devnet`;
}
