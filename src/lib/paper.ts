/**
 * Paper-demo engine — Hackathon Odds.
 *
 * WHY THIS EXISTS (honest disclosure): the pm-AMM devnet faucet currently
 * drips mUSDC but its SOL reserve is empty (verified 29 Nov – 1 Dec 2026,
 * `solSkipped: "reserve"`), and every other agent-side devnet SOL route is
 * closed. Without SOL nobody can pay transaction fees, so real swaps cannot
 * land right now. Paper mode lets anyone run the full
 * create → trade → resolve → claim loop immediately:
 *
 *  - Prices for on-chain markets come from LIVE devnet reserves via the
 *    official `@pm-amm/sdk/math` (`priceFromReserves`, `estimateSwapOutput`).
 *  - Fills are SIMULATED locally (virtual reserves, 2% fee, price impact).
 *    Nothing here touches the chain, and the UI labels every paper fill.
 *  - Paper markets are local-only markets seeded from the same templates
 *    used for real creation; the real creation path (`src/lib/pmamm.ts`)
 *    is unchanged and activates automatically once the burner holds SOL.
 *
 * Paper state lives in localStorage. Balances are play money (demo mUSDC).
 */
import { capitalPhi, estimateSwapOutput, phi, phiInv, priceFromReserves } from "@pm-amm/sdk/math";
import type { MarketView } from "./pmamm";
import { TEMPLATES } from "./templates";

const PAPER_KEY = "hackathon-odds:paper-v2";
export const PAPER_START_BALANCE = 1000; // demo mUSDC
const FEE = 0.02; // 2% swap fee, same as on-chain
const CREATOR_SHARE = 0.5; // creator earns 50% of the fee

export interface PaperPosition {
  yes: number;
  no: number;
}

export interface PaperMarket {
  id: string;
  name: string;
  evidenceLabel: string;
  evidenceUrl: string;
  createdTs: number;
  endTs: number;
  resolved: boolean;
  winningSide: 0 | 1 | 2; // 0 open, 1 YES, 2 NO
  claimed: boolean;
  seedUsdc: number;
  reserveYes: number; // raw (6dp) virtual reserves
  reserveNo: number;
  lZero: number; // L0; effective liquidity now = lZero * sqrt(seconds left)
  creatorFeesEarned: number; // demo mUSDC earned from paper trades
  volumeUsdc: number;
  trades: number;
}

export interface PaperTrade {
  marketId: string; // on-chain PDA or paper market id
  marketName: string;
  side: "yes" | "no";
  amountUsdc: number;
  tokensOut: number;
  priceAfter: number;
  ts: number;
}

interface PaperState {
  balance: number;
  positions: Record<string, PaperPosition>;
  /** virtual reserve offsets for on-chain markets: pda -> {x, y} raw */
  virtual: Record<string, { x: number; y: number }>;
  markets: PaperMarket[];
  trades: PaperTrade[];
  seeded: boolean;
}

function load(): PaperState {
  try {
    const raw = localStorage.getItem(PAPER_KEY);
    if (raw) return JSON.parse(raw) as PaperState;
  } catch {
    /* fresh state below */
  }
  return { balance: PAPER_START_BALANCE, positions: {}, virtual: {}, markets: [], trades: [], seeded: false };
}

function save(s: PaperState): void {
  try {
    localStorage.setItem(PAPER_KEY, JSON.stringify(s));
  } catch {
    /* private mode — paper state lives for this session only */
  }
}

let state: PaperState = load();

export function paperBalance(): number {
  return state.balance;
}

export function paperPosition(marketId: string): PaperPosition {
  return state.positions[marketId] ?? { yes: 0, no: 0 };
}

export function paperMarkets(): PaperMarket[] {
  return state.markets;
}

export function paperMarket(id: string): PaperMarket | undefined {
  return state.markets.find((m) => m.id === id);
}

export function paperTrades(): PaperTrade[] {
  return state.trades;
}

export function paperStats(): { trades: number; volume: number; fees: number; creatorFees: number } {
  const volume = state.trades.reduce((s, t) => s + t.amountUsdc, 0);
  const creatorFees = state.markets.reduce((s, m) => s + m.creatorFeesEarned, 0);
  return { trades: state.trades.length, volume, fees: volume * FEE, creatorFees };
}

