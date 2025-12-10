import type { RequestHandler } from './$types';
import { verifyAccount, getOrCreateBalance } from '../../../../lib/db';
import { logServer } from '../../../../lib/logger';

const makeCookie = (username: string) =>
  `session_user=${encodeURIComponent(username)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${60 * 60 * 24 * 7}`;

export const POST: RequestHandler = async ({ request }) => {
  try {
    const body = await request.json();
    const username = (body.username || '').trim();
    const password = body.password || '';
    if (!username || !password) {
      return new Response(JSON.stringify({ error: 'username and password required' }), { status: 400 });
    }
    const ok = verifyAccount(username, password);
    if (!ok) {
      logServer('LOGIN FAIL', { username });
      return new Response(JSON.stringify({ error: 'invalid credentials' }), { status: 401 });
    }
    // ensure user data exists
    const balance = getOrCreateBalance(username);
    logServer('LOGIN OK', { username });
    const resp = new Response(JSON.stringify({ ok: true, username, cash: balance.cash, bankrupt: balance.bankrupt }), {
      headers: { 'set-cookie': makeCookie(username) },
    });
    return resp;
  } catch (err) {
    return new Response(JSON.stringify({ error: 'invalid request' }), { status: 400 });
  }
};
