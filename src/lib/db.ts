import crypto from 'crypto';
import { INITIAL_CASH, ENABLE_BANKRUPTCY, ALLOW_EXTERNAL_FUNDS, IS_TURN_MODE } from './gameConfig';
import { logServer } from './logger';
import { loadStorage as kvLoadStorage, saveStorage as kvSaveStorage } from './store';

type Holding = { symbol: string; quantity: number; avg_price: number };
type TradeLog = { user_id: string; symbol: string; side: string; quantity: number; price: number; timestamp: string };
type Account = { username: string; passwordHash: string; salt: string };

type UserData = {
	cash: number;
	holdings: Holding[];
	bankrupt?: boolean;
	day?: number;
	favorites?: string[];
};

function hashPassword(password: string, salt: string) {
	return crypto
		.createHash('sha256')
		.update(password + salt)
		.digest('hex');
}

function makeAccount(username: string, password: string): Account {
	const salt = crypto.randomBytes(16).toString('hex');
	const passwordHash = hashPassword(password, salt);
	return { username, passwordHash, salt };
}

export async function createAccount(username: string, password: string) {
	const s = await kvLoadStorage();
	if (s.accounts?.[username]) throw new Error('user exists');
	const acc = makeAccount(username, password);
	s.accounts![username] = acc;
	// bootstrap user data with initial cash
	s.users[username] = { cash: INITIAL_CASH, holdings: [], bankrupt: false };
	await kvSaveStorage(s);
	return { username };
}

export async function verifyAccount(username: string, password: string) {
	const s = await kvLoadStorage();
	const acc = s.accounts?.[username];
	if (!acc) return false;
	const hashed = hashPassword(password, acc.salt);
	return hashed === acc.passwordHash;
}

export async function listAccounts() {
	const s = await kvLoadStorage();
	return Object.keys(s.accounts || {});
}

export async function getDayOffset() {
	if (!IS_TURN_MODE) return 0;
	const s = await kvLoadStorage();
	return s.state?.dayOffset ?? 0;
}

export async function advanceDay(delta = 1) {
	if (!IS_TURN_MODE) return 0;
	const s = await kvLoadStorage();
	if (!s.state) s.state = { dayOffset: 0 };
	const prev = s.state.dayOffset || 0;
	s.state.dayOffset = prev + delta;
	logServer('DAY ADVANCE', { prev, next: s.state.dayOffset });
	await kvSaveStorage(s);
	return s.state.dayOffset;
}

export async function getOrCreateBalance(user_id: string): Promise<UserData> {
	const s = await kvLoadStorage();
	if (!s.users[user_id]) {
		const day = IS_TURN_MODE ? await getDayOffset() : 0;
		s.users[user_id] = { cash: INITIAL_CASH, holdings: [], bankrupt: false, day, favorites: [] };
		await kvSaveStorage(s);
	}
	return s.users[user_id];
}

function updateBankruptcy(user: UserData) {
	if (!ENABLE_BANKRUPTCY) return;
	const insolvent = user.cash <= 1e-9 && user.holdings.filter((h) => h.quantity > 1e-9).length === 0;
	user.bankrupt = insolvent;
}

export async function addFunds(user_id: string, amount: number) {
	if (!ALLOW_EXTERNAL_FUNDS) return { error: 'fund injections disabled' };
	const s = await kvLoadStorage();
	const day = IS_TURN_MODE ? await getDayOffset() : 0;
	const user = s.users[user_id] || { cash: INITIAL_CASH, holdings: [], bankrupt: false, day };
	user.cash = (user.cash || 0) + amount;
	if (ENABLE_BANKRUPTCY && amount > 0) user.bankrupt = false;
	user.day = day;
	s.users[user_id] = user;
	await kvSaveStorage(s);
	return { user_id, cash: user.cash, bankrupt: !!user.bankrupt };
}

export async function getHoldings(user_id: string) {
	const s = await kvLoadStorage();
	const user = s.users[user_id];
	return (user?.holdings || []) as Holding[];
}
export async function listUsers() {
	const s = await kvLoadStorage();
	return Object.entries(s.users).map(([username, data]) => ({
		username,
		...data,
	}));
}

export async function getTradeHistory(user_id: string) {
	const s = await kvLoadStorage();
	/** any */
	return s.logs.filter((l) => l && l.symbol && (s.users[user_id]?.holdings.some((h: any) => h.symbol === l.symbol) || true));
}

export async function recordTrade(user_id: string, symbol: string, side: string, quantity: number, price: number) {
	const s = await kvLoadStorage();
	const t: TradeLog = { user_id, symbol, side, quantity, price, timestamp: new Date().toISOString() };
	s.logs.unshift(t);

	const day = IS_TURN_MODE ? await getDayOffset() : 0;
	const user = s.users[user_id] || { cash: INITIAL_CASH, holdings: [], bankrupt: false, day };
	if (ENABLE_BANKRUPTCY && user.bankrupt) throw new Error('User is bankrupt');
	/** any */
	const existing = user.holdings.find((h: any) => h.symbol === symbol);
	if (side === 'buy') {
		if (!existing) {
			user.holdings.push({ symbol, quantity, avg_price: price });
		} else {
			const totalCost = existing.avg_price * existing.quantity + price * quantity;
			const newQty = existing.quantity + quantity;
			existing.quantity = newQty;
			existing.avg_price = totalCost / newQty;
		}
		user.cash = (user.cash || 0) - price * quantity;
	} else {
		if (!existing || existing.quantity + 1e-9 < quantity) throw new Error('Not enough holdings to sell');
		existing.quantity = existing.quantity - quantity;
		if (existing.quantity <= 1e-9) {
			/** any */
			user.holdings = user.holdings.filter((h:any) => h.symbol !== symbol);
		}
		user.cash = (user.cash || 0) + price * quantity;
	}

	updateBankruptcy(user);
	user.day = day;
	s.users[user_id] = user;
	await kvSaveStorage(s);
	return { ok: true, bankrupt: !!user.bankrupt };
}

export async function getBalance(user_id: string) {
	const s = await kvLoadStorage();
	const user = s.users[user_id];
	const day = IS_TURN_MODE ? await getDayOffset() : 0;
	return { user_id, cash: user?.cash ?? INITIAL_CASH, bankrupt: !!user?.bankrupt, day: user?.day ?? day };
}

export async function getOrCreateSeed(user_id: string) {
	const s = await kvLoadStorage();
	if (!s.state) s.state = { dayOffset: 0, seeds: {} };
	if (!s.state.seeds) s.state.seeds = {};
	if (s.state.seeds[user_id] == null) {
		s.state.seeds[user_id] = Math.floor(Math.random() * 1_000_000_000);
		await kvSaveStorage(s);
	}
	return s.state.seeds[user_id];
}

export const loadStorage = kvLoadStorage;
export const saveStorage = kvSaveStorage;
export default { loadStorage: kvLoadStorage, saveStorage: kvSaveStorage };
