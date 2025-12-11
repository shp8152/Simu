import type { RequestHandler } from './$types';
import { loadStorage, saveStorage, getOrCreateBalance } from '../../../lib/db';

export const GET: RequestHandler = async ({ url, cookies }) => {
	const user = (url.searchParams.get('user_id') || cookies.get('session_user') || '').trim();
	if (!user) return new Response(JSON.stringify({ error: 'user required' }), { status: 400 });
	const s = await loadStorage();
	const favs = s.users[user]?.favorites || [];
	return new Response(JSON.stringify({ favorites: favs }));
};
/** any */
export const POST: RequestHandler = async ({ request, cookies }) => {
	try {
		const body = await request.json();
		const user = (body.user_id || cookies.get('session_user') || '').trim();
		const symbol = (body.symbol || '').trim().toUpperCase();
		if (!user || !symbol) return new Response(JSON.stringify({ error: 'user_id and symbol required' }), { status: 400 });
		const s = await loadStorage();
		const u = s.users[user] || (await getOrCreateBalance(user));
		u.favorites ||= [];
		if (!u.favorites.includes(symbol)) u.favorites.push(symbol);
		s.users[user] = u;
		await saveStorage(s);
		return new Response(JSON.stringify({ favorites: u.favorites }));
	} catch (e) {
		return new Response(JSON.stringify({ error: 'invalid request' }), { status: 400 });
	}
};

export const DELETE: RequestHandler = async ({ request, cookies }) => {
	try {
		const body = await request.json();
		const user = (body.user_id || cookies.get('session_user') || '').trim();
		const symbol = (body.symbol || '').trim().toUpperCase();
		if (!user || !symbol) return new Response(JSON.stringify({ error: 'user_id and symbol required' }), { status: 400 });
		const s = await loadStorage();
		const u = s.users[user] || (await getOrCreateBalance(user));
		u.favorites = (u.favorites || []).filter((f: any) => f !== symbol);
		s.users[user] = u;
		await saveStorage(s);
		return new Response(JSON.stringify({ favorites: u.favorites }));
	} catch (e) {
		return new Response(JSON.stringify({ error: 'invalid request' }), { status: 400 });
	}
};
