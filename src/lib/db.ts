import { LowSync, JSONFileSync } from 'lowdb';
import path from 'path';

type Data = {
  balances: Record<string, { cash: number }>;
  holdings: Array<{ id: number; user_id: string; symbol: string; quantity: number; avg_price: number }>;
  trades: Array<{ id: number; user_id: string; symbol: string; side: string; quantity: number; price: number; timestamp: string }>;
};

const file = path.resolve(process.cwd(), 'data.json');
const adapter = new JSONFileSync<Data>(file);
const db = new LowSync(adapter);
db.read();
db.data ||= { balances: {}, holdings: [], trades: [] };

function nextId<T extends { id: number }>(arr: T[]) {
  if (!arr || arr.length === 0) return 1;
  return Math.max(...arr.map((r) => r.id)) + 1;
}

export function getOrCreateBalance(user_id: string) {
  db.read();
  const b = db.data!.balances[user_id];
  if (b) return { user_id, cash: b.cash };
  db.data!.balances[user_id] = { cash: 0.0 };
  db.write();
  return { user_id, cash: 0.0 };
}

export function addFunds(user_id: string, amount: number) {
  db.read();
  const b = db.data!.balances[user_id] || { cash: 0 };
  const newCash = (b.cash || 0) + amount;
  db.data!.balances[user_id] = { cash: newCash };
  db.write();
  return { user_id, cash: newCash };
}

export function getHoldings(user_id: string) {
  db.read();
  return db.data!.holdings.filter((h) => h.user_id === user_id).map((h) => ({ symbol: h.symbol, quantity: h.quantity, avg_price: h.avg_price }));
}

export function getTradeHistory(user_id: string) {
  db.read();
  return db.data!.trades.filter((t) => t.user_id === user_id).sort((a, b) => b.timestamp.localeCompare(a.timestamp));
}

export function recordTrade(user_id: string, symbol: string, side: string, quantity: number, price: number) {
  db.read();
  const tId = nextId(db.data!.trades);
  const ts = new Date().toISOString();
  db.data!.trades.push({ id: tId, user_id, symbol, side, quantity, price, timestamp: ts });

  if (side === 'buy') {
    const h = db.data!.holdings.find((x) => x.user_id === user_id && x.symbol === symbol);
    if (!h) {
      db.data!.holdings.push({ id: nextId(db.data!.holdings), user_id, symbol, quantity, avg_price: price });
    } else {
      const totalCost = h.avg_price * h.quantity + price * quantity;
      const newQty = h.quantity + quantity;
      h.quantity = newQty;
      h.avg_price = totalCost / newQty;
    }
  } else {
    const h = db.data!.holdings.find((x) => x.user_id === user_id && x.symbol === symbol);
    if (!h) throw new Error('No holdings to sell');
    if (h.quantity + 1e-9 < quantity) throw new Error('Not enough quantity to sell');
    h.quantity = h.quantity - quantity;
    if (h.quantity <= 1e-9) {
      db.data!.holdings = db.data!.holdings.filter((x) => x.id !== h.id);
    }
  }

  db.write();
  return { ok: true, tradeId: tId };
}

export function getBalance(user_id: string) {
  db.read();
  const b = db.data!.balances[user_id];
  return { user_id, cash: b?.cash ?? 0 };
}

export default db;
