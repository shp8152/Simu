import type { RequestHandler } from './$types';
import { createAccount } from '../../../../lib/db';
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
    try {
      createAccount(username, password);
      logServer('SIGNUP', { username });
      return new Response(JSON.stringify({ ok: true, username }), {
        headers: { 'set-cookie': makeCookie(username) },
      });
    } catch (e: any) {
      logServer('SIGNUP ERROR', { username, err: String(e) });
      return new Response(JSON.stringify({ error: 'user exists' }), { status: 400 });
    }
  } catch (err) {
    return new Response(JSON.stringify({ error: 'invalid request' }), { status: 400 });
  }
};
