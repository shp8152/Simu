import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { INITIAL_CASH, ENABLE_BANKRUPTCY, ALLOW_EXTERNAL_FUNDS, IS_TURN_MODE } from './gameConfig';
import { logServer } from './logger';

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

type Storage = {
	users: Record<string, UserData>;
	logs: TradeLog[];
	accounts?: Record<string, Account>;
	state?: { dayOffset: number; seeds?: Record<string, number> };
};

const FILE = path.resolve(process.cwd(), 'data.json');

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

export function createAccount(username: string, password: string) {
	const s = loadStorage();
	if (s.accounts?.[username]) throw new Error('user exists');
	const acc = makeAccount(username, password);
	s.accounts![username] = acc;
	// bootstrap user data with initial cash
	s.users[username] = { cash: INITIAL_CASH, holdings: [], bankrupt: false };
	saveStorage(s);
	return { username };
}

export function verifyAccount(username: string, password: string) {
	const s = loadStorage();
	const acc = s.accounts?.[username];
	if (!acc) return false;
	const hashed = hashPassword(password, acc.salt);
	return hashed === acc.passwordHash;
}

export function listAccounts() {
	const s = loadStorage();
	return Object.keys(s.accounts || {});
}

export function getDayOffset() {
	if (!IS_TURN_MODE) return 0;
	const s = loadStorage();
	return s.state?.dayOffset ?? 0;
}

export function advanceDay(delta = 1) {
	if (!IS_TURN_MODE) return 0;
	const s = loadStorage();
	if (!s.state) s.state = { dayOffset: 0 };
	const prev = s.state.dayOffset || 0;
	s.state.dayOffset = prev + delta;
	logServer('DAY ADVANCE', { prev, next: s.state.dayOffset });
	saveStorage(s);
	return s.state.dayOffset;
}

export function loadStorage(): Storage {
	try {
		const raw = fs.readFileSync(FILE, 'utf-8');
		const parsed = JSON.parse(raw) as Storage;
		// defensive defaults
		parsed.users ||= {};
		parsed.logs ||= [];
		parsed.accounts ||= {};
		parsed.state ||= { dayOffset: 0, seeds: {} };
		parsed.state.seeds ||= {};
		return parsed;
	} catch (e) {
		const init: Storage = { users: {}, logs: [], accounts: {}, state: { dayOffset: 0, seeds: {} } };
		try {
			fs.writeFileSync(FILE, JSON.stringify(init, null, 2));
		} catch (_e) {
			// ignore write errors for now
		}
		return init;
	}
}

export function saveStorage(s: Storage) {
	fs.writeFileSync(FILE, JSON.stringify(s, null, 2));
}

export function getOrCreateBalance(user_id: string): UserData {
	const s = loadStorage();
	if (!s.users[user_id]) {
		s.users[user_id] = { cash: INITIAL_CASH, holdings: [], bankrupt: false, day: getDayOffset(), favorites: [] };
		saveStorage(s);
	}
	return s.users[user_id];
}

function updateBankruptcy(user: UserData) {
	if (!ENABLE_BANKRUPTCY) return;
	const insolvent = user.cash <= 1e-9 && user.holdings.filter((h) => h.quantity > 1e-9).length === 0;
	user.bankrupt = insolvent;
}

export function addFunds(user_id: string, amount: number) {
	if (!ALLOW_EXTERNAL_FUNDS) return { error: 'fund injections disabled' };
	const s = loadStorage();
	const user = s.users[user_id] || { cash: INITIAL_CASH, holdings: [], bankrupt: false, day: getDayOffset() };
	user.cash = (user.cash || 0) + amount;
	if (ENABLE_BANKRUPTCY && amount > 0) user.bankrupt = false;
	user.day = getDayOffset();
	s.users[user_id] = user;
	saveStorage(s);
	return { user_id, cash: user.cash, bankrupt: !!user.bankrupt };
}

export function getHoldings(user_id: string) {
	const s = loadStorage();
	const user = s.users[user_id];
	return (user?.holdings || []) as Holding[];
}

export function listUsers() {
	const s = loadStorage();
	return Object.entries(s.users).map(([username, data]) => ({
		username,
		...data,
	}));
}

export function getTradeHistory(user_id: string) {
	const s = loadStorage();
	return s.logs.filter((l) => l && l.symbol && (s.users[user_id]?.holdings.some((h) => h.symbol === l.symbol) || true));
}

export function recordTrade(user_id: string, symbol: string, side: string, quantity: number, price: number) {
	const s = loadStorage();
	const t: TradeLog = { user_id, symbol, side, quantity, price, timestamp: new Date().toISOString() };
	s.logs.unshift(t);

	const user = s.users[user_id] || { cash: INITIAL_CASH, holdings: [], bankrupt: false, day: getDayOffset() };
	if (ENABLE_BANKRUPTCY && user.bankrupt) throw new Error('User is bankrupt');
	const existing = user.holdings.find((h) => h.symbol === symbol);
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
			user.holdings = user.holdings.filter((h) => h.symbol !== symbol);
		}
		user.cash = (user.cash || 0) + price * quantity;
	}

	updateBankruptcy(user);
	user.day = getDayOffset();
	s.users[user_id] = user;
	saveStorage(s);
	return { ok: true, bankrupt: !!user.bankrupt };
}

export function getBalance(user_id: string) {
	const s = loadStorage();
	const user = s.users[user_id];
	return { user_id, cash: user?.cash ?? INITIAL_CASH, bankrupt: !!user?.bankrupt, day: user?.day ?? getDayOffset() };
}

export function getOrCreateSeed(user_id: string) {
	const s = loadStorage();
	if (!s.state) s.state = { dayOffset: 0, seeds: {} };
	if (!s.state.seeds) s.state.seeds = {};
	if (s.state.seeds[user_id] == null) {
		s.state.seeds[user_id] = Math.floor(Math.random() * 1_000_000_000);
		saveStorage(s);
	}
	return s.state.seeds[user_id];
}

export default { loadStorage, saveStorage };
