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
  marketView,
  outcomeBalance,
  resolveMarket,
  type MarketView,
} from "./lib/pmamm";
import { BurnerWallet } from "./lib/burner";
import { CUSTOM_TEMPLATE, TEMPLATES, validateQuestion, type MarketTemplate } from "./lib/templates";
import { computeTraction, loadTrades, recordTrade, registerCreatedMarket } from "./lib/traction";

const app = document.getElementById("app")!;
const burner = new BurnerWallet();
let markets: MarketView[] = [];
let marketsError: string | null = null;
let marketsLoadedAt = 0;

const DEMO_MARKETS_URL = "/demo-markets.json";

interface DemoMarket {
  pda: string;
  name: string;
  note: string;
  endTs: number;
}

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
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

function priceBar(m: MarketView): string {
  const pct = Math.round(m.yesPrice * 100);
  return `<div class="bar"><div class="bar-yes" style="width:${pct}%"></div><div class="bar-no" style="width:${100 - pct}%"></div></div>
  <div class="bar-labels"><span>YES ${pct}%</span><span>NO ${100 - pct}%</span></div>`;
}

function nav(active: string): string {
  const link = (hash: string, label: string) =>
    `<a href="#${hash}" class="${active === hash ? "active" : ""}">${label}</a>`;
  return `<header>
    <a href="#/" class="logo">🎲 Hackathon Odds</a>
    <nav>${link("/", "Markets")}${link("/create", "Create")}${link("/traction", "Traction")}${link("/demo", "Demo")}</nav>
    <button id="burner-btn" class="btn btn-primary">Try instantly</button>
  </header>
  <div id="burner-status" class="burner-status"></div>`;
}

