import type { RequestHandler } from './$types';
import * as db from '../../../lib/db';
import { logServer } from '../../../lib/logger';

export const GET: RequestHandler = async ({ url }) => {
  const user_id = url.searchParams.get('user_id') || '';
  if (!user_id) return new Response(JSON.stringify({ error: 'user_id required' }), { status: 400 });
  try {
    logServer('REQUEST /api/history', { user_id });
    const rows = db.getTradeHistory(user_id);
    logServer('RESPONSE /api/history', { user_id, count: rows.length });
    return new Response(JSON.stringify(rows));
  } catch (err: any) {
    logServer('EXCEPTION /api/history', { user_id, err: String(err) });
    return new Response(JSON.stringify({ error: 'internal server error' }), { status: 500 });
  }
};
