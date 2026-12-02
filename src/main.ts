// Buffer polyfill FIRST — @solana/web3.js needs it in the browser (pm-AMM kit §6).
import { Buffer } from "buffer";
(globalThis as any).Buffer = Buffer;

import { Keypair, PublicKey } from "@solana/web3.js";
import {
  buyOutcome,
  claimWinnings,
  createMarket,
  explorerAccount,
  explorerTx,
  listMarkets,
  makeClient,
  makeConnection,
  outcomeBalance,
  resolveMarket,
  type MarketView,
} from "./lib/pmamm";
import { BurnerWallet } from "./lib/burner";
import { CUSTOM_TEMPLATE, TEMPLATES, validateQuestion, type MarketTemplate } from "./lib/templates";
import { computeTraction, loadCreatedMarkets, loadTrades, recordTrade, registerCreatedMarket } from "./lib/traction";
import {
  ensurePaperSeeded,
  paperBalance,
  paperBuyChain,
  paperBuyPaper,
  paperClaim,
  paperClaimChain,
  paperCreate,
  paperMarket,
  paperMarkets,
  paperPosition,
  paperPriceForChain,
  paperPriceOf,
  paperReset,
  paperResolve,
  paperStats,
  paperTrades,
  type PaperMarket,
} from "./lib/paper";

const app = document.getElementById("app")!;
const burner = new BurnerWallet();
let markets: MarketView[] = [];
let marketsError: string | null = null;
let marketsLoadedAt = 0;
let tradeMode: "paper" | "chain" = "paper";
let listQuery = "";
let lastRenderedMarketsAt = -1;

const DEMO_MARKETS_URL = `${import.meta.env.BASE_URL}demo-markets.json`;

interface DemoMarket {
  pda: string;
  name: string;
  note: string;
  endTs: number;
}

function esc(s: unknown): string {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
}

/** Attach a listener at most once per element (guards against render races double-binding). */
function bindOnce(id: string, ev: string, fn: (e: Event) => void): void {
  const el = document.getElementById(id) as (HTMLElement & { __bound?: boolean }) | null;
  if (!el || el.__bound) return;
  el.__bound = true;
  el.addEventListener(ev, fn);
}

function fmtTs(ts: number): string {
  return new Date(ts * 1000).toLocaleString();
}

