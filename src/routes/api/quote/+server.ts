import type { RequestHandler } from './$types';
import yahooFinance from 'yahoo-finance2';

export const GET: RequestHandler = async ({ url }) => {
  const symbol = (url.searchParams.get('symbol') || '').toUpperCase();
  if (!symbol) return new Response(JSON.stringify({ error: 'symbol required' }), { status: 400 });
  try {
    const q: any = await yahooFinance.quote(symbol);
    const price = q?.regularMarketPrice ?? q?.financialData?.currentPrice ?? q?.price?.regularMarketPrice;
    if (price == null) return new Response(JSON.stringify({ error: 'price not available' }), { status: 404 });
    return new Response(JSON.stringify({ symbol, price }));
  } catch (err) {
    return new Response(JSON.stringify({ error: 'failed to fetch' }), { status: 500 });
  }
};
