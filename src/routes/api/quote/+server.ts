import type { RequestHandler } from './$types';
import yf from '../../../lib/yf';
import { logServer } from '../../../lib/logger';

export const GET: RequestHandler = async ({ url }) => {
  const symbol = (url.searchParams.get('symbol') || '').toUpperCase();
  if (!symbol) return new Response(JSON.stringify({ error: 'symbol required' }), { status: 400 });
  try {
    logServer('REQUEST /api/quote', { symbol });
    const q: any = await yf.quote(symbol);
    const price = q?.regularMarketPrice ?? q?.financialData?.currentPrice ?? q?.price?.regularMarketPrice ?? null;
    if (price == null) {
      logServer('ERROR /api/quote price not available', { symbol });
      return new Response(JSON.stringify({ error: 'price not available' }), { status: 404 });
    }
    const resp = { symbol, price };
    logServer('RESPONSE /api/quote', resp);
    return new Response(JSON.stringify(resp));
  } catch (err) {
    logServer('EXCEPTION /api/quote', { symbol, err: String(err) });
    return new Response(JSON.stringify({ error: 'failed to fetch' }), { status: 500 });
  }
};