function countdown(endTs: number): string {
  const s = Math.max(0, endTs - Math.floor(Date.now() / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return h > 0 ? `${h}h ${m}m` : m > 0 ? `${m}m ${sec}s` : `${sec}s`;
}

function priceBarPct(pct: number): string {
  const p = Math.max(0, Math.min(100, Math.round(pct)));
  return `<div class="bar"><div class="bar-yes" style="width:${p}%"></div><div class="bar-no" style="width:${100 - p}%"></div></div>
  <div class="bar-labels"><span>YES ${p}%</span><span>NO ${100 - p}%</span></div>`;
}

function priceBar(m: MarketView): string {
  return priceBarPct(paperPriceForChain(m) * 100);
}

function nav(active: string): string {
  const link = (hash: string, label: string) =>
    `<a href="#${hash}" class="${active === hash ? "active" : ""}">${label}</a>`;
  return `<header>
    <a href="#/" class="logo">🎲 Hackathon Odds</a>
    <nav>${link("/", "Markets")}${link("/create", "Create")}${link("/traction", "Traction")}${link("/demo", "Demo")}</nav>
    <button id="burner-btn" class="btn btn-primary">Try instantly</button>
  </header>
  <div id="burner-status" class="burner-status"></div>
  ${modeBanner()}`;
}

/** Honest mode banner: paper vs on-chain, and why. */
function modeBanner(): string {
  if (burner.canTradeOnChain) {
    return `<div class="banner banner-ok">🟢 <b>On-chain mode available</b> — your burner holds SOL, so real devnet trades, market creation, resolution and claims will execute on-chain. Paper mode stays available for practice.</div>`;
  }
  return `<div class="banner banner-warn">🟡 <b>Paper demo mode</b> — prices are live from devnet pm-AMM pools, fills are simulated locally (labeled PAPER, nothing touches the chain). Real trades need SOL for fees; the pm-AMM faucet's SOL reserve is currently empty, so on-chain trading unlocks automatically the moment your burner holds SOL. <a href="#/demo">How the demo works →</a></div>`;
}

function renderBurnerStatus(): void {
  const el = document.getElementById("burner-status");
  if (!el) return;
  const s = burner.state;
  const paper = ` · 📄 Paper balance: <b>${paperBalance().toFixed(2)} demo mUSDC</b>`;
  if (s.status === "idle") {
    el.innerHTML = `No wallet connected — click <b>Try instantly</b> for a free burner wallet (faucet: 1,000 mUSDC, devnet)${paper}. Paper trading works right away, no wallet needed.`;
  } else if (s.status === "ready" && s.keypair) {
    el.innerHTML = `🟢 Burner <code>${esc(s.keypair.publicKey.toBase58().slice(0, 8))}…${esc(s.keypair.publicKey.toBase58().slice(-4))}</code> · <b>${s.usdc.toFixed(2)} mUSDC</b> · ${s.sol.toFixed(3)} SOL${s.sol < 0.02 ? " (SOL needed for on-chain fees — paper mode active)" : ""} · <a href="${explorerAccount(s.keypair.publicKey.toBase58())}" target="_blank" rel="noreferrer">Solscan</a>${paper}`;
  } else if (s.status === "error") {
    el.innerHTML = `🔴 Burner failed: ${esc(s.error || "unknown error")} — <button class="btn btn-small" id="burner-retry">Retry</button>${paper}`;
    document.getElementById("burner-retry")?.addEventListener("click", () => void initBurner());
  } else {
    el.innerHTML = `⏳ Burner wallet: ${s.status}…${paper}`;
  }
  const btn = document.getElementById("burner-btn") as HTMLButtonElement | null;
  if (btn) {
    btn.disabled = s.status === "creating" || s.status === "funding";
    btn.textContent = s.status === "ready" ? "Burner ready ✓" : "Try instantly";
  }
}

async function initBurner(): Promise<void> {
  renderBurnerStatus();
  await burner.init();
  if (burner.canTradeOnChain) tradeMode = "chain";
  renderBurnerStatus();
  await render(); // refresh balances-dependent views
}

async function refreshMarkets(force = false): Promise<void> {
  if (!force && Date.now() - marketsLoadedAt < 15_000 && markets.length) return; // kit: poll ≥15s
  try {
    const conn = makeConnection();
    const client = makeClient(conn, burner.state.keypair ?? Keypair.generate());
    markets = await listMarkets(client);
    marketsError = null;
    marketsLoadedAt = Date.now();
  } catch (e: any) {
    marketsError = e?.message ?? String(e);
  }
}

function isFeatured(m: MarketView): boolean {
  const created = loadCreatedMarkets().some((c) => c.pda === m.pda);
  const tpl = TEMPLATES.some((t) => t.question === m.name);
  const kw = /hackathon|submission|winner|1st place|pm-amm/i.test(m.name);
  return created || tpl || kw;
}

function chainCard(m: MarketView): string {
  const pos = paperPosition(m.pda);
  return `
    <a class="card" href="#/market/${encodeURIComponent(m.pda)}">
      <div class="card-title">${esc(m.name)} <span class="badge badge-chain">ON-CHAIN</span></div>
      ${priceBar(m)}
      <div class="card-meta">
        <span>${m.resolved ? `✅ Resolved ${m.winningSide === 1 ? "YES" : "NO"}` : m.ended ? "⏱ Ended — awaiting resolution" : `⏳ ${countdown(m.endTs)} left`}</span>
        <span>ends ${fmtTs(m.endTs)}</span>
      </div>
      ${pos.yes > 0 || pos.no > 0 ? `<div class="card-meta"><span>📄 Paper position: ${pos.yes.toFixed(2)} YES · ${pos.no.toFixed(2)} NO</span></div>` : ""}
    </a>`;
}

function paperCard(m: PaperMarket): string {
  const pos = paperPosition(m.id);
  const ended = Math.floor(Date.now() / 1000) >= m.endTs;
  return `
    <a class="card card-paper" href="#/paper/${encodeURIComponent(m.id)}">
      <div class="card-title">${esc(m.name)} <span class="badge badge-paper">PAPER DEMO</span></div>
      ${priceBarPct(paperPriceOf(m) * 100)}
      <div class="card-meta">
        <span>${m.resolved ? `✅ Resolved ${m.winningSide === 1 ? "YES" : "NO"}${m.claimed ? " · claimed" : ""}` : ended ? "⏱ Ended — ready to resolve" : `⏳ ${countdown(m.endTs)} left`}</span>
        <span>${m.trades === 0 ? "Be the first to trade →" : `vol ${m.volumeUsdc.toFixed(0)} · ${m.trades} trades`}</span>
      </div>
      ${pos.yes > 0 || pos.no > 0 ? `<div class="card-meta"><span>📄 Your position: ${pos.yes.toFixed(2)} YES · ${pos.no.toFixed(2)} NO</span></div>` : ""}
    </a>`;
}

function viewList(): string {
  const live = markets.filter((m) => !m.resolved && !m.ended);
  const featured = live.filter(isFeatured);
  const q = listQuery.trim().toLowerCase();
  const rest = live.filter((m) => !isFeatured(m) && (!q || m.name.toLowerCase().includes(q)));
  const shown = rest.slice(0, 24);
  const papers = paperMarkets();
  return `<section>
    <h1>Prediction markets on the hackathon itself</h1>
    <p class="lede">Trade YES/NO on verifiable outcomes of the Solana Perps &amp; Prediction Markets hackathon —
    powered by the <b>pm-AMM</b> on Solana devnet. Create your own market in one click and earn
    <b>50% of the 2% swap fee</b> as its creator. Resolution cites public evidence on every market.</p>
    ${marketsError ? `<div class="banner banner-warn">🔄 <b>Live devnet board is reconnecting</b> — the public devnet RPC did not answer just now (it is rate-limited and refreshes every 15s). The paper markets below are fully playable meanwhile, priced with the official pm-AMM math.</div>` : ""}
    <h2>Featured hackathon markets — paper demo (${papers.length})</h2>
    <p class="muted">Local demo markets priced with the official pm-AMM math. Full loop works now: trade → resolve → claim. <a href="#/create">Create your own →</a></p>
    <div class="grid">${papers.map(paperCard).join("") || "<p>No paper markets yet.</p>"}</div>
    ${featured.length ? `<h2>Featured on-chain markets (${featured.length})</h2><div class="grid">${featured.map(chainCard).join("")}</div>` : ""}
    <h2>Live pm-AMM markets on devnet (${live.length})</h2>
    <p class="muted">Real pools read live from devnet (program <code>GV1F…TwN16y</code>). Showing ${shown.length} of ${rest.length}${q ? ` matching “${esc(listQuery)}”` : ""} — search to narrow down.</p>
    <p><input id="market-search" type="search" placeholder="Search markets…" value="${esc(listQuery)}" class="search" /></p>
    <div class="grid">${shown.map(chainCard).join("") || (marketsError ? "<p class=\"muted\">Waiting for the next devnet refresh…</p>" : "<p>No markets match.</p>")}</div>
    <p class="muted">Devnet only — test money, no real value. On-chain markets refresh every 15s (public devnet RPC is rate-limited).</p>
  </section>`;
}

function bindList(): void {
  const input = document.getElementById("market-search") as HTMLInputElement | null;
  if (!input) return;
  let t: ReturnType<typeof setTimeout> | undefined;
  input.addEventListener("input", () => {
    clearTimeout(t);
    t = setTimeout(() => {
      listQuery = input.value;
      void render().then(() => {
        const el = document.getElementById("market-search") as HTMLInputElement | null;
        el?.focus();
        el?.setSelectionRange(el.value.length, el.value.length);
      });
    }, 300);
  });
}

function viewCreate(): string {
  const opts = [...TEMPLATES, CUSTOM_TEMPLATE]
    .map((t) => `<option value="${t.id}">${esc(t.title)} — ${esc(t.question || "your own question")}</option>`)
    .join("");
  const chainOk = burner.canTradeOnChain;
  return `<section>
    <h1>Create a market</h1>
    <p class="lede">Pick a template or write your own question. You seed the liquidity (min ~10 mUSDC),
    you become the resolution authority, and you earn <b>50% of the 2% swap fee</b> on every trade.</p>
    <div class="mode-toggle">
      <button id="mode-paper" class="btn ${tradeMode === "paper" ? "btn-primary" : ""}">📄 Paper market (demo, instant)</button>
      <button id="mode-chain" class="btn ${tradeMode === "chain" ? "btn-primary" : ""}" ${chainOk ? "" : "disabled title=\"Needs a burner with SOL\""}>⛓️ On-chain market ${chainOk ? "" : "(needs SOL)"}</button>
    </div>
    <form id="create-form" class="form">
      <label>Template
        <select id="tpl">${opts}</select>
      </label>
      <label>Question (max 64 bytes — pm-AMM limit)
        <input id="q" type="text" maxlength="64" placeholder="Will …?" />
      </label>
      <label>Initial YES price (%)
        <input id="price" type="number" min="1" max="99" value="50" />
      </label>
      <label>Seed liquidity (${tradeMode === "paper" ? "demo " : ""}mUSDC)
        <input id="deposit" type="number" min="10" value="50" />
      </label>
      <label>Duration
        <select id="dur">
          <option value="600">10 minutes (demo loop)</option>
          <option value="3600">1 hour (demo)</option>
          <option value="86400" selected>1 day</option>
          <option value="345600">4 days (until judging)</option>
        </select>
      </label>
      <label>Evidence link (public source the resolver must cite)
        <input id="evidence" type="url" placeholder="https://…" />
      </label>
      <button class="btn btn-primary" type="submit">${tradeMode === "paper" ? "Launch paper market" : "Launch market on devnet"}</button>
      <p id="create-msg" class="msg"></p>
    </form>
    <p class="muted">${tradeMode === "paper"
      ? `Paper markets use your demo balance (${paperBalance().toFixed(2)} demo mUSDC) and the official pm-AMM pricing math. They are local simulations — clearly labeled, never presented as on-chain.`
      : "On-chain creation seeds a real pm-AMM pool from your burner wallet. You need a funded burner first — click “Try instantly” above."}</p>
  </section>`;
}

function bindCreate(): void {
  bindOnce("mode-paper", "click", () => { tradeMode = "paper"; void render(); });
  bindOnce("mode-chain", "click", () => { tradeMode = "chain"; void render(); });
  const form = document.getElementById("create-form") as HTMLFormElement | null;
  if (!form) return;
  const tplSel = document.getElementById("tpl") as HTMLSelectElement;
  const q = document.getElementById("q") as HTMLInputElement;
  const price = document.getElementById("price") as HTMLInputElement;
  const dep = document.getElementById("deposit") as HTMLInputElement;
  const dur = document.getElementById("dur") as HTMLSelectElement;
  const ev = document.getElementById("evidence") as HTMLInputElement;
  const msg = document.getElementById("create-msg")!;

  const applyTpl = () => {
    const t: MarketTemplate = [...TEMPLATES, CUSTOM_TEMPLATE].find((x) => x.id === tplSel.value)!;
    q.value = t.question;
    price.value = String(Math.round(t.initialPriceBps / 100));
    dep.value = String(t.depositUsdc);
    ev.value = t.evidenceUrl;
    dur.value = String(t.durationSecs);
  };
  tplSel.addEventListener("change", applyTpl);
  applyTpl();

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const err = validateQuestion(q.value.trim());
    if (err) { msg.textContent = err; msg.className = "msg error"; return; }
    const tpl = [...TEMPLATES, CUSTOM_TEMPLATE].find((x) => x.id === tplSel.value)!;
    if (tradeMode === "paper") {
      try {
        const m = paperCreate(
          q.value.trim(),
          Math.round(Number(price.value) * 100),
          Number(dep.value),
          Number(dur.value),
          tpl.evidenceLabel,
          ev.value.trim() || tpl.evidenceUrl,
        );
        msg.innerHTML = `✅ Paper market live! <a href="#/paper/${encodeURIComponent(m.id)}">Open it</a> — trade it, then resolve + claim to see the full loop.`;
        msg.className = "msg ok";
        renderBurnerStatus();
      } catch (e: any) {
        msg.textContent = `Failed: ${e?.message ?? String(e)}`;
        msg.className = "msg error";
      }
      return;
    }
    if (!burner.canTradeOnChain || !burner.state.client) {
      msg.textContent = "On-chain creation needs a burner with SOL — click “Try instantly” and check the SOL balance, or use paper mode.";
      msg.className = "msg error";
      return;
    }
    msg.textContent = "Launching market on devnet…";
    msg.className = "msg";
    try {
      const res = await createMarket(burner.state.client, {
        name: q.value.trim(),
        durationSecs: Number(dur.value),
        initialPriceBps: Math.round(Number(price.value) * 100),
        depositUsdc: Number(dep.value),
      });
      registerCreatedMarket(res.marketPda, q.value.trim());
      await burner.refresh();
      msg.innerHTML = `✅ Market live! <a href="#/market/${encodeURIComponent(res.marketPda)}">Open it</a> · <a href="${explorerTx(res.signature)}" target="_blank" rel="noreferrer">tx</a>`;
      msg.className = "msg ok";
      await refreshMarkets(true);
    } catch (e: any) {
      msg.textContent = `Failed: ${e?.message ?? String(e)}`;
      msg.className = "msg error";
    }
  });
}

