import type { RequestHandler } from './$types';
import yf from '../../../lib/yf';
import { logServer } from '../../../lib/logger';

const useMockFlag = () => process.env.USE_MOCK_YF === '1' || process.env.USE_MOCK_YF === 'true';

async function getProvider(useMock: boolean) {
	if (useMock) {
		try {
			const mod = await import('../../../lib/yf.mock');
			return (mod as any).default ?? mod;
		} catch (e) {
			logServer('MOCK LOAD FAIL quote', { err: String(e) });
		}
	}
	return yf;
}

export const GET: RequestHandler = async ({ url, request }) => {
	const symbol = (url.searchParams.get('symbol') || '').toUpperCase();
	if (!symbol) return new Response(JSON.stringify({ error: 'symbol required' }), { status: 400 });
	try {
		const userId = request.headers.get('x-user-id') || url.searchParams.get('user_id') || '';
		const useMock = useMockFlag() || url.searchParams.get('mode') === 'tournament' || request.headers.get('x-mode') === 'tournament';
		const provider: any = await getProvider(useMock);
		logServer('REQUEST /api/quote', { symbol });
		const q: any = await provider.quote(symbol, { user: userId });
		const price = q?.regularMarketPrice ?? q?.financialData?.currentPrice ?? q?.price?.regularMarketPrice ?? null;
		if (price == null) {
			logServer('ERROR /api/quote price not available', { symbol });
			return new Response(JSON.stringify({ error: 'price not available' }), { status: 404 });
		}
		const resp = { symbol, price };
		logServer('RESPONSE /api/quote', resp);
		return new Response(JSON.stringify(resp));
	} catch (err) {
		logServer('EXCEPTION /api/quote', { symbol, err: String(err) });
		return new Response(JSON.stringify({ error: 'failed to fetch' }), { status: 500 });
	}
};
