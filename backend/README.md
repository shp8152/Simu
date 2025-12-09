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

DB: SQLite file `backend/backend.db` will be created automatically.