function tradeBox(mode: "paper" | "chain", chainOk: boolean): string {
  return `<div class="mode-toggle">
      <button id="mode-paper" class="btn ${mode === "paper" ? "btn-primary" : ""}">📄 Paper</button>
      <button id="mode-chain" class="btn ${mode === "chain" ? "btn-primary" : ""}" ${chainOk ? "" : "disabled title=\"Needs a burner with SOL\""}>⛓️ On-chain ${chainOk ? "" : "(needs SOL)"}</button>
    </div>
    <label>Amount (${mode === "paper" ? "demo " : ""}mUSDC) <input id="amt" type="number" min="1" value="10" /></label>
    <div class="btn-row">
      <button id="buy-yes" class="btn btn-yes">BUY YES</button>
      <button id="buy-no" class="btn btn-no">BUY NO</button>
    </div>
    <p id="trade-msg" class="msg"></p>
    <div id="position"></div>`;
}

function viewDetail(pda: string): string {
  const m = markets.find((x) => x.pda === pda);
  if (!m) return `<section><p>Market not found (it may be an old-layout account). <a href="#/">Back to markets</a></p></section>`;
  const tpl = TEMPLATES.find((t) => t.question === m.name);
  const isCreator = burner.state.keypair?.publicKey.toBase58() === m.authority;
  const chainOk = burner.canTradeOnChain;
  const mode = chainOk ? tradeMode : "paper";
  return `<section>
    <p><a href="#/">← All markets</a></p>
    <h1>${esc(m.name)} <span class="badge badge-chain">ON-CHAIN</span></h1>
    ${priceBar(m)}
    <div class="detail-grid">
      <div>
        <p><b>Status:</b> ${m.resolved ? `Resolved ${m.winningSide === 1 ? "YES" : "NO"}` : m.ended ? "Ended — awaiting resolution" : `Live, ${countdown(m.endTs)} left`}</p>
        <p><b>Ends:</b> ${fmtTs(m.endTs)}</p>
        <p><b>Creator (resolution authority):</b> <code>${esc(m.authority.slice(0, 8))}…${esc(m.authority.slice(-4))}</code>${isCreator ? " (you)" : ""}</p>
        <p><b>Pool:</b> ${(m.reserveYes / 1e6).toFixed(2)} YES + ${(m.reserveNo / 1e6).toFixed(2)} NO in reserves (live devnet read)</p>
        <p><b>Fee:</b> 2% on the USDC leg, 50% to the creator</p>
        <p><b>Market account:</b> <a href="${explorerAccount(m.pda)}" target="_blank" rel="noreferrer">Solscan</a></p>
        ${tpl ? `<p><b>Resolution evidence:</b> ${esc(tpl.evidenceLabel)} — <a href="${esc(tpl.evidenceUrl)}" target="_blank" rel="noreferrer">source</a></p>` : ""}
      </div>
      <div class="trade-box">
        <h2>Trade</h2>
        ${tradeBox(mode, chainOk)}
        ${m.resolved ? `
          <h2>Claim winnings</h2>
          <button id="claim" class="btn btn-primary">Claim 1 mUSDC per winning token</button>
          <p id="claim-msg" class="msg"></p>` : ""}
        ${m.ended && !m.resolved && isCreator ? `
          <h2>Resolve (you are the creator)</h2>
          <p class="muted">Cite the evidence above, then resolve. Winners claim 1 mUSDC per winning token.</p>
          <div class="btn-row">
            <button id="resolve-yes" class="btn btn-yes">Resolve YES</button>
            <button id="resolve-no" class="btn btn-no">Resolve NO</button>
          </div>
          <p id="resolve-msg" class="msg"></p>` : ""}
      </div>
    </div>
  </section>`;
}

