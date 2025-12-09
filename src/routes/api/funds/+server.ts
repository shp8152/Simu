import type { RequestHandler } from './$types';
import * as db from '$lib/db';

export const POST: RequestHandler = async ({ request }) => {
  const body = await request.json();
  if (!body?.user_id || typeof body?.amount !== 'number') return new Response(JSON.stringify({ error: 'user_id and amount required' }), { status: 400 });
  const r = db.addFunds(body.user_id, body.amount);
  return new Response(JSON.stringify(r));
};
