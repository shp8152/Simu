import type { RequestHandler } from './$types';
import yf from '../../../lib/yf';
import { logServer } from '../../../lib/logger';

const useMockFlag = () =>
  process.env.USE_MOCK_YF === '1' || process.env.USE_MOCK_YF === 'true';

async function getProvider(useMock: boolean) {
  if (useMock) {
    try {
      const mod = await import('../../../lib/yf.mock');
      return (mod as any).default ?? mod;
    } catch (e) {
      logServer('MOCK LOAD FAIL chart', { err: String(e) });
    }
  }
  return yf;
}

// Returns daily historical closes for a symbol
export const GET: RequestHandler = async ({ url, request }) => {
  const symbol = (url.searchParams.get('symbol') || '').toUpperCase();
  const rangeParam = url.searchParams.get('range') || '30'; // 'max' or number of days
  let range: number | 'max' = Number(rangeParam);
  if (rangeParam === 'max' || isNaN(range as number)) range = 'max';
  if (!symbol) return new Response(JSON.stringify({ error: 'symbol required' }), { status: 400 });

  try {
    const useMock = useMockFlag() || request.headers.get('x-mode') === 'tournament';
    const provider: any = await getProvider(useMock);
    logServer('REQUEST /api/chart', { symbol, range });
    const end = new Date();
    let period1: string;
    const period2 = end.toISOString();
    if (range === 'max') {
      // allow long history; start from year 2000
      period1 = new Date('2000-01-01T00:00:00Z').toISOString();
    } else {
      const start = new Date(end.getTime() - (range as number) * 24 * 60 * 60 * 1000);
      period1 = start.toISOString();
    }

    logServer('FETCHING CHART', { symbol, period1, period2, interval: '1d' });
    // Use chart() API (historical() is deprecated)
    const resp: any = await (yf as any).chart(symbol, { period1, period2, interval: '1d' });
    // log a small summary of the raw response
    try {
      const respKeys = resp && typeof resp === 'object' ? Object.keys(resp) : null;
      const resultLen = Array.isArray(resp?.result) ? resp.result.length : 0;
      logServer('RAW CHART RESPONSE', { respKeys, resultLen });
    } catch (e) {
      logServer('RAW CHART RESPONSE PARSE ERROR', { err: String(e) });
    }

    const chart = resp?.result?.[0];
    if (!chart) {
      logServer('NO CHART RESULT, trying fallbacks', { symbol, respKeys: Object.keys(resp || {}) });

      // Fallback 1: resp.quotes (some responses include quotes array)
      if (Array.isArray(resp?.quotes) && resp.quotes.length > 0) {
        try {
          logServer('FALLBACK parse resp.quotes', { sample: resp.quotes[0] });
          // try parse entries with timestamp/date and close/open/high/low
          const qdata = resp.quotes.map((q: any) => {
            const t = q.date ?? q.datetime ?? q.timestamp ?? q.time ?? null;
            const ts = t ? (typeof t === 'number' ? new Date(t * 1000).toISOString() : new Date(t).toISOString()) : null;
            return {
              time: ts,
              open: q.open ?? q.o ?? null,
              high: q.high ?? q.h ?? null,
              low: q.low ?? q.l ?? null,
              close: q.close ?? q.c ?? q.adjclose ?? q.regularMarketPrice ?? null,
            };
          }).filter((d: any) => d.close != null && d.time != null);
          if (qdata.length > 0) {
            logServer('FALLBACK resp.quotes success', { points: qdata.length });
            return new Response(JSON.stringify({ symbol, data: qdata }));
          }
        } catch (e: any) {
          logServer('FALLBACK resp.quotes error', { err: String(e) });
        }
      }

      // Fallback 2: try historical() if available (older API)
      if ((yf as any).historical) {
        try {
          logServer('FALLBACK calling historical()', { symbol, period1, period2 });
          const hist: any[] = await (yf as any).historical(symbol, { period1, period2, interval: '1d' });
          if (Array.isArray(hist) && hist.length > 0) {
            const data = hist.map((h: any) => ({ time: new Date(h.date).toISOString(), open: h.open, high: h.high, low: h.low, close: h.close })).filter((d: any) => d.close != null);
            if (data.length > 0) {
              logServer('FALLBACK historical() success', { points: data.length });
              return new Response(JSON.stringify({ symbol, data }));
            }
          }
        } catch (e: any) {
          logServer('FALLBACK historical() error', { err: String(e), stack: e?.stack });
        }
      }

      logServer('NO CHART DATA', { symbol, period1, period2, resp_sample: resp ?? null });
      return new Response(JSON.stringify({ error: 'no data' }), { status: 404 });
    }

    const timestamps: number[] = Array.isArray(chart.timestamp) ? chart.timestamp : [];
    const quote = chart.indicators?.quote?.[0] ?? {};
    const closes: (number | null)[] = Array.isArray(quote.close) ? quote.close : [];
    const opens: (number | null)[] = Array.isArray(quote.open) ? quote.open : [];
    const highs: (number | null)[] = Array.isArray(quote.high) ? quote.high : [];
    const lows: (number | null)[] = Array.isArray(quote.low) ? quote.low : [];

    logServer('CHART ARRAYS', { timestamps_len: timestamps.length, closes_len: closes.length, opens_len: opens.length, highs_len: highs.length, lows_len: lows.length });

    const isDayIndex = timestamps.length > 0 && Math.max(...timestamps) < 5000;

    const data = timestamps.map((t: number, i: number) => {
      const time = isDayIndex ? String(t) : new Date(t * 1000).toISOString();
      return {
        time,
        open: opens[i] ?? null,
        high: highs[i] ?? null,
        low: lows[i] ?? null,
        close: closes[i] ?? null,
      };
    }).filter((d: any) => d.close != null && d.time != null);

    if (data.length === 0) {
      logServer('CHART PARSE EMPTY', { symbol, timestamps_len: timestamps.length, closes_len: closes.length });
      return new Response(JSON.stringify({ error: 'no usable close data' }), { status: 404 });
    }

    logServer('RESPONSE /api/chart', { symbol, points: data.length });
    return new Response(JSON.stringify({ symbol, data }));
  } catch (err: any) {
    logServer('EXCEPTION /api/chart', { symbol, err: String(err), stack: err?.stack });
    return new Response(JSON.stringify({ error: 'failed to fetch historical', detail: String(err) }), { status: 500 });
  }
};
