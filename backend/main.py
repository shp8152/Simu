from fastapi import FastAPI, Depends, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy.orm import Session
import yfinance as yf
import asyncio
from typing import Dict, Set
from datetime import datetime, timezone, timedelta
import pandas as pd
import numpy as np

from . import models, crud, schemas
from .database import engine, get_db


app = FastAPI(title="Mock Trading API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.on_event("startup")
def startup_event():
    crud.init_db(engine)


def fetch_price(symbol: str) -> float:
    # Try to get a reliable live-ish price via yfinance
    try:
        t = yf.Ticker(symbol)
        info = t.fast_info if hasattr(t, "fast_info") else None
        if info:
            last = info.get("lastPrice")
            if last is not None:
                try:
                    return float(last)
                except (TypeError, ValueError):
                    # fall through to other fallbacks
                    pass
        # fallback to info/regularMarketPrice
        if hasattr(t, "info"):
            p = t.info.get("regularMarketPrice")
            if p is not None:
                try:
                    return float(p)
                except (TypeError, ValueError):
                    pass
        # fallback to recent history
        hist = t.history(period="1d", interval="1m")
        if not hist.empty:
            try:
                return float(hist['Close'][-1])
            except (TypeError, ValueError, IndexError, KeyError):
                pass
    except Exception:
        pass
    raise ValueError("Unable to fetch price for symbol")


def fetch_price_at(symbol: str, when: datetime, window_minutes: int = 2) -> float:
    """Fetch price near a specific UTC datetime using yfinance history.
    Returns the nearest Close price within the window, or raises ValueError.
    """
    try:
        symbol = symbol.upper()
        t = yf.Ticker(symbol)
        # ensure 'when' is timezone-aware UTC
        if when.tzinfo is None:
            when = when.replace(tzinfo=timezone.utc)
        ts_when = pd.Timestamp(when)
        # set start/end window
        start = (when - timedelta(minutes=window_minutes)).isoformat()
        end = (when + timedelta(minutes=window_minutes)).isoformat()
        hist = t.history(start=start, end=end, interval="1m")
        if hist is not None and not hist.empty:
            idx = hist.index
            # normalize index to UTC
            try:
                if idx.tz is None:
                    idx = idx.tz_localize('UTC')
                else:
                    idx = idx.tz_convert('UTC')
            except Exception:
                # best-effort; keep idx as-is
                pass
            ts_when = ts_when.tz_convert('UTC') if ts_when.tzinfo is not None else ts_when.tz_localize('UTC')
            deltas = np.abs((idx - ts_when).total_seconds())
            nearest = int(np.argmin(deltas))
            price = hist['Close'].iloc[nearest]
            return float(price)
    except Exception:
        pass
    raise ValueError("Unable to fetch historical price for symbol at given timestamp")


class ConnectionManager:
    def __init__(self):
        self.active_connections: Set[WebSocket] = set()
        self.subscriptions: Dict[str, Set[WebSocket]] = {}
        self.lock = asyncio.Lock()

    async def connect(self, websocket: WebSocket):
        await websocket.accept()
        async with self.lock:
            self.active_connections.add(websocket)

    async def disconnect(self, websocket: WebSocket):
        async with self.lock:
            if websocket in self.active_connections:
                self.active_connections.remove(websocket)
            # remove from all subscriptions
            for subs in self.subscriptions.values():
                subs.discard(websocket)

    async def subscribe(self, websocket: WebSocket, symbol: str):
        symbol = symbol.upper()
        async with self.lock:
            if symbol not in self.subscriptions:
                self.subscriptions[symbol] = set()
            self.subscriptions[symbol].add(websocket)

    async def unsubscribe(self, websocket: WebSocket, symbol: str):
        symbol = symbol.upper()
        async with self.lock:
            if symbol in self.subscriptions:
                self.subscriptions[symbol].discard(websocket)

    async def broadcast(self, symbol: str, message: dict):
        symbol = symbol.upper()
        async with self.lock:
            subs = list(self.subscriptions.get(symbol, []))
        for ws in subs:
            try:
                await ws.send_json(message)
            except Exception:
                # ignore send errors; disconnect will cleanup
                pass


manager = ConnectionManager()


async def price_poller(interval: float = 2.0):
    # background task to poll all subscribed symbols and broadcast prices
    while True:
        await asyncio.sleep(interval)
        async with manager.lock:
            symbols = list(manager.subscriptions.keys())
        for sym in symbols:
            try:
                p = fetch_price(sym)
                msg = {"type": "quote", "symbol": sym, "price": p, "timestamp": datetime.now(timezone.utc).isoformat()}
                await manager.broadcast(sym, msg)
            except Exception:
                # skip if price fetch fails
                continue


@app.on_event("startup")
async def startup_ws_poller():
    # start background poller
    asyncio.create_task(price_poller())


@app.get("/quote", response_model=schemas.QuoteResponse)
def get_quote(symbol: str):
    try:
        price = fetch_price(symbol)
        return {"symbol": symbol.upper(), "price": price}
    except ValueError:
        raise HTTPException(status_code=404, detail="Symbol not found or price unavailable")


@app.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket):
    await manager.connect(websocket)
    try:
        while True:
            data = await websocket.receive_json()
            # expected message: {action: 'subscribe'|'unsubscribe', symbol: 'AAPL'}
            action = data.get('action')
            symbol = data.get('symbol')
            if not action or not symbol:
                continue
            if action == 'subscribe':
                await manager.subscribe(websocket, symbol)
            elif action == 'unsubscribe':
                await manager.unsubscribe(websocket, symbol)
    except WebSocketDisconnect:
        await manager.disconnect(websocket)
    except Exception:
        await manager.disconnect(websocket)