async function bindDetail(pda: string): Promise<void> {
  const m = markets.find((x) => x.pda === pda);
  if (!m) return;
  const pub = new PublicKey(pda);
  const chainOk = burner.canTradeOnChain;
  const mode = chainOk ? tradeMode : "paper";
  const msg = (id: string, text: string, cls = "") => {
    const el = document.getElementById(id);
    if (el) { el.textContent = text; el.className = `msg ${cls}`; }
  };
  bindOnce("mode-paper", "click", () => { tradeMode = "paper"; void render(); });
  bindOnce("mode-chain", "click", () => { tradeMode = "chain"; void render(); });

  const refreshPosition = async () => {
    const el = document.getElementById("position");
    if (!el) return;
    const pp = paperPosition(pda);
    let chainLine = "";
    if (burner.state.keypair && burner.state.client) {
      const conn = burner.state.connection!;
      const [yes, no] = await Promise.all([
        outcomeBalance(conn, burner.state.client, pub, burner.state.keypair.publicKey, "yes"),
        outcomeBalance(conn, burner.state.client, pub, burner.state.keypair.publicKey, "no"),
      ]);
      chainLine = `<p><b>On-chain position:</b> ${yes.toFixed(2)} YES · ${no.toFixed(2)} NO</p>`;
    }
    el.innerHTML = `${chainLine}<p><b>📄 Paper position:</b> ${pp.yes.toFixed(2)} YES · ${pp.no.toFixed(2)} NO · paper balance ${paperBalance().toFixed(2)} demo mUSDC</p>`;
  };
  await refreshPosition();

  const buy = async (side: "yes" | "no") => {
    const amt = Number((document.getElementById("amt") as HTMLInputElement).value);
    if (!amt || amt <= 0) { msg("trade-msg", "Enter an amount > 0.", "error"); return; }
    if (mode === "paper") {
      try {
        const fill = paperBuyChain(m, side, amt);
        renderBurnerStatus();
        await render(); // repaint price/position first…
        msg("trade-msg", `📄 PAPER fill: bought ${fill.tokensOut.toFixed(2)} ${side.toUpperCase()} for ${amt} demo mUSDC (fee ${fill.feeUsdc.toFixed(2)}, price now ${(fill.priceAfter * 100).toFixed(1)}%). Simulated locally at the live devnet price — not an on-chain transaction.`, "ok"); // …then set the message on the fresh DOM
      } catch (e: any) {
        msg("trade-msg", `Failed: ${e?.message ?? String(e)}`, "error");
      }
      return;
    }
    if (!burner.state.client || burner.state.status !== "ready") {
      msg("trade-msg", "Click “Try instantly” first to get a funded burner wallet.", "error");
      return;
    }
    msg("trade-msg", `Buying ${side.toUpperCase()} with ${amt} mUSDC on devnet…`);
    try {
      const { signature } = await buyOutcome(burner.state.client, pub, side, amt);
      recordTrade({ marketPda: pda, marketName: m.name, side, amountUsdc: amt, signature, ts: Date.now() });
      msg("trade-msg", `✅ Bought ${side.toUpperCase()} — tx ${signature.slice(0, 12)}… (Solscan link in Traction)`, "ok");
      await burner.refresh();
      renderBurnerStatus();
      await refreshMarkets(true);
      await refreshPosition();
      await render();
    } catch (e: any) {
      msg("trade-msg", `Failed: ${e?.message ?? String(e)}`, "error");
    }
  };
  bindOnce("buy-yes", "click", () => void buy("yes"));
  bindOnce("buy-no", "click", () => void buy("no"));

  bindOnce("resolve-yes", "click", () => void doResolve("yes"));
  bindOnce("resolve-no", "click", () => void doResolve("no"));
  async function doResolve(side: "yes" | "no") {
    if (!burner.state.client) return;
    msg("resolve-msg", `Resolving ${side.toUpperCase()}…`);
    try {
      const sig = await resolveMarket(burner.state.client, pub, side);
      msg("resolve-msg", `✅ Resolved ${side.toUpperCase()} — tx ${sig.slice(0, 12)}…`, "ok");
      await refreshMarkets(true);
      await render();
    } catch (e: any) {
      msg("resolve-msg", `Failed: ${e?.message ?? String(e)}`, "error");
    }
  }

  bindOnce("claim", "click", async () => {
    if (mode === "paper") {
      try {
        const payout = paperClaimChain(m);
        msg("claim-msg", `📄 PAPER claim: +${payout.toFixed(2)} demo mUSDC (simulated payout).`, "ok");
        renderBurnerStatus();
        await refreshPosition();
      } catch (e: any) {
        msg("claim-msg", `Failed: ${e?.message ?? String(e)}`, "error");
      }
      return;
    }
    if (!burner.state.client) return;
    msg("claim-msg", "Claiming…");
    try {
      const sig = await claimWinnings(burner.state.client, pub);
      const usdcBefore = burner.state.usdc;
      await burner.refresh();
      renderBurnerStatus();
      msg("claim-msg", `✅ Claimed — tx ${sig.slice(0, 12)}… · balance ${usdcBefore.toFixed(2)} → ${burner.state.usdc.toFixed(2)} mUSDC`, "ok");
    } catch (e: any) {
      msg("claim-msg", `Failed: ${e?.message ?? String(e)}`, "error");
    }
  });
}

