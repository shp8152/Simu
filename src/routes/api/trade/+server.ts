import type { RequestHandler } from './$types';
import yahooFinance from 'yahoo-finance2';
import * as db from '$lib/db';

type TradeReq = {
  user_id: string;
  symbol: string;
  side: 'buy' | 'sell' | string;
  quantity: number;
  client_price?: number | null;
  client_timestamp?: string | null;
};

async function fetchPrice(symbol: string) {
  const q: any = await yahooFinance.quote(symbol);
  return q?.regularMarketPrice ?? q?.financialData?.currentPrice ?? null;
}

async function fetchPriceAt(symbol: string, isoTimestamp: string, windowMinutes = 2) {
  const when = new Date(isoTimestamp);
  const start = new Date(when.getTime() - windowMinutes * 60_000).toISOString();
  const end = new Date(when.getTime() + windowMinutes * 60_000).toISOString();
  const hist: any[] = await yahooFinance.historical(symbol, { period1: start, period2: end, interval: '1m' });
  if (!hist || hist.length === 0) throw new Error('no historical data');
  // find nearest
  let nearest = hist[0];
  let bestDiff = Math.abs(new Date(hist[0].date).getTime() - when.getTime());
  for (const h of hist) {
    const d = Math.abs(new Date(h.date).getTime() - when.getTime());
    if (d < bestDiff) {
      bestDiff = d;
      nearest = h;
    }
  }
  return nearest.close;
}

export const POST: RequestHandler = async ({ request }) => {
  const body: TradeReq = await request.json();
  const side = (body.side || '').toLowerCase();
  if (!['buy', 'sell'].includes(side)) return new Response(JSON.stringify({ error: 'invalid side' }), { status: 400 });

  const symbol = (body.symbol || '').toUpperCase();
  if (!symbol) return new Response(JSON.stringify({ error: 'symbol required' }), { status: 400 });

  const serverPrice = await fetchPrice(symbol).catch(() => null);
  if (serverPrice == null) return new Response(JSON.stringify({ error: 'price unavailable' }), { status: 404 });

  const allowedTimeSkew = 30; // seconds
  const allowedSlippage = 0.02; // 2%

  if (body.client_timestamp) {
    if (!body.client_price && body.client_price !== 0) return new Response(JSON.stringify({ error: 'client_price required with timestamp' }), { status: 400 });
    let histPrice: number;
    try {
      histPrice = await fetchPriceAt(symbol, body.client_timestamp);
    } catch (e) {
      return new Response(JSON.stringify({ error: 'unable to fetch historical price' }), { status: 400 });
    }
    const diff = Math.abs((body.client_price! - histPrice) / (histPrice || 1));
    if (diff > allowedSlippage) return new Response(JSON.stringify({ error: 'client price differs from historical price' }), { status: 400 });
    const now = Date.now();
    const ct = new Date(body.client_timestamp).getTime();
    if (Math.abs(now - ct) / 1000 > allowedTimeSkew) return new Response(JSON.stringify({ error: 'timestamp skew too large' }), { status: 400 });
  } else if (body.client_price != null) {
    const diff = Math.abs((body.client_price - serverPrice) / (serverPrice || 1));
    if (diff > allowedSlippage) return new Response(JSON.stringify({ error: 'client price differs from server price' }), { status: 400 });
  }

  // check funds for buy
  const balance = db.getOrCreateBalance(body.user_id);
  const total = serverPrice * body.quantity;
  if (side === 'buy') {
    if (balance.cash + 1e-9 < total) return new Response(JSON.stringify({ error: 'insufficient funds' }), { status: 400 });
    db.addFunds(body.user_id, -total);
    db.recordTrade(body.user_id, symbol, side, body.quantity, serverPrice);
  } else {
    // sell: will throw if no holdings/insufficient
    try {
      db.recordTrade(body.user_id, symbol, side, body.quantity, serverPrice);
    } catch (e: any) {
      return new Response(JSON.stringify({ error: e?.message ?? 'trade failed' }), { status: 400 });
    }
    db.addFunds(body.user_id, total);
  }

  return new Response(JSON.stringify({ user_id: body.user_id, symbol, side, quantity: body.quantity, price: serverPrice }));
};
