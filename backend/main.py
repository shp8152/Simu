from fastapi import FastAPI, Depends, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy.orm import Session
import yfinance as yf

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
        if info and info.get("lastPrice"):
            return float(info.get("lastPrice"))
        # fallback to info/regularMarketPrice
        if hasattr(t, "info"):
            p = t.info.get("regularMarketPrice")
            if p:
                return float(p)
        # fallback to recent history
        hist = t.history(period="1d", interval="1m")
        if not hist.empty:
            return float(hist['Close'][-1])
    except Exception:
        pass
    raise ValueError("Unable to fetch price for symbol")


@app.get("/quote", response_model=schemas.QuoteResponse)
def get_quote(symbol: str):
    try:
        price = fetch_price(symbol)
        return {"symbol": symbol.upper(), "price": price}
    except ValueError:
        raise HTTPException(status_code=404, detail="Symbol not found or price unavailable")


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
        price = fetch_price(req.symbol)
    except ValueError:
        raise HTTPException(status_code=404, detail="price unavailable for symbol")

    total = price * req.quantity
    balance = crud.get_or_create_balance(db, req.user_id)

    if side == "buy":
        if balance.cash + 1e-9 < total:
            raise HTTPException(status_code=400, detail="insufficient funds")
        balance.cash -= total
        db.add(balance)
        db.commit()
        try:
            crud.record_trade(db, req.user_id, req.symbol.upper(), side, req.quantity, price)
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
            crud.record_trade(db, req.user_id, req.symbol.upper(), side, req.quantity, price)
        except Exception as e:
            db.rollback()
            raise HTTPException(status_code=500, detail=str(e))

    return {"user_id": req.user_id, "symbol": req.symbol.upper(), "side": side, "quantity": req.quantity, "price": price}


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