function viewPaperDetail(id: string): string {
  const m = paperMarket(id);
  if (!m) return `<section><p>Paper market not found. <a href="#/">Back to markets</a></p></section>`;
  const ended = Math.floor(Date.now() / 1000) >= m.endTs;
  const pos = paperPosition(m.id);
  return `<section>
    <p><a href="#/">← All markets</a></p>
    <h1>${esc(m.name)} <span class="badge badge-paper">PAPER DEMO</span></h1>
    ${priceBarPct(paperPriceOf(m) * 100)}
    <div class="detail-grid">
      <div>
        <p><b>Status:</b> ${m.resolved ? `Resolved ${m.winningSide === 1 ? "YES" : "NO"}${m.claimed ? " · claimed" : ""}` : ended ? "Ended — ready to resolve" : `Live, ${countdown(m.endTs)} left`}</p>
        <p><b>Ends:</b> ${fmtTs(m.endTs)}</p>
        <p><b>Creator:</b> you (paper) · seeded ${m.seedUsdc.toFixed(0)} demo mUSDC</p>
        <p><b>Pool:</b> ${(m.reserveYes / 1e6).toFixed(2)} YES + ${(m.reserveNo / 1e6).toFixed(2)} NO (virtual reserves, pm-AMM math)</p>
        <p><b>Volume:</b> ${m.volumeUsdc.toFixed(2)} demo mUSDC · ${m.trades} paper trades · <b>creator fees earned: ${m.creatorFeesEarned.toFixed(2)}</b> (50% of the 2% fee)</p>
        <p><b>Resolution evidence:</b> ${esc(m.evidenceLabel)}${m.evidenceUrl ? ` — <a href="${esc(m.evidenceUrl)}" target="_blank" rel="noreferrer">source</a>` : ""}</p>
        <p class="muted">This is a local paper market: same templates, same pm-AMM pricing math, simulated fills. The identical flow runs on-chain via “On-chain market” once a burner holds SOL.</p>
      </div>
      <div class="trade-box">
        <h2>Paper trade</h2>
        <label>Amount (demo mUSDC) <input id="amt" type="number" min="1" value="10" /></label>
        <div class="btn-row">
          <button id="buy-yes" class="btn btn-yes">BUY YES</button>
          <button id="buy-no" class="btn btn-no">BUY NO</button>
        </div>
        <p id="trade-msg" class="msg"></p>
        <div id="position"><p><b>📄 Your position:</b> ${pos.yes.toFixed(2)} YES · ${pos.no.toFixed(2)} NO · paper balance ${paperBalance().toFixed(2)} demo mUSDC</p></div>
        ${!m.resolved ? `
          <h2>Resolve (you are the creator)</h2>
          <p class="muted">Check the evidence, then resolve. ${ended ? "" : "Demo shortcut: paper markets may resolve before their end time so the full loop fits in one session — on-chain markets resolve only after <code>endTs</code>."}</p>
          <div class="btn-row">
            <button id="resolve-yes" class="btn btn-yes">Resolve YES</button>
            <button id="resolve-no" class="btn btn-no">Resolve NO</button>
          </div>
          <p id="resolve-msg" class="msg"></p>` : ""}
        ${m.resolved && !m.claimed ? `
          <h2>Claim winnings</h2>
          <button id="claim" class="btn btn-primary">Claim 1 demo mUSDC per winning token</button>
          <p id="claim-msg" class="msg"></p>` : ""}
        ${m.resolved && m.claimed ? `<p class="msg ok">✅ Winnings claimed.</p>` : ""}
      </div>
    </div>
  </section>`;
}

