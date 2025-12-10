import type { RequestHandler } from './$types';

const clearCookie = 'session_user=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0';

export const POST: RequestHandler = async () => {
  return new Response(JSON.stringify({ ok: true }), { headers: { 'set-cookie': clearCookie } });
};
