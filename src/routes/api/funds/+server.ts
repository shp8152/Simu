import type { RequestHandler } from './$types';
import * as db from '../../../lib/db';
import { logServer } from '../../../lib/logger';

export const POST: RequestHandler = async ({ request }) => {
  try {
    const body = await request.json();
    logServer('REQUEST /api/funds', body);
    if (!body?.user_id || typeof body?.amount !== 'number') {
      logServer('VALIDATION /api/funds missing params', body);
      return new Response(JSON.stringify({ error: 'user_id and amount required' }), { status: 400 });
    }
    const r: any = db.addFunds(body.user_id, body.amount);
    if (r?.error) {
      logServer('RESPONSE /api/funds disabled', r);
      return new Response(JSON.stringify(r), { status: 400 });
    }
    logServer('RESPONSE /api/funds', r);
    return new Response(JSON.stringify(r));
  } catch (err: any) {
    logServer('EXCEPTION /api/funds', { err: String(err), stack: err?.stack });
    return new Response(JSON.stringify({ error: 'internal server error' }), { status: 500 });
  }
};