function bindPaperDetail(id: string): void {
  const m = paperMarket(id);
  if (!m) return;
  const msg = (mid: string, text: string, cls = "") => {
    const el = document.getElementById(mid);
    if (el) { el.textContent = text; el.className = `msg ${cls}`; }
  };
  const buy = (side: "yes" | "no") => {
    const amt = Number((document.getElementById("amt") as HTMLInputElement).value);
    try {
      const fill = paperBuyPaper(m, side, amt);
      renderBurnerStatus();
      void render().then(() => {
        msg("trade-msg", `📄 PAPER fill: bought ${fill.tokensOut.toFixed(2)} ${side.toUpperCase()} for ${amt} demo mUSDC (fee ${fill.feeUsdc.toFixed(2)}, you earned ${(fill.feeUsdc / 2).toFixed(2)} as creator; price now ${(fill.priceAfter * 100).toFixed(1)}%).`, "ok");
      });
    } catch (e: any) {
      msg("trade-msg", `Failed: ${e?.message ?? String(e)}`, "error");
    }
  };
  bindOnce("buy-yes", "click", () => buy("yes"));
  bindOnce("buy-no", "click", () => buy("no"));
  const resolve = (side: "yes" | "no") => {
    try {
      paperResolve(m, side);
      void render();
    } catch (e: any) {
      msg("resolve-msg", `Failed: ${e?.message ?? String(e)}`, "error");
    }
  };
  bindOnce("resolve-yes", "click", () => resolve("yes"));
  bindOnce("resolve-no", "click", () => resolve("no"));
  bindOnce("claim", "click", () => {
    try {
      const payout = paperClaim(m);
      msg("claim-msg", `📄 PAPER claim: +${payout.toFixed(2)} demo mUSDC.`, "ok");
      renderBurnerStatus();
      void render();
    } catch (e: any) {
      msg("claim-msg", `Failed: ${e?.message ?? String(e)}`, "error");
    }
  });
}

