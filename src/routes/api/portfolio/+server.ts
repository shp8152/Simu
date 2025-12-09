import type { RequestHandler } from './$types';
import * as db from '$lib/db';

export const GET: RequestHandler = async ({ url }) => {
  const user_id = url.searchParams.get('user_id') || '';
  if (!user_id) return new Response(JSON.stringify({ error: 'user_id required' }), { status: 400 });
  const b = db.getBalance(user_id);
  const holdings = db.getHoldings(user_id);
  return new Response(JSON.stringify({ user_id, cash: b.cash, holdings }));
};
