import type { RequestHandler } from './$types';
import yf from '../../../lib/yf';
import { logServer } from '../../../lib/logger';

const useMockFlag = () =>
  process.env.USE_MOCK_YF === '1' || process.env.USE_MOCK_YF === 'true';

async function getProvider(useMock: boolean) {
  if (useMock) {
    try {
      const mod = await import('../../../lib/yf.mock');
      return (mod as any).default ?? mod;
    } catch (e) {
      logServer('MOCK LOAD FAIL price-stream', { err: String(e) });
    }
  }
  return yf;
}

export const GET: RequestHandler = async ({ url, request }) => {
  const symbol = (url.searchParams.get('symbol') || '').toUpperCase();
  if (!symbol) return new Response('symbol required', { status: 400 });

  const stream = new ReadableStream({
    async start(controller) {
      const provider: any = await getProvider(useMockFlag() || request.headers.get('x-mode') === 'tournament');
      let closed = false;
      const sendPrice = async () => {
        try {
          const q: any = await provider.quote(symbol);
          const price = q?.regularMarketPrice ?? q?.financialData?.currentPrice ?? q?.price?.regularMarketPrice ?? null;
          const payload = JSON.stringify({ type: 'quote', symbol, price, timestamp: new Date().toISOString() });
          controller.enqueue(`data: ${payload}\n\n`);
        } catch (e) {
          logServer('ERROR /api/price-stream quote', { symbol, err: String(e) });
          // ignore per-interval errors
        }
      };

      logServer('STREAM START /api/price-stream', { symbol });
      await sendPrice();
      const id = setInterval(sendPrice, 2000);

      const abort = () => {
        if (closed) return;
        closed = true;
        clearInterval(id);
        controller.close();
      };

      request.signal.addEventListener('abort', abort);
    }
  });

  return new Response(stream, {
    headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' }
  });
};
