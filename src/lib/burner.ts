/**
 * Burner-wallet hook (vanilla TS, no framework).
 * Mirrors the pm-AMM kit's useBurnerWallet: a keypair is created in the
 * browser, funded via the faucet (1,000 mUSDC + SOL drip), and used for
 * one-tap trading — no wallet install, no popups. Devnet only.
 */
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import { PmAmmClient } from "@pm-amm/sdk";
import {
  claimFaucet,
  loadOrCreateBurner,
  makeClient,
  makeConnection,
  solBalance,
  usdcBalance,
} from "./pmamm";

export type BurnerStatus = "idle" | "creating" | "funding" | "ready" | "error";

export interface BurnerState {
  status: BurnerStatus;
  keypair: Keypair | null;
  client: PmAmmClient | null;
  connection: Connection | null;
  sol: number;
  usdc: number;
  error: string | null;
  faucetTx: string | null;
}

export class BurnerWallet {
  state: BurnerState = {
    status: "idle",
    keypair: null,
    client: null,
    connection: null,
    sol: 0,
    usdc: 0,
    error: null,
    faucetTx: null,
  };
  private listeners = new Set<(s: BurnerState) => void>();

  onChange(fn: (s: BurnerState) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit() {
    this.listeners.forEach((fn) => fn({ ...this.state }));
  }

  get pubkey(): PublicKey | null {
    return this.state.keypair?.publicKey ?? null;
  }

  /** Real on-chain sends need SOL for fees (~0.005 SOL per tx is plenty). */
  get canTradeOnChain(): boolean {
    return this.state.status === "ready" && this.state.sol >= 0.02;
  }

  /** "Try instantly": create burner + fund it. Idempotent — reuses the stored keypair. */
  async init(): Promise<BurnerState> {
    if (this.state.status === "ready") return this.state;
    this.state.status = "creating";
    this.state.error = null;
    this.emit();
    try {
      const kp = loadOrCreateBurner();
      const conn = makeConnection();
      const client = makeClient(conn, kp);
      this.state.keypair = kp;
      this.state.client = client;
      this.state.connection = conn;

      const [sol, usdc] = await Promise.all([solBalance(conn, kp.publicKey), usdcBalance(conn, kp.publicKey)]);
      this.state.sol = sol;
      this.state.usdc = usdc;

      if (usdc < 50 || sol < 0.05) {
        this.state.status = "funding";
        this.emit();
        const f = await claimFaucet(kp.publicKey);
        if (!f.ok) {
          // Faucet is 1 claim / wallet / hour — a 429 here usually means "wait".
          // If we already have mUSDC, proceed: paper mode covers trading
          // until SOL is available (see paper.ts header for why).
          if (usdc < 5) {
            throw new Error(`Faucet failed: ${f.error}`);
          }
        } else {
          this.state.faucetTx = f.signature ?? null;
          // Give the chain a moment to settle the faucet tx.
          await new Promise((r) => setTimeout(r, 3000));
          this.state.sol = await solBalance(conn, kp.publicKey);
          this.state.usdc = await usdcBalance(conn, kp.publicKey);
        }
      }
      // NOTE: SOL may legitimately be 0 — the faucet's SOL reserve is
      // currently empty. The burner is still "ready": reads + paper mode
      // work, and on-chain trading unlocks automatically once SOL lands.
      this.state.status = "ready";
    } catch (e: any) {
      this.state.status = "error";
      this.state.error = e?.message ?? String(e);
    }
    this.emit();
    return this.state;
  }

  async refresh(): Promise<void> {
    const { connection, keypair } = this.state;
    if (!connection || !keypair) return;
    this.state.sol = await solBalance(connection, keypair.publicKey);
    this.state.usdc = await usdcBalance(connection, keypair.publicKey);
    this.emit();
  }
}
