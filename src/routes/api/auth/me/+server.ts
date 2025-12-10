import type { RequestHandler } from './$types';
import { getBalance } from '../../../../lib/db';

export const GET: RequestHandler = async ({ cookies }) => {
  const username = cookies.get('session_user') || '';
  if (!username) return new Response(JSON.stringify({ ok: false }), { status: 401 });
  const bal = getBalance(username);
  return new Response(
    JSON.stringify({ ok: true, username, cash: bal.cash, bankrupt: bal.bankrupt, day: bal.day })
  );
};