/**
 * pm-AMM-consistent seed reserves for deposit D (raw) at price p.
 * Paper formulas: z = Phi_inv(p); pool value V = L*phi(z) = D;
 * x = L*(phi(z) - z*Phi(-z)); y = L*(phi(z) + z*Phi(z)).
 * (estimateSwapOutput assumes reserves on this invariant — arbitrary
 * reserves produce garbage quotes, verified against the SDK.)
 */
function seedReserves(p: number, depositRaw: number): { x: number; y: number; lEff: number } {
  const z = phiInv(p);
  const lEff = depositRaw / phi(z);
  const x = lEff * (phi(z) - z * (1 - capitalPhi(z)));
  const y = lEff * (phi(z) + z * capitalPhi(z));
  return { x, y, lEff };
}

function makePaperMarket(
  name: string,
  initialPriceBps: number,
  seedUsdc: number,
  durationSecs: number,
  evidenceLabel: string,
  evidenceUrl: string,
): PaperMarket {
  const now = Math.floor(Date.now() / 1000);
  const p = Math.min(0.99, Math.max(0.01, initialPriceBps / 10000));
  const { x, y, lEff } = seedReserves(p, seedUsdc * 1e6);
  return {
    id: `paper-${now}-${Math.random().toString(36).slice(2, 8)}`,
    name,
    evidenceLabel,
    evidenceUrl,
    createdTs: now,
    endTs: now + durationSecs,
    resolved: false,
    winningSide: 0,
    claimed: false,
    seedUsdc,
    reserveYes: x,
    reserveNo: y,
    lZero: lEff / Math.sqrt(Math.max(durationSecs, 1)),
    creatorFeesEarned: 0,
    volumeUsdc: 0,
    trades: 0,
  };
}

/** Seed the featured hackathon paper markets once (first visit). */
export function ensurePaperSeeded(): void {
  if (state.seeded) return;
  const closeTs = Math.floor(Date.UTC(2026, 11, 5, 21, 0, 0) / 1000); // submissions close 5 Dec 21:00 UTC
  const now = Math.floor(Date.now() / 1000);
  const dur = Math.max(3600, closeTs - now);
  for (const t of TEMPLATES.slice(0, 3)) {
    state.markets.push(makePaperMarket(t.question, t.initialPriceBps, t.depositUsdc, dur, t.evidenceLabel, t.evidenceUrl));
  }
  state.seeded = true;
  save(state);
}

export function paperLEff(m: PaperMarket): number {
  const now = Math.floor(Date.now() / 1000);
  return m.lZero * Math.sqrt(Math.max(m.endTs - now, 1));
}

export function paperPriceOf(m: PaperMarket): number {
  return priceFromReserves(m.reserveYes, m.reserveNo, paperLEff(m));
}

/** Current paper price for an on-chain market (live reserves + local virtual offset). */
export function paperPriceForChain(m: MarketView): number {
  const v = state.virtual[m.pda];
  if (!v) return m.yesPrice;
  return priceFromReserves(v.x, v.y, m.lEff);
}

export interface PaperFill {
  tokensOut: number;
  priceAfter: number;
  priceImpact: number;
  feeUsdc: number;
}

function applyFill(
  reserves: { x: number; y: number },
  lEff: number,
  side: "yes" | "no",
  amountUsdc: number,
): { fill: PaperFill; next: { x: number; y: number } } {
  const amountInRaw = amountUsdc * 1e6 * (1 - FEE);
  const { output, priceAfter, priceImpact } = estimateSwapOutput(reserves.x, reserves.y, lEff, amountInRaw, side);
  // usdcToYes mechanics: mint `amountIn` pairs (both reserves += amountIn),
  // then swap the NO leg into the pool (y += amountIn, x -= swapOut).
  // SDK `output` = total YES received (minted + swapped), so:
  //   x' = x + 2*amountIn - output,  y' = y + 2*amountIn   (buy YES)
  // Verified: priceFromReserves(x', y', lEff) == SDK priceAfter.
  const next =
    side === "yes"
      ? { x: reserves.x + 2 * amountInRaw - output, y: reserves.y + 2 * amountInRaw }
      : { x: reserves.x + 2 * amountInRaw, y: reserves.y + 2 * amountInRaw - output };
  return {
    fill: { tokensOut: output / 1e6, priceAfter, priceImpact, feeUsdc: amountUsdc * FEE },
    next,
  };
}

