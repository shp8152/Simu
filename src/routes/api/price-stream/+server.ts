import type { RequestHandler } from './$types';
import yahooFinance from 'yahoo-finance2';

export const GET: RequestHandler = async ({ url, request }) => {
  const symbol = (url.searchParams.get('symbol') || '').toUpperCase();
  if (!symbol) return new Response('symbol required', { status: 400 });

  const stream = new ReadableStream({
    async start(controller) {
      let closed = false;
      const sendPrice = async () => {
        try {
          const q: any = await yahooFinance.quote(symbol);
          const price = q?.regularMarketPrice ?? q?.financialData?.currentPrice ?? q?.price?.regularMarketPrice;
          const payload = JSON.stringify({ type: 'quote', symbol, price, timestamp: new Date().toISOString() });
          controller.enqueue(`data: ${payload}\n\n`);
        } catch (e) {
          // ignore
        }
      };

      // initial send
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