function viewTraction(): string {
  const t = computeTraction(markets);
  const trades = loadTrades().slice(-10).reverse();
  const ps = paperStats();
  const ptrades = paperTrades().slice(-10).reverse();
  const stat = (label: string, value: string, sub: string) =>
    `<div class="stat"><div class="stat-value">${value}</div><div class="stat-label">${label}</div><div class="stat-sub">${sub}</div></div>`;
  return `<section>
    <h1>Traction board</h1>
    <p class="lede">Usage of the pm-AMM through Hackathon Odds. On-chain counters are read live from devnet
    (<code>fetchAllMarkets</code>); paper counters are local demo activity and are <b>never</b> mixed into on-chain numbers.</p>
    <h2>On-chain (devnet, live)</h2>
    <div class="stats">
      ${stat("Live markets", String(t.liveMarkets), `${t.resolvedMarkets} resolved`)}
      ${stat("Pool value", `${(t.totalPoolValueUsdc / 1e6).toFixed(0)} mUSDC`, "YES+NO reserves, all devnet markets")}
      ${stat("App trades (on-chain)", String(t.appTrades), `${t.uniqueTradersApprox} trader-txs (this browser)`)}
      ${stat("App volume (on-chain)", `${t.appVolumeUsdc.toFixed(0)} mUSDC`, `fees ${t.appFeesUsdc.toFixed(2)} · creators earned ${t.creatorFeesUsdc.toFixed(2)}`)}
    </div>
    <h2>Recent on-chain trades (this browser)</h2>
    ${trades.length ? `<ul class="trades">${trades.map((tr) => `<li>${esc(tr.marketName)} — bought ${tr.side.toUpperCase()} ${tr.amountUsdc} mUSDC · <a href="${explorerTx(tr.signature)}" target="_blank" rel="noreferrer">tx</a></li>`).join("")}</ul>` : "<p>No on-chain trades yet in this browser — they unlock when the burner holds SOL (faucet SOL reserve is currently empty).</p>"}
    <h2>Paper demo activity (local, simulated)</h2>
    <div class="stats">
      ${stat("Paper trades", String(ps.trades), "simulated fills at live prices")}
      ${stat("Paper volume", `${ps.volume.toFixed(0)} demo mUSDC`, `fees ${ps.fees.toFixed(2)} · creator share ${ps.creatorFees.toFixed(2)}`)}
      ${stat("Paper balance", `${paperBalance().toFixed(2)}`, "demo mUSDC (starts at 1,000)")}
    </div>
    ${ptrades.length ? `<ul class="trades">${ptrades.map((tr) => `<li>📄 ${esc(tr.marketName)} — bought ${tr.side.toUpperCase()} ${tr.amountUsdc} → ${tr.tokensOut.toFixed(2)} tokens @ ${(tr.priceAfter * 100).toFixed(1)}%</li>`).join("")}</ul>` : "<p>No paper trades yet — open a market and trade.</p>"}
    <p><button id="paper-reset" class="btn btn-small">Reset paper demo</button></p>
  </section>`;
}

function bindTraction(): void {
  document.getElementById("paper-reset")?.addEventListener("click", () => {
    paperReset();
    renderBurnerStatus();
    void render();
  });
}

