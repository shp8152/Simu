// Simple mock provider for development/testing without hitting Yahoo APIs.
// Customize freely: adjust price paths, inject fixtures, etc.
import { DEMO_SYMBOLS, DEMO_DEFAULT_DAYS, DEMO_INT_PRICES, DEMO_VOLATILITY, IS_TURN_MODE } from './gameConfig';
import { getDayOffset } from './db';
import { logServer } from './logger';

type ChartOpts = { period1?: string; period2?: string; interval?: string };

const basePrice = (symbol: string) => 80 + (symbol.length % 5) * 15;

let lastSymbolSet: string[] = DEMO_SYMBOLS;
let symbolsInitialized = false;
let snapshotTimer: any = null;

function initSymbols() {
  if (symbolsInitialized) return;
  symbolsInitialized = true;
  // Fixed deterministic list
  lastSymbolSet = [...DEMO_SYMBOLS];
  startSnapshotLogging();
}

function clampSymbol(sym?: string) {
  initSymbols();
  if (!sym) return lastSymbolSet[0];
  if (lastSymbolSet.includes(sym)) return sym;
  // map unknown symbols into the demo list by hash
  const idx = Math.abs(sym.split('').reduce((a, c) => a + c.charCodeAt(0), 0)) % lastSymbolSet.length;
  return lastSymbolSet[idx];
}

export function getSymbolList() {
  initSymbols();
  return [...lastSymbolSet];
}

function startSnapshotLogging() {
  if (snapshotTimer) return;
  snapshotTimer = setInterval(() => {
    (async () => {
      try {
        const symbols = getSymbolList();
        const prices: Record<string, number | null> = {};
        for (const sym of symbols) {
          const q = await quote(sym);
          prices[sym] = (q as any)?.regularMarketPrice ?? null;
        }
        logServer('PRICE SNAPSHOT', { prices, ts: new Date().toISOString() });
      } catch (e) {
        logServer('PRICE SNAPSHOT ERROR', { err: String(e) });
      }
    })();
  }, 10_000);
}

function generateSeries(
  period1?: string,
  period2?: string,
  intervalMs = 24 * 60 * 60 * 1000,
  symbol = 'MOCK'
) {
  const daysDefault = DEMO_DEFAULT_DAYS > 0 ? DEMO_DEFAULT_DAYS : 120;
  const offsetDays = IS_TURN_MODE ? getDayOffset() : 0;
  const maxPoints = 2000;
  const ts: number[] = [];
  const close: number[] = [];
  const open: number[] = [];
  const high: number[] = [];
  const low: number[] = [];
  const b = basePrice(symbol);
  let last = b;
  const totalDays = Math.min(daysDefault + offsetDays, maxPoints);
  for (let i = 0; i < totalDays; i++) {
    const wiggle = (Math.sin(i / 7) * 1.5 + Math.cos(i / 11) * 0.8) * DEMO_VOLATILITY;
    const drift = (i / 200) * 0.3;
    const priceRaw = Math.max(5, b + wiggle + drift);
    const price = DEMO_INT_PRICES ? Math.round(priceRaw) : Number(priceRaw.toFixed(2));
    const o = last;
    const c = price;
    const h = Math.max(o, c) + Math.abs(wiggle) * 0.2;
    const l = Math.min(o, c) - Math.abs(wiggle) * 0.2;
    if (IS_TURN_MODE) {
      ts.push(i); // day index starting at 0
    } else {
      // real-world daily spacing back from now
      const end = Date.now();
      const start = end - (totalDays - 1) * 24 * 60 * 60 * 1000;
      ts.push(Math.floor((start + i * 24 * 60 * 60 * 1000) / 1000));
    }
    open.push(Number(o.toFixed(2)));
    close.push(Number(c.toFixed(2)));
    high.push(Number(h.toFixed(2)));
    low.push(Number(l.toFixed(2)));
    last = c;
  }
  return { timestamp: ts, quote: { open, close, high, low } };
}

const quote = async (symbol: string) => {
  symbol = clampSymbol(symbol);
  const series = generateSeries(undefined, undefined, 24 * 60 * 60 * 1000, symbol);
  const last = series.quote.close[series.quote.close.length - 1] ?? basePrice(symbol);
  return { symbol, regularMarketPrice: last };
};

const chart = async (symbol: string, opts: ChartOpts = {}) => {
  symbol = clampSymbol(symbol);
  const interval = opts.interval || '1d';
  const intervalMs = interval === '1m' ? 60 * 1000 : 24 * 60 * 60 * 1000;
  const series = generateSeries(opts.period1, opts.period2, intervalMs, symbol);
  return {
    result: [
      {
        timestamp: series.timestamp,
        indicators: { quote: [series.quote] },
      },
    ],
  };
};

// Optional historical() mock (some legacy code paths still attempt it)
const historical = async (symbol: string, opts: ChartOpts = {}) => {
  symbol = clampSymbol(symbol);
  const interval = opts.interval || '1d';
  const intervalMs = interval === '1m' ? 60 * 1000 : 24 * 60 * 60 * 1000;
  const series = generateSeries(opts.period1, opts.period2, intervalMs, symbol);
  return series.timestamp.map((ts, i) => ({
    date: new Date(ts * 1000).toISOString(),
    open: series.quote.open[i],
    high: series.quote.high[i],
    low: series.quote.low[i],
    close: series.quote.close[i],
  }));
};

export default { quote, chart, historical };
