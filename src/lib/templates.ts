/**
 * Market templates — Hackathon Odds.
 * One-click creation: pick a template, adjust the seed, launch.
 * All questions resolve against public, verifiable evidence (see evidenceUrl).
 */
export interface MarketTemplate {
  id: string;
  title: string;
  question: string;
  /** default seed price in bps (5000 = 50% YES) */
  initialPriceBps: number;
  /** default creator seed liquidity, mUSDC (human units) */
  depositUsdc: number;
  /** default lifetime in seconds */
  durationSecs: number;
  /** where the resolution evidence comes from */
  evidenceLabel: string;
  evidenceUrl: string;
  category: "submissions" | "winners" | "price" | "bounty" | "custom";
}

export const TEMPLATES: MarketTemplate[] = [
  {
    id: "submissions-100",
    title: "100+ submissions?",
    question: "Will the Solana Perps & Prediction Markets hackathon receive 100+ submissions?",
    initialPriceBps: 5000,
    depositUsdc: 50,
    durationSecs: 4 * 86400,
    evidenceLabel: "Official hackathon submissions page / results announcement",
    evidenceUrl: "https://hackathons.solana.com/hackathons/perps-and-prediction-markets",
    category: "submissions",
  },
  {
    id: "prediction-first",
    title: "A prediction-market entry wins 1st?",
    question: "Will a prediction-market entry take 1st place in the main track?",
    initialPriceBps: 5000,
    depositUsdc: 50,
    durationSecs: 4 * 86400,
    evidenceLabel: "Official winners announcement (Solana Foundation)",
    evidenceUrl: "https://hackathons.solana.com/hackathons/perps-and-prediction-markets",
    category: "winners",
  },
  {
    id: "pmamm-bounty-winner",
    title: "pm-AMM bounty gets a winner?",
    question: "Will the pm-AMM $1,000 bounty (PREDICT Spark) have a winner?",
    initialPriceBps: 6500,
    depositUsdc: 50,
    durationSecs: 4 * 86400,
    evidenceLabel: "PREDICT Spark / pm-AMM bounty announcement",
    evidenceUrl: "https://predict-pm-amm.dev",
    category: "bounty",
  },
  {
    id: "sol-above-200",
    title: "SOL above $200 on 5 Dec?",
    question: "Will SOL close above $200 on 5 Dec 2026?",
    initialPriceBps: 5000,
    depositUsdc: 50,
    durationSecs: 4 * 86400,
    evidenceLabel: "SOL/USD daily close (CoinGecko / exchange data)",
    evidenceUrl: "https://www.coingecko.com/en/coins/solana",
    category: "price",
  },
  {
    id: "submissions-500",
    title: "500+ submissions?",
    question: "Will the hackathon receive 500+ submissions?",
    initialPriceBps: 3000,
    depositUsdc: 50,
    durationSecs: 4 * 86400,
    evidenceLabel: "Official hackathon submissions page / results announcement",
    evidenceUrl: "https://hackathons.solana.com/hackathons/perps-and-prediction-markets",
    category: "submissions",
  },
];

export const CUSTOM_TEMPLATE: MarketTemplate = {
  id: "custom",
  title: "Custom question",
  question: "",
  initialPriceBps: 5000,
  depositUsdc: 50,
  durationSecs: 86400,
  evidenceLabel: "Creator-provided public evidence link",
  evidenceUrl: "",
  category: "custom",
};

/** pm-AMM enforces: names 1–64 bytes, durations ≥ 300 s. */
export function validateQuestion(q: string): string | null {
  const bytes = new TextEncoder().encode(q).length;
  if (bytes < 1) return "Question is empty.";
  if (bytes > 64) return `Question is ${bytes} bytes — pm-AMM names are max 64 bytes.`;
  return null;
}