/** Paper-buy on a live on-chain market at its real devnet price. Simulated fill. */
export function paperBuyChain(m: MarketView, side: "yes" | "no", amountUsdc: number): PaperFill {
  if (amountUsdc <= 0) throw new Error("Enter an amount > 0.");
  if (amountUsdc > state.balance) throw new Error(`Not enough demo mUSDC (balance ${state.balance.toFixed(2)}).`);
  if (m.resolved) throw new Error("Market is resolved.");
  const reserves = state.virtual[m.pda] ?? { x: m.reserveYes, y: m.reserveNo };
  const { fill, next } = applyFill(reserves, m.lEff, side, amountUsdc);
  state.virtual[m.pda] = next;
  state.balance -= amountUsdc;
  const pos = paperPosition(m.pda);
  pos[side] += fill.tokensOut;
  state.positions[m.pda] = pos;
  state.trades.push({ marketId: m.pda, marketName: m.name, side, amountUsdc, tokensOut: fill.tokensOut, priceAfter: fill.priceAfter, ts: Date.now() });
  save(state);
  return fill;
}

/** Create a local paper market (demo of the real one-click creation flow). */
export function paperCreate(
  name: string,
  initialPriceBps: number,
  seedUsdc: number,
  durationSecs: number,
  evidenceLabel: string,
  evidenceUrl: string,
): PaperMarket {
  if (seedUsdc < 10) throw new Error("Seed liquidity must be at least 10 demo mUSDC.");
  if (seedUsdc > state.balance) throw new Error(`Not enough demo mUSDC (balance ${state.balance.toFixed(2)}).`);
  const m = makePaperMarket(name, initialPriceBps, seedUsdc, durationSecs, evidenceLabel, evidenceUrl);
  state.balance -= seedUsdc;
  state.markets.unshift(m);
  save(state);
  return m;
}

/** Paper-buy on a paper market. Creator (you) earns 50% of the 2% fee. */
export function paperBuyPaper(m: PaperMarket, side: "yes" | "no", amountUsdc: number): PaperFill {
  if (amountUsdc <= 0) throw new Error("Enter an amount > 0.");
  if (amountUsdc > state.balance) throw new Error(`Not enough demo mUSDC (balance ${state.balance.toFixed(2)}).`);
  if (m.resolved) throw new Error("Market is resolved.");
  const { fill, next } = applyFill({ x: m.reserveYes, y: m.reserveNo }, paperLEff(m), side, amountUsdc);
  m.reserveYes = next.x;
  m.reserveNo = next.y;
  m.volumeUsdc += amountUsdc;
  m.trades += 1;
  const creatorFee = fill.feeUsdc * CREATOR_SHARE;
  m.creatorFeesEarned += creatorFee;
  state.balance -= amountUsdc;
  state.balance += creatorFee; // you are the creator of your paper markets
  const pos = paperPosition(m.id);
  pos[side] += fill.tokensOut;
  state.positions[m.id] = pos;
  state.trades.push({ marketId: m.id, marketName: m.name, side, amountUsdc, tokensOut: fill.tokensOut, priceAfter: fill.priceAfter, ts: Date.now() });
  save(state);
  return fill;
}

/** Resolve a paper market (demo shortcut: allowed before endTs, labeled in UI). */
export function paperResolve(m: PaperMarket, side: "yes" | "no"): void {
  if (m.resolved) throw new Error("Already resolved.");
  m.resolved = true;
  m.winningSide = side === "yes" ? 1 : 2;
  save(state);
}

/** Claim paper winnings: 1 demo mUSDC per winning token. Returns payout. */
export function paperClaim(m: PaperMarket): number {
  if (!m.resolved) throw new Error("Market is not resolved yet.");
  if (m.claimed) throw new Error("Already claimed.");
  const pos = paperPosition(m.id);
  const payout = m.winningSide === 1 ? pos.yes : pos.no;
  m.claimed = true;
  state.balance += payout;
  save(state);
  return payout;
}

/** Claim paper winnings on an on-chain market position (simulated payout). */
export function paperClaimChain(m: MarketView): number {
  if (!m.resolved) throw new Error("Market is not resolved yet.");
  const pos = paperPosition(m.pda);
  const payout = m.winningSide === 1 ? pos.yes : pos.no;
  if (payout <= 0) throw new Error("No winning paper tokens to claim.");
  state.balance += payout;
  state.positions[m.pda] = { yes: 0, no: 0 };
  save(state);
  return payout;
}

export function paperReset(): void {
  state = { balance: PAPER_START_BALANCE, positions: {}, virtual: {}, markets: [], trades: [], seeded: false };
  ensurePaperSeeded();
  save(state);
}

// Re-export for UI convenience (seed math uses phiInv internally in SDK math).
export { phiInv };
