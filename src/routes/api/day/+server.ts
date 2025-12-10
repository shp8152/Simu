import type { RequestHandler } from './$types';
import { advanceDay, getDayOffset } from '../../../lib/db';
import { logServer } from '../../../lib/logger';
import { IS_TURN_MODE } from '../../../lib/gameConfig';

export const GET: RequestHandler = async ({ url }) => {
  // Allow optional ?delta when in turn mode
  const deltaParam = Number(url.searchParams.get('delta'));
  if (IS_TURN_MODE && !Number.isNaN(deltaParam) && deltaParam !== 0) {
    const day = advanceDay(Math.round(deltaParam));
    logServer('ADVANCE DAY (GET param)', { delta: deltaParam, day });
    return new Response(JSON.stringify({ day }));
  }
  const day = getDayOffset();
  return new Response(JSON.stringify({ day }));
};

export const POST: RequestHandler = async ({ request }) => {
  try {
    if (!IS_TURN_MODE) {
      return new Response(JSON.stringify({ error: 'turn mode disabled' }), { status: 400 });
    }
    const body = await request.json().catch(() => ({}));
    const delta = typeof body?.delta === 'number' ? Math.round(body.delta) : 1;
    const day = advanceDay(delta);
    logServer('ADVANCE DAY', { delta, day });
    return new Response(JSON.stringify({ day }));
  } catch (err) {
    return new Response(JSON.stringify({ error: 'failed to advance day' }), { status: 500 });
  }
};
