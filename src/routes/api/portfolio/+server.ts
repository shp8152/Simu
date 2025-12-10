import type { RequestHandler } from './$types';
import * as db from '../../../lib/db';
import { logServer } from '../../../lib/logger';

export const GET: RequestHandler = async ({ url }) => {
  const user_id = url.searchParams.get('user_id') || '';
  if (!user_id) return new Response(JSON.stringify({ error: 'user_id required' }), { status: 400 });
  try {
    logServer('REQUEST /api/portfolio', { user_id });
    const b = db.getBalance(user_id);
    const holdings = db.getHoldings(user_id);
    const resp = { user_id, cash: b.cash, holdings, bankrupt: b.bankrupt, day: b.day };
    logServer('RESPONSE /api/portfolio', resp);
    return new Response(JSON.stringify(resp));
  } catch (err: any) {
    logServer('EXCEPTION /api/portfolio', { user_id, err: String(err) });
    return new Response(JSON.stringify({ error: 'internal server error' }), { status: 500 });
  }
};
