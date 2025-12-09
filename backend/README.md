# Mock Trading Backend

This small FastAPI backend provides endpoints for a mock trading simulation using Yahoo Finance (via `yfinance`) for price validation.

Quick start:

1. Create and activate a virtual environment (macOS / zsh):

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
```

2. Run the server:

```bash
uvicorn backend.main:app --reload --port 8000
```

Endpoints:
- `GET /quote?symbol=XXX` - get current price
- `POST /funds` - body `{user_id, amount}` to add funds
- `POST /trade` - body `{user_id, symbol, side, quantity}` to buy/sell at current price
- `GET /portfolio?user_id=...` - view holdings and cash
- `GET /history?user_id=...` - trade logs

WebSocket (real-time quotes):
- `ws://localhost:8000/ws` - connect and send subscribe messages

Messages (JSON):
- To subscribe: `{ "action": "subscribe", "symbol": "AAPL" }`
- To unsubscribe: `{ "action": "unsubscribe", "symbol": "AAPL" }`
- Server quote broadcast: `{ "type": "quote", "symbol": "AAPL", "price": 123.45, "timestamp": "...ISO..." }`

Trade validation:
- The client should include `client_price` and `client_timestamp` (ISO) in trade requests when possible.
- Server validates client timestamp skew (<= 30s) and client_price slippage (<= 2%). If invalid, trade is rejected.

DB: SQLite file `backend/backend.db` will be created automatically.