@app.post("/funds")
def add_funds(req: schemas.FundsRequest, db: Session = Depends(get_db)):
    b = crud.add_funds(db, req.user_id, req.amount)
    return {"user_id": b.user_id, "cash": b.cash}


@app.post("/trade")
def trade(req: schemas.TradeRequest, db: Session = Depends(get_db)):
    # validate side
    side = req.side.lower()
    if side not in ("buy", "sell"):
        raise HTTPException(status_code=400, detail="side must be 'buy' or 'sell'")

    # get current price
    try:
        server_price = fetch_price(req.symbol)
    except ValueError:
        raise HTTPException(status_code=404, detail="price unavailable for symbol")

    total = server_price * req.quantity

    # validate client-provided timestamp and price if present
    allowed_time_skew = 30
    allowed_slippage = 0.02

    if req.client_timestamp:
        # parse timestamp
        try:
            ct = datetime.fromisoformat(req.client_timestamp)
            if ct.tzinfo is None:
                ct = ct.replace(tzinfo=timezone.utc)
            else:
                ct = ct.astimezone(timezone.utc)
        except ValueError:
            raise HTTPException(status_code=400, detail="invalid client_timestamp format")

        # attempt to fetch yfinance price at that timestamp and compare to client_price
        try:
            hist_price = fetch_price_at(req.symbol, ct)
        except Exception:
            raise HTTPException(status_code=400, detail="unable to fetch yfinance price at client timestamp")

        if req.client_price is None:
            raise HTTPException(status_code=400, detail="client_price is required when client_timestamp is provided")

        # compare client-provided price with historical yfinance price
        diff_hist = abs(req.client_price - hist_price) / (hist_price if hist_price != 0 else 1)
        if diff_hist > allowed_slippage:
            raise HTTPException(status_code=400, detail=f"client price differs from yfinance price at timestamp by {diff_hist*100:.2f}% (> {allowed_slippage*100}%)")

        # finally, enforce timestamp skew rejection (as before)
        now = datetime.now(timezone.utc)
        skew = abs((now - ct).total_seconds())
        if skew > allowed_time_skew:
            raise HTTPException(status_code=400, detail=f"client timestamp skew too large: {skew}s")

    # if only client_price (no timestamp) is provided, compare against current server price
    if req.client_price is not None and not req.client_timestamp:
        diff = abs(req.client_price - server_price) / (server_price if server_price != 0 else 1)
        if diff > allowed_slippage:
            raise HTTPException(status_code=400, detail=f"client price differs from server price by {diff*100:.2f}% (> {allowed_slippage*100}%)")
    if db is None:
        raise HTTPException(status_code=500, detail="database session unavailable")

    balance = crud.get_or_create_balance(db, req.user_id)

    if side == "buy":
        if balance.cash + 1e-9 < total:
            raise HTTPException(status_code=400, detail="insufficient funds")
        balance.cash -= total
        db.add(balance)
        db.commit()
        try:
            crud.record_trade(db, req.user_id, req.symbol.upper(), side, req.quantity, server_price)
        except Exception as e:
            # rollback balance change if trade recording fails
            db.rollback()
            raise HTTPException(status_code=500, detail=str(e))

    else:  # sell
        # check holding
        holding = db.query(models.Holding).filter(models.Holding.user_id == req.user_id, models.Holding.symbol == req.symbol.upper()).first()
        if not holding or holding.quantity + 1e-9 < req.quantity:
            raise HTTPException(status_code=400, detail="not enough holdings to sell")
        # add funds
        balance.cash += total
        db.add(balance)
        db.commit()
        try:
            crud.record_trade(db, req.user_id, req.symbol.upper(), side, req.quantity, server_price)
        except Exception as e:
            db.rollback()
            raise HTTPException(status_code=500, detail=str(e))

    return {"user_id": req.user_id, "symbol": req.symbol.upper(), "side": side, "quantity": req.quantity, "price": server_price}


@app.get("/portfolio", response_model=schemas.PortfolioOut)
def portfolio(user_id: str, db: Session = Depends(get_db)):
    b = crud.get_or_create_balance(db, user_id)
    holdings = crud.get_holdings(db, user_id)
    out_holdings = []
    for h in holdings:
        out_holdings.append({"symbol": h.symbol, "quantity": h.quantity, "avg_price": h.avg_price})
    return {"user_id": user_id, "cash": b.cash, "holdings": out_holdings}


@app.get("/history")
def history(user_id: str, db: Session = Depends(get_db)):
    rows = crud.get_trade_history(db, user_id)
    out = []
    for r in rows:
        out.append({
            "symbol": r.symbol,
            "side": r.side,
            "quantity": r.quantity,
            "price": r.price,
            "timestamp": r.timestamp.isoformat()
        })
    return out
