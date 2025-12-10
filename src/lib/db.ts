import fs from 'fs';
import path from 'path';

type Holding = { symbol: string; quantity: number; avg_price: number };
type TradeLog = { symbol: string; side: string; quantity: number; price: number; timestamp: string };

type UserData = {
  cash: number;
  holdings: Holding[];
};

type Storage = {
  users: Record<string, UserData>;
  logs: TradeLog[];
};

const FILE = path.resolve(process.cwd(), 'data.json');

function loadStorage(): Storage {
  try {
    const raw = fs.readFileSync(FILE, 'utf-8');
    const parsed = JSON.parse(raw) as Storage;
    // defensive defaults
    parsed.users ||= {};
    parsed.logs ||= [];
    return parsed;
  } catch (e) {
    const init: Storage = { users: {}, logs: [] };
    try {
      fs.writeFileSync(FILE, JSON.stringify(init, null, 2));
    } catch (_e) {
      // ignore write errors for now
    }
    return init;
  }
}

function saveStorage(s: Storage) {
  fs.writeFileSync(FILE, JSON.stringify(s, null, 2));
}

export function getOrCreateBalance(user_id: string): UserData {
  const s = loadStorage();
  if (!s.users[user_id]) {
    s.users[user_id] = { cash: 0, holdings: [] };
    saveStorage(s);
  }
  return s.users[user_id];
}

export function addFunds(user_id: string, amount: number) {
  const s = loadStorage();
  const user = s.users[user_id] || { cash: 0, holdings: [] };
  user.cash = (user.cash || 0) + amount;
  s.users[user_id] = user;
  saveStorage(s);
  return { user_id, cash: user.cash };
}

export function getHoldings(user_id: string) {
  const s = loadStorage();
  const user = s.users[user_id];
  return (user?.holdings || []) as Holding[];
}

export function getTradeHistory(user_id: string) {
  const s = loadStorage();
  return s.logs.filter((l) => l && l.symbol && (s.users[user_id]?.holdings.some(h => h.symbol === l.symbol) || true));
}

export function recordTrade(user_id: string, symbol: string, side: string, quantity: number, price: number) {
  const s = loadStorage();
  const t: TradeLog = { symbol, side, quantity, price, timestamp: new Date().toISOString() };
  s.logs.unshift(t);

  const user = s.users[user_id] || { cash: 0, holdings: [] };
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

  s.users[user_id] = user;
  saveStorage(s);
  return { ok: true };
}

export function getBalance(user_id: string) {
  const s = loadStorage();
  const user = s.users[user_id];
  return { user_id, cash: user?.cash ?? 0 };
}

export default { loadStorage, saveStorage };
