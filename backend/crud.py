from sqlalchemy.orm import Session
from . import models


def init_db(engine):
    models.Base.metadata.create_all(bind=engine)


def get_or_create_balance(db: Session, user_id: str):
    # models defines `UserBalance` (not `Balance`) — use that
    b = db.query(models.UserBalance).filter_by(user_id=user_id).first()
    if b is None:
        b = models.UserBalance(user_id=user_id, cash=0.0)
        db.add(b)
        db.commit()
        db.refresh(b)
    return b


def add_funds(db: Session, user_id: str, amount: float):
    b = get_or_create_balance(db, user_id)
    b.cash += amount
    db.add(b)
    db.commit()
    db.refresh(b)
    return b


def get_holdings(db: Session, user_id: str):
    rows = db.query(models.Holding).filter(models.Holding.user_id == user_id).all()
    return rows


def get_trade_history(db: Session, user_id: str):
    rows = db.query(models.TradeLog).filter(models.TradeLog.user_id == user_id).order_by(models.TradeLog.timestamp.desc()).all()
    return rows


def record_trade(db: Session, user_id: str, symbol: str, side: str, quantity: float, price: float):
    # update holdings and balance
    holding = db.query(models.Holding).filter(models.Holding.user_id == user_id, models.Holding.symbol == symbol).first()
    if side == "buy":
        if not holding:
            holding = models.Holding(user_id=user_id, symbol=symbol, quantity=quantity, avg_price=price)
            db.add(holding)
        else:
            total_cost = holding.avg_price * holding.quantity + price * quantity
            holding.quantity += quantity
            holding.avg_price = total_cost / holding.quantity
            db.add(holding)
    else:  # sell
        if not holding:
            raise ValueError("No holdings to sell")
        if holding.quantity < quantity - 1e-9:
            raise ValueError("Not enough quantity to sell")
        holding.quantity -= quantity
        if holding.quantity <= 1e-9:
            db.delete(holding)
        else:
            db.add(holding)

    # record trade log
    log = models.TradeLog(user_id=user_id, symbol=symbol, side=side, quantity=quantity, price=price)
    db.add(log)
    db.commit()
    return True
