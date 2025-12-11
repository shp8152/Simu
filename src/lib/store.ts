import { kv } from '@vercel/kv';
const KEY = 'app:storage';

export type Storage = { users: Record<string, any>; logs: any[]; accounts?: Record<string, any>; state?: any };

export async function loadStorage(): Promise<Storage> {
	const data = await kv.get<Storage>(KEY);
	return data ?? { users: {}, logs: [], accounts: {}, state: { dayOffset: 0, seeds: {} } };
}

export async function saveStorage(s: Storage) {
	await kv.set(KEY, s);
}
