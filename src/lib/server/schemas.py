from pydantic import BaseModel, Field
from typing import Optional, List


class QuoteResponse(BaseModel):
    symbol: str
    price: float


class TradeRequest(BaseModel):
    user_id: str
    symbol: str
    side: str  # 'buy' or 'sell'
    quantity: float = Field(..., gt=0)
    client_price: Optional[float] = None
    client_timestamp: Optional[str] = None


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
    holdings: List[HoldingOut]


class TradeLogOut(BaseModel):
    symbol: str
    side: str
    quantity: float
    price: float
    timestamp: str
