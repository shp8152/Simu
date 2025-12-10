import type { RequestHandler } from './$types';
import { DEMO_SYMBOLS } from '../../../lib/gameConfig';
import yf from '../../../lib/yf';
import { logServer } from '../../../lib/logger';

export const GET: RequestHandler = async ({ url }) => {
  const q = (url.searchParams.get('q') || '').trim();
  // If a query is provided, search via yf
  if (q) {
    try {
      const res: any = await (yf as any).search(q, { quotesCount: 10 });
      const quotes = Array.isArray(res?.quotes) ? res.quotes : [];
      const results = quotes
        .map((it: any) => ({
          symbol: it.symbol,
          name: it.shortname || it.longname || it.quoteType || '',
        }))
        .filter((it: any) => typeof it.symbol === 'string' && it.symbol.trim().length > 0)
        .slice(0, 10);
      return new Response(JSON.stringify({ results }));
    } catch (e: any) {
      logServer('SYMBOL SEARCH ERROR', { q, err: String(e) });
      return new Response(JSON.stringify({ symbols: [] }), { status: 500 });
    }
  }

  // Otherwise, return mock/default list (used by tournament/mock)
  try {
    const mod = await import('../../../lib/yf');
    const yfmod: any = mod.default ?? mod;
    let symbols: string[] | null = null;
    if (yfmod?.getSymbolList) {
      try {
        symbols = yfmod.getSymbolList();
      } catch {
        symbols = null;
      }
    }
    const resp = { symbols: symbols && symbols.length > 0 ? symbols : DEMO_SYMBOLS };
    return new Response(JSON.stringify(resp));
  } catch {
    return new Response(JSON.stringify({ symbols: DEMO_SYMBOLS }));
  }
};
