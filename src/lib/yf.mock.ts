// Simple mock provider for development/testing without hitting Yahoo APIs.
// Customize freely: adjust price paths, inject fixtures, etc.
import { DEMO_SYMBOLS, DEMO_DEFAULT_DAYS, DEMO_INT_PRICES, DEMO_VOLATILITY, IS_TURN_MODE } from './gameConfig';
import { getDayOffset, getOrCreateSeed } from './db';
import { logServer } from './logger';

type ChartOpts = { period1?: string; period2?: string; interval?: string };

const hashSymbol = (sym: string) => {
	let h = 0;
	for (let i = 0; i < sym.length; i++) h = (h * 31 + sym.charCodeAt(i)) >>> 0;
	return h;
};

const basePrice = (symbol: string, userSeed = 0) => {
	const h = hashSymbol(symbol) ^ userSeed;
	return 60 + (h % 70); // 60~129
};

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

async function generateSeries(period1?: string, period2?: string, intervalMs = 24 * 60 * 60 * 1000, symbol = 'MOCK', userSeed = 0) {
	const daysDefault = DEMO_DEFAULT_DAYS > 0 ? DEMO_DEFAULT_DAYS : 120;
	const offsetDays = IS_TURN_MODE ? await getDayOffset() : 0;
	const maxPoints = 2000;
	const ts: number[] = [];
	const close: number[] = [];
	const open: number[] = [];
	const high: number[] = [];
	const low: number[] = [];
	const b = basePrice(symbol, userSeed);
	let last = b;
	const totalDays = Math.min(daysDefault + offsetDays, maxPoints);
	// per-symbol variability
	const seed = hashSymbol(symbol) ^ userSeed;
	const phase1 = (seed % 17) / 17;
	const phase2 = (seed % 23) / 23;
	const volScale = 0.6 + ((seed % 11) / 11) * 0.8; // 0.6 - 1.4
	const driftBase = ((seed % 13) / 13) * 0.4; // 0 - 0.4
	for (let i = 0; i < totalDays; i++) {
		const wiggle = (Math.sin(i / 7 + phase1 * Math.PI * 2) * 1.5 + Math.cos(i / 11 + phase2 * Math.PI * 2) * 0.8) * DEMO_VOLATILITY * volScale;
		const drift = (i / 200) * (0.2 + driftBase);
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

const quote = async (symbol: string, opts: ChartOpts & { user?: string } = {}) => {
	symbol = clampSymbol(symbol);
	const userSeed = opts.user ? await getOrCreateSeed(opts.user) : 0;
	const series = await generateSeries(undefined, undefined, 24 * 60 * 60 * 1000, symbol, userSeed);
	const last = series.quote.close[series.quote.close.length - 1] ?? basePrice(symbol, userSeed);
	return { symbol, regularMarketPrice: last };
};

const chart = async (symbol: string, opts: ChartOpts & { user?: string } = {}) => {
	symbol = clampSymbol(symbol);
	const userSeed = opts.user ? await getOrCreateSeed(opts.user) : 0;
	const interval = opts.interval || '1d';
	const intervalMs = interval === '1m' ? 60 * 1000 : 24 * 60 * 60 * 1000;
	const series = await generateSeries(opts.period1, opts.period2, intervalMs, symbol, userSeed);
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
const historical = async (symbol: string, opts: ChartOpts & { user?: string } = {}) => {
	symbol = clampSymbol(symbol);
	const userSeed = opts.user ? await getOrCreateSeed(opts.user) : 0;
	const interval = opts.interval || '1d';
	const intervalMs = interval === '1m' ? 60 * 1000 : 24 * 60 * 60 * 1000;
	const series = await generateSeries(opts.period1, opts.period2, intervalMs, symbol, userSeed);
	return series.timestamp.map((ts, i) => ({
		date: new Date(ts * 1000).toISOString(),
		open: series.quote.open[i],
		high: series.quote.high[i],
		low: series.quote.low[i],
		close: series.quote.close[i],
	}));
};

export default { quote, chart, historical };
