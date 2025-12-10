import type { RequestHandler } from './$types';
import * as db from '../../../lib/db';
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
      logServer('MOCK LOAD FAIL leaderboard', { err: String(e) });
    }
  }
  return yf;
}

export const GET: RequestHandler = async ({ url }) => {
  try {
    const topParam = Number(url.searchParams.get('top') || '0');
    const users = db.listUsers();
    const symbolSet = new Set<string>();
    users.forEach((u) => {
      (u.holdings || []).forEach((h) => {
        if (h.symbol) symbolSet.add(h.symbol);
      });
    });

    const prices: Record<string, number> = {};
    const symbols = Array.from(symbolSet);
    const provider: any = await getProvider(useMockFlag() || url.searchParams.get('mode') === 'tournament');

    for (const sym of symbols) {
      try {
        const q: any = await provider.quote(sym);
        const price = q?.regularMarketPrice ?? q?.financialData?.currentPrice ?? q?.price?.regularMarketPrice ?? null;
        if (price != null) prices[sym] = price;
      } catch (e) {
        logServer('LEADERBOARD PRICE ERR', { sym, err: String(e) });
      }
    }

    const rows = users.map((u) => {
      const holdingsValue = (u.holdings || []).reduce((acc, h) => {
        const p = prices[h.symbol] ?? 0;
        return acc + p * h.quantity;
      }, 0);
      const netWorth = (u.cash || 0) + holdingsValue;
      return {
        username: u.username,
        cash: u.cash,
        holdingsValue,
        netWorth,
        bankrupt: !!u.bankrupt,
      };
    });

    rows.sort((a, b) => b.netWorth - a.netWorth);
    const limited = topParam > 0 ? rows.slice(0, topParam) : rows;

    return new Response(JSON.stringify({ users: limited }));
  } catch (err) {
    logServer('LEADERBOARD EXCEPTION', { err: String(err) });
    return new Response(JSON.stringify({ error: 'failed to build leaderboard' }), { status: 500 });
  }
};
