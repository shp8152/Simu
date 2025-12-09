from pydantic import BaseModel, Field
from typing import Optional


class QuoteResponse(BaseModel):
    symbol: str
    price: float


class TradeRequest(BaseModel):
    user_id: str
    symbol: str
    side: str  # 'buy' or 'sell'
    quantity: float = Field(..., gt=0)


class FundsRequest(BaseModel):
    user_id: str
    amount: float


class HoldingOut(BaseModel):
    symbol: str
    quantity: float
    avg_price: float


class PortfolioOut(BaseModel):
    user_id: str
    cash: float
    holdings: list[HoldingOut]


class TradeLogOut(BaseModel):
    symbol: str
    side: str
    quantity: float
    price: float
    timestamp: str