async function viewDemo(): Promise<string> {
  let demo: DemoMarket[] = [];
  try {
    const res = await fetch(DEMO_MARKETS_URL);
    if (res.ok) demo = (await res.json()).markets ?? [];
  } catch {
    /* demo-markets.json not seeded yet */
  }
  const rows = demo.map((d) => {
    const m = markets.find((x) => x.pda === d.pda);
    const state = !m ? "loading…" : m.resolved ? `✅ Resolved ${m.winningSide === 1 ? "YES" : "NO"}` : m.ended ? "⏱ Ended — ready to resolve" : `Live, ${countdown(m.endTs)} left`;
    return `<div class="card">
      <div class="card-title">${esc(d.name)}</div>
      <p class="muted">${esc(d.note)}</p>
      ${m ? priceBar(m) : ""}
      <p>${state}</p>
      <p><a href="#/market/${encodeURIComponent(d.pda)}">Open market →</a></p>
    </div>`;
  });
  const papers = paperMarkets().slice(0, 3);
  return `<section>
    <h1>Judge demo — under 2 minutes</h1>
    <ol class="demo-steps">
      <li>Open a <b>featured paper market</b> below → <b>BUY YES 10</b> — watch the price move and your position appear. Fills use the official pm-AMM math at live prices; they are simulated locally and labeled PAPER.</li>
      <li><b>Create a market</b> from a template (10-minute duration) — it goes live instantly in paper mode; you earn 50% of every 2% fee.</li>
      <li>Back on your market: <b>Resolve → Claim</b> — winnings pay 1 demo mUSDC per winning token. Full loop, one session.</li>
      <li>Click <b>Try instantly</b> — a burner wallet is created and funded with 1,000 mUSDC from the pm-AMM faucet. The moment it also holds SOL, the same buttons execute <b>real devnet transactions</b> (watch the banner flip to green).</li>
    </ol>
    <h2>Featured paper markets</h2>
    <div class="grid">${papers.map(paperCard).join("") || "<p>No paper markets yet.</p>"}</div>
    <h2>Why paper mode? (full disclosure)</h2>
    <p>The pm-AMM devnet faucet drips mUSDC but its SOL reserve is empty (verified 29 Nov – 1 Dec 2026),
    and the public devnet airdrop is closed — so right now <b>no wallet can pay devnet transaction fees</b>,
    ours included (builder wallet holds 5,000 mUSDC, 0 SOL). Rather than fake on-chain success, the app:
    (1) reads <b>live</b> pm-AMM pools from devnet, (2) simulates fills with the official SDK math, clearly labeled,
    and (3) keeps the complete real integration (<code>createMarket / swap / resolve / claim</code> via <code>@pm-amm/sdk</code>)
    wired to the same buttons — it activates automatically once SOL is available. The end-to-end script
    (<code>npm run test:e2e</code>) is in the repo and runs the full cycle the moment the builder wallet gets SOL.</p>
    <h2>Pre-seeded on-chain demo markets</h2>
    ${demo.length ? `<div class="grid">${rows.join("")}</div>` : `<p class="muted">On-chain demo markets will be seeded from the builder wallet as soon as it holds SOL (<code>npm run seed:demo</code>). Until then, the paper markets above carry the demo.</p>`}
  </section>`;
}

async function render(): Promise<void> {
  ensurePaperSeeded();
  const hash = location.hash.slice(1) || "/";
  const [_, route, param] = hash.split("/");
  // Only block on the (slow, 2k-account) devnet fetch when the route needs
  // on-chain data and we have nothing cached yet. Paper/create routes and
  // repeat renders paint instantly; the 60s interval keeps data fresh.
  const needsChain = route !== "paper" && route !== "create";
  if (needsChain && markets.length === 0) {
    await refreshMarkets();
  } else if (needsChain) {
    // Background refresh; repaint once fresh data (or an error) lands.
    void refreshMarkets().then(() => {
      if (marketsLoadedAt !== lastRenderedMarketsAt) void render();
    });
  }
  lastRenderedMarketsAt = marketsLoadedAt;
  let body = "";
  let active = "/";
  if (route === "create") { active = "/create"; body = viewCreate(); }
  else if (route === "traction") { active = "/traction"; body = viewTraction(); }
  else if (route === "demo") { active = "/demo"; body = await viewDemo(); }
  else if (route === "market" && param) { active = "/"; body = viewDetail(decodeURIComponent(param)); }
  else if (route === "paper" && param) { active = "/"; body = viewPaperDetail(decodeURIComponent(param)); }
  else { active = "/"; body = viewList(); }
  app.innerHTML = nav(active) + `<main>${body}</main><footer class="muted">Hackathon Odds · Solana Perps &amp; Prediction Markets hackathon · pm-AMM program <code>GV1F…TwN16y</code> · devnet · <a href="https://predict-pm-amm.dev" target="_blank" rel="noreferrer">pm-AMM docs</a> · <a href="https://hackathons.solana.com/hackathons/perps-and-prediction-markets" target="_blank" rel="noreferrer">hackathon</a></footer>`;
  document.getElementById("burner-btn")?.addEventListener("click", () => void initBurner());
  renderBurnerStatus();
  if (route === "create") bindCreate();
  else if (route === "traction") bindTraction();
  else if (route === "market" && param) await bindDetail(decodeURIComponent(param));
  else if (route === "paper" && param) bindPaperDetail(decodeURIComponent(param));
  else bindList();
}

burner.onChange(() => renderBurnerStatus());
window.addEventListener("hashchange", () => void render().catch(showFatal));
void render().catch(showFatal);

function showFatal(e: any): void {
  app.innerHTML = `<main><h1>Something went wrong</h1><p class="error">${esc(e?.message ?? String(e))}</p><p><a href="#/">Reload markets</a></p></main>`;
}
setInterval(() => { void refreshMarkets(true).then(() => { if (!location.hash.includes("/market/") && !location.hash.includes("/paper/")) void render(); }); }, 60_000);