function renderBurnerStatus(): void {
  const el = document.getElementById("burner-status");
  if (!el) return;
  const s = burner.state;
  if (s.status === "idle") {
    el.innerHTML = `No wallet connected — click <b>Try instantly</b> for a free auto-funded burner wallet (1,000 mUSDC + SOL, devnet).`;
  } else if (s.status === "ready" && s.keypair) {
    el.innerHTML = `🟢 Burner <code>${esc(s.keypair.publicKey.toBase58().slice(0, 8))}…${esc(s.keypair.publicKey.toBase58().slice(-4))}</code> · <b>${s.usdc.toFixed(2)} mUSDC</b> · ${s.sol.toFixed(3)} SOL · <a href="${explorerAccount(s.keypair.publicKey.toBase58())}" target="_blank" rel="noreferrer">Solscan</a>`;
  } else if (s.status === "error") {
    el.innerHTML = `🔴 Burner failed: ${esc(s.error || "unknown error")} — <button class="btn btn-small" id="burner-retry">Retry</button>`;
    document.getElementById("burner-retry")?.addEventListener("click", () => void initBurner());
  } else {
    el.innerHTML = `⏳ Burner wallet: ${s.status}…`;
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

function viewList(): string {
  const live = markets.filter((m) => !m.resolved);
  const resolved = markets.filter((m) => m.resolved);
  const card = (m: MarketView) => `
    <a class="card" href="#/market/${encodeURIComponent(m.pda)}">
      <div class="card-title">${esc(m.name)}</div>
      ${priceBar(m)}
      <div class="card-meta">
        <span>${m.resolved ? `✅ Resolved ${m.winningSide === 1 ? "YES" : "NO"}` : m.ended ? "⏱ Ended — awaiting resolution" : `⏳ ${countdown(m.endTs)} left`}</span>
        <span>ends ${fmtTs(m.endTs)}</span>
      </div>
    </a>`;
  return `<section>
    <h1>Prediction markets on the hackathon itself</h1>
    <p class="lede">Every market is a real pm-AMM pool on Solana devnet. Trade YES/NO with test mUSDC,
    create your own market in one click — and earn <b>50% of the 2% swap fee</b> as its creator.
    Resolution is by the market creator, with public evidence linked on each market.</p>
    ${marketsError ? `<p class="error">Could not load markets: ${esc(marketsError)}</p>` : ""}
    <h2>Live markets (${live.length})</h2>
    <div class="grid">${live.map(card).join("") || "<p>No live markets yet — be the first to create one.</p>"}</div>
    ${resolved.length ? `<h2>Resolved (${resolved.length})</h2><div class="grid">${resolved.map(card).join("")}</div>` : ""}
    <p class="muted">Devnet only — test money, no real value. Markets refresh every 15s (public devnet RPC is rate-limited).</p>
  </section>`;
}

function viewCreate(): string {
  const opts = [...TEMPLATES, CUSTOM_TEMPLATE]
    .map((t) => `<option value="${t.id}">${esc(t.title)} — ${esc(t.question || "your own question")}</option>`)
    .join("");
  return `<section>
    <h1>Create a market</h1>
    <p class="lede">Pick a template or write your own question. You seed the liquidity (min ~10 mUSDC),
    you become the resolution authority, and you earn <b>50% of the 2% swap fee</b> on every trade.</p>
    <form id="create-form" class="form">
      <label>Template
        <select id="tpl">${opts}</select>
      </label>
      <label>Question (max 64 bytes)
        <input id="q" type="text" maxlength="64" placeholder="Will …?" />
      </label>
      <label>Initial YES price (%)
        <input id="price" type="number" min="1" max="99" value="50" />
      </label>
      <label>Seed liquidity (mUSDC)
        <input id="deposit" type="number" min="10" value="50" />
      </label>
      <label>Duration
        <select id="dur">
          <option value="3600">1 hour (demo)</option>
          <option value="86400" selected>1 day</option>
          <option value="345600">4 days (until judging)</option>
        </select>
      </label>
      <label>Evidence link (public source the resolver must cite)
        <input id="evidence" type="url" placeholder="https://…" />
      </label>
      <button class="btn btn-primary" type="submit">Launch market</button>
      <p id="create-msg" class="msg"></p>
    </form>
    <p class="muted">You need a funded burner wallet first — click “Try instantly” above. Faucet gives 1,000 mUSDC + SOL.</p>
  </section>`;
}

function bindCreate(): void {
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
    if (!burner.state.client || burner.state.status !== "ready") {
      msg.textContent = "Click “Try instantly” first to get a funded burner wallet.";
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

function viewDetail(pda: string): string {
  const m = markets.find((x) => x.pda === pda);
  if (!m) return `<section><p>Market not found (it may be an old-layout account). <a href="#/">Back to markets</a></p></section>`;
  const tpl = TEMPLATES.find((t) => t.question === m.name);
  const isCreator = burner.state.keypair?.publicKey.toBase58() === m.authority;
  return `<section>
    <p><a href="#/">← All markets</a></p>
    <h1>${esc(m.name)}</h1>
    ${priceBar(m)}
    <div class="detail-grid">
      <div>
        <p><b>Status:</b> ${m.resolved ? `Resolved ${m.winningSide === 1 ? "YES" : "NO"}` : m.ended ? "Ended — awaiting resolution" : `Live, ${countdown(m.endTs)} left`}</p>
        <p><b>Ends:</b> ${fmtTs(m.endTs)}</p>
        <p><b>Creator (resolution authority):</b> <code>${esc(m.authority.slice(0, 8))}…${esc(m.authority.slice(-4))}</code>${isCreator ? " (you)" : ""}</p>
        <p><b>Pool:</b> ${m.reserveYes.toFixed(2)} YES + ${m.reserveNo.toFixed(2)} NO in reserves</p>
        <p><b>Fee:</b> 2% on the USDC leg, 50% to the creator</p>
        ${tpl ? `<p><b>Resolution evidence:</b> ${esc(tpl.evidenceLabel)} — <a href="${esc(tpl.evidenceUrl)}" target="_blank" rel="noreferrer">source</a></p>` : ""}
      </div>
      <div class="trade-box">
        <h2>Trade</h2>
        <label>Amount (mUSDC) <input id="amt" type="number" min="1" value="10" /></label>
        <div class="btn-row">
          <button id="buy-yes" class="btn btn-yes">BUY YES</button>
          <button id="buy-no" class="btn btn-no">BUY NO</button>
        </div>
        <p id="trade-msg" class="msg"></p>
        <div id="position"></div>
        ${m.ended && !m.resolved && isCreator ? `
          <h2>Resolve (you are the creator)</h2>
          <p class="muted">Cite the evidence above, then resolve. Winners claim 1 mUSDC per winning token.</p>
          <div class="btn-row">
            <button id="resolve-yes" class="btn btn-yes">Resolve YES</button>
            <button id="resolve-no" class="btn btn-no">Resolve NO</button>
          </div>
          <p id="resolve-msg" class="msg"></p>` : ""}
        ${m.resolved ? `
          <h2>Claim winnings</h2>
          <button id="claim" class="btn btn-primary">Claim 1 mUSDC per winning token</button>
          <p id="claim-msg" class="msg"></p>` : ""}
      </div>
    </div>
  </section>`;
}

async function bindDetail(pda: string): Promise<void> {
  const m = markets.find((x) => x.pda === pda);
  if (!m) return;
  const pub = new PublicKey(pda);
  const msg = (id: string, text: string, cls = "") => {
    const el = document.getElementById(id);
    if (el) { el.textContent = text; el.className = `msg ${cls}`; }
  };
  const needClient = () => {
    if (!burner.state.client || burner.state.status !== "ready") {
      msg("trade-msg", "Click “Try instantly” first to get a funded burner wallet.", "error");
      return null;
    }
    return burner.state.client;
  };
  const refreshPosition = async () => {
    const el = document.getElementById("position");
    if (!el || !burner.state.keypair || !burner.state.client) return;
    const conn = burner.state.connection!;
    const [yes, no] = await Promise.all([
      outcomeBalance(conn, burner.state.client, pub, burner.state.keypair.publicKey, "yes"),
      outcomeBalance(conn, burner.state.client, pub, burner.state.keypair.publicKey, "no"),
    ]);
    el.innerHTML = `<p><b>Your position:</b> ${yes.toFixed(2)} YES · ${no.toFixed(2)} NO</p>`;
  };
  await refreshPosition();

  const buy = async (side: "yes" | "no") => {
    const client = needClient();
    if (!client) return;
    const amt = Number((document.getElementById("amt") as HTMLInputElement).value);
    if (!amt || amt <= 0) { msg("trade-msg", "Enter an amount > 0.", "error"); return; }
    msg("trade-msg", `Buying ${side.toUpperCase()} with ${amt} mUSDC…`);
    try {
      const { signature } = await buyOutcome(client, pub, side, amt);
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
  document.getElementById("buy-yes")?.addEventListener("click", () => void buy("yes"));
  document.getElementById("buy-no")?.addEventListener("click", () => void buy("no"));

  document.getElementById("resolve-yes")?.addEventListener("click", () => void doResolve("yes"));
  document.getElementById("resolve-no")?.addEventListener("click", () => void doResolve("no"));
  async function doResolve(side: "yes" | "no") {
    const client = needClient();
    if (!client) return;
    msg("resolve-msg", `Resolving ${side.toUpperCase()}…`);
    try {
      const sig = await resolveMarket(client, pub, side);
      msg("resolve-msg", `✅ Resolved ${side.toUpperCase()} — tx ${sig.slice(0, 12)}…`, "ok");
      await refreshMarkets(true);
      await render();
    } catch (e: any) {
      msg("resolve-msg", `Failed: ${e?.message ?? String(e)}`, "error");
    }
  }

  document.getElementById("claim")?.addEventListener("click", async () => {
    const client = needClient();
    if (!client) return;
    msg("claim-msg", "Claiming…");
    try {
      const sig = await claimWinnings(client, pub);
      const usdcBefore = burner.state.usdc;
      await burner.refresh();
      renderBurnerStatus();
      msg("claim-msg", `✅ Claimed — tx ${sig.slice(0, 12)}… · balance ${usdcBefore.toFixed(2)} → ${burner.state.usdc.toFixed(2)} mUSDC`, "ok");
    } catch (e: any) {
      msg("claim-msg", `Failed: ${e?.message ?? String(e)}`, "error");
    }
  });
}

function viewTraction(): string {
  const t = computeTraction(markets);
  const trades = loadTrades().slice(-10).reverse();
  const stat = (label: string, value: string, sub: string) =>
    `<div class="stat"><div class="stat-value">${value}</div><div class="stat-label">${label}</div><div class="stat-sub">${sub}</div></div>`;
  return `<section>
    <h1>Traction board</h1>
    <p class="lede">Live usage of the pm-AMM through Hackathon Odds — the metric the pm-AMM bounty weights most.
    On-chain counters come from <code>fetchAllMarkets</code>; app counters from trades executed here.</p>
    <div class="stats">
      ${stat("Live markets", String(t.liveMarkets), `${t.resolvedMarkets} resolved`)}
      ${stat("Pool value", `${t.totalPoolValueUsdc.toFixed(0)} mUSDC`, "YES+NO reserves, all devnet markets")}
      ${stat("App trades", String(t.appTrades), `${t.uniqueTradersApprox} trader-txs (this browser)`)}
      ${stat("App volume", `${t.appVolumeUsdc.toFixed(0)} mUSDC`, `fees ${t.appFeesUsdc.toFixed(2)} · creators earned ${t.creatorFeesUsdc.toFixed(2)}`)}
    </div>
    <h2>Recent trades (this browser)</h2>
    ${trades.length ? `<ul class="trades">${trades.map((tr) => `<li>${esc(tr.marketName)} — bought ${tr.side.toUpperCase()} ${tr.amountUsdc} mUSDC · <a href="${explorerTx(tr.signature)}" target="_blank" rel="noreferrer">tx</a></li>`).join("")}</ul>` : "<p>No trades yet in this browser — make the first one.</p>"}
  </section>`;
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
  return `<section>
    <h1>Judge demo — under 2 minutes</h1>
    <ol class="demo-steps">
      <li><b>Try instantly</b> — burner wallet auto-created + funded (1,000 mUSDC + SOL). No install.</li>
      <li>Buy <b>YES 10 mUSDC</b> on a featured market — watch the price move and your position appear.</li>
      <li><b>Create a market</b> from a template — it goes live on devnet immediately.</li>
      <li>Open a pre-seeded demo market below (already past its end time) → <b>resolve + claim</b> in one tap.</li>
    </ol>
    <h2>Pre-seeded demo markets</h2>
    ${demo.length ? `<div class="grid">${rows.join("")}</div>` : `<p class="muted">Demo markets are seeded from the builder wallet on 1 Dec (see <code>npm run seed:demo</code>). They will appear here once seeded.</p>`}
    <p class="muted">Demo markets are created by the builder wallet with short durations so the
    resolve → claim loop can be shown end-to-end inside the judging session. All devnet, $0.</p>
  </section>`;
}

async function render(): Promise<void> {
  const hash = location.hash.slice(1) || "/";
  const [_, route, param] = hash.split("/");
  await refreshMarkets();
  let body = "";
  let active = "/";
  if (route === "create") { active = "/create"; body = viewCreate(); }
  else if (route === "traction") { active = "/traction"; body = viewTraction(); }
  else if (route === "demo") { active = "/demo"; body = await viewDemo(); }
  else if (route === "market" && param) { active = "/"; body = viewDetail(decodeURIComponent(param)); }
  else { active = "/"; body = viewList(); }
  app.innerHTML = nav(active) + `<main>${body}</main><footer class="muted">Hackathon Odds · Solana Perps &amp; Prediction Markets hackathon · pm-AMM program <code>GV1F…TwN16y</code> · devnet · <a href="https://predict-pm-amm.dev" target="_blank" rel="noreferrer">pm-AMM docs</a></footer>`;
  document.getElementById("burner-btn")?.addEventListener("click", () => void initBurner());
  renderBurnerStatus();
  if (route === "create") bindCreate();
  if (route === "market" && param) await bindDetail(decodeURIComponent(param));
}

burner.onChange(() => renderBurnerStatus());
window.addEventListener("hashchange", () => void render());
void render();
setInterval(() => { void refreshMarkets(true).then(() => { if (!location.hash.includes("/market/")) void render(); }); }, 60_000);
