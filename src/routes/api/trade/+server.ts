import type { RequestHandler } from './$types';
import yf from '../../../lib/yf';
import * as db from '../../../lib/db';
import { logServer } from '../../../lib/logger';
import { ENABLE_BANKRUPTCY } from '../../../lib/gameConfig';

type TradeReq = {
  user_id: string;
  symbol: string;
  side: 'buy' | 'sell' | string;
  quantity: number;
  client_price?: number | null;
  client_timestamp?: string | null;
};

async function fetchPrice(symbol: string) {
  const q: any = await yf.quote(symbol);
  return q?.regularMarketPrice ?? q?.financialData?.currentPrice ?? q?.price?.regularMarketPrice ?? null;
}

async function fetchPriceAt(symbol: string, isoTimestamp: string, windowMinutes = 2) {
  // Use chart() instead of historical(); chart() returns timestamps and quote.close arrays
  const when = new Date(isoTimestamp);
  const start = new Date(when.getTime() - windowMinutes * 60_000).toISOString();
  const end = new Date(when.getTime() + windowMinutes * 60_000).toISOString();
  const resp: any = await (yf as any).chart(symbol, { period1: start, period2: end, interval: '1m' });
  const chart = resp?.result?.[0];
  if (!chart) throw new Error('no historical data');
  const timestamps: number[] = chart.timestamp || [];
  const closes: (number | null)[] = chart.indicators?.quote?.[0]?.close || [];
  if (timestamps.length === 0 || closes.length === 0) throw new Error('no historical data');

  // find nearest timestamp
  let bestIdx = 0;
  let bestDiff = Math.abs(timestamps[0] * 1000 - when.getTime());
  for (let i = 1; i < timestamps.length; i++) {
    const d = Math.abs(timestamps[i] * 1000 - when.getTime());
    if (d < bestDiff) {
      bestDiff = d;
      bestIdx = i;
    }
  }
  const val = closes[bestIdx];
  if (val == null) throw new Error('no historical close');
  return val;
}

export const POST: RequestHandler = async ({ request }) => {
  try {
    const body: TradeReq = await request.json();
    logServer('REQUEST /api/trade', body);

    const side = (body.side || '').toLowerCase();
    if (!['buy', 'sell'].includes(side)) {
      logServer('VALIDATION /api/trade invalid side', body);
      return new Response(JSON.stringify({ error: 'invalid side' }), { status: 400 });
    }

    const symbol = (body.symbol || '').toUpperCase();
    if (!symbol) {
      logServer('VALIDATION /api/trade symbol required', body);
      return new Response(JSON.stringify({ error: 'symbol required' }), { status: 400 });
    }

    const serverPrice = await fetchPrice(symbol).catch((e) => {
      logServer('ERROR fetchPrice', { symbol, err: String(e) });
      return null;
    });
    if (serverPrice == null) {
      logServer('ERROR /api/trade price unavailable', { symbol });
      return new Response(JSON.stringify({ error: 'price unavailable' }), { status: 404 });
    }

    const allowedTimeSkew = 30; // seconds
    const allowedSlippage = 0.02; // 2%

    const currentBalance = db.getOrCreateBalance(body.user_id);
    if (ENABLE_BANKRUPTCY && currentBalance.bankrupt) {
      logServer('VALIDATION /api/trade bankrupt user', { user_id: body.user_id });
      return new Response(JSON.stringify({ error: 'user is bankrupt' }), { status: 400 });
    }

    if (body.client_timestamp) {
      if (body.client_price == null) {
        logServer('VALIDATION /api/trade client_price required with timestamp', body);
        return new Response(JSON.stringify({ error: 'client_price required with timestamp' }), { status: 400 });
      }
      let histPrice: number;
      try {
        histPrice = await fetchPriceAt(symbol, body.client_timestamp);
      } catch (e: any) {
        logServer('ERROR fetchPriceAt', { symbol, timestamp: body.client_timestamp, err: String(e) });
        return new Response(JSON.stringify({ error: 'unable to fetch historical price' }), { status: 400 });
      }
      const diff = Math.abs((body.client_price! - histPrice) / (histPrice || 1));
      if (diff > allowedSlippage) {
        logServer('VALIDATION /api/trade client price differs', { body, histPrice });
        return new Response(JSON.stringify({ error: 'client price differs from historical price' }), { status: 400 });
      }
      const now = Date.now();
      const ct = new Date(body.client_timestamp).getTime();
      if (Math.abs(now - ct) / 1000 > allowedTimeSkew) {
        logServer('VALIDATION /api/trade timestamp skew too large', { body });
        return new Response(JSON.stringify({ error: 'timestamp skew too large' }), { status: 400 });
      }
    } else if (body.client_price != null) {
      const diff = Math.abs((body.client_price - serverPrice) / (serverPrice || 1));
      if (diff > allowedSlippage) {
        logServer('VALIDATION /api/trade client price differs from server price', { body, serverPrice });
        return new Response(JSON.stringify({ error: 'client price differs from server price' }), { status: 400 });
      }
    }

    const balance = db.getOrCreateBalance(body.user_id);
    const total = serverPrice * body.quantity;
    if (side === 'buy') {
      if (balance.cash + 1e-9 < total) {
        logServer('VALIDATION /api/trade insufficient funds', { user_id: body.user_id, balance: balance.cash, total });
        return new Response(JSON.stringify({ error: 'insufficient funds' }), { status: 400 });
      }
      db.addFunds(body.user_id, -total);
      db.recordTrade(body.user_id, symbol, side, body.quantity, serverPrice);
    } else {
      try {
        db.recordTrade(body.user_id, symbol, side, body.quantity, serverPrice);
      } catch (e: any) {
        logServer('ERROR /api/trade recordTrade failed', { err: String(e) });
        return new Response(JSON.stringify({ error: e?.message ?? 'trade failed' }), { status: 400 });
      }
      db.addFunds(body.user_id, total);
    }

    const resp = { user_id: body.user_id, symbol, side, quantity: body.quantity, price: serverPrice };
    logServer('RESPONSE /api/trade success', resp);
    return new Response(JSON.stringify(resp));
  } catch (err: any) {
    logServer('EXCEPTION /api/trade', { err: String(err), stack: err?.stack });
    return new Response(JSON.stringify({ error: 'internal server error', detail: err?.message ?? String(err) }), { status: 500 });
  }
};
