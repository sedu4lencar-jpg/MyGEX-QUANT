"""Free real-time / near-real-time market data fallback for assets not covered by Schwab.

Used for:
- Spot crypto (BTC-USD via Coinbase public spot API)
- Index futures / Macro indices / Commodities (NQ=F, ES=F, DX-Y.NYB, ^TNX, JPY=X, ^VIX, GC=F, SI=F via Yahoo Finance v8 chart API)

All calls have short timeouts and fail gracefully without blocking the worker.
"""
from __future__ import annotations

import logging
from datetime import datetime, timezone

import httpx

log = logging.getLogger("gexlab.free_realtime")

YAHOO_SYMBOLS = {
    "NQ": "NQ=F",
    "ES": "ES=F",
    "DXY": "DX-Y.NYB",
    "US10": "^TNX",
    "US02": "^IRX",
    "USDJPY": "JPY=X",
    "VIX": "^VIX",
    "XAU": "GC=F",
    "XAG": "SI=F",
}


def fetch_coinbase_btc() -> float | None:
    """Fetch real-time BTC-USD spot price from Coinbase public API (no key required)."""
    try:
        r = httpx.get("https://api.coinbase.com/v2/prices/BTC-USD/spot", timeout=2.5)
        if r.status_code == 200:
            amt = r.json().get("data", {}).get("amount")
            return float(amt) if amt is not None else None
    except Exception as exc:  # noqa: BLE001
        log.debug("Coinbase BTC fetch skipped: %s", exc)
    return None


def fetch_yahoo_quote(symbol: str) -> float | None:
    """Fetch latest market price from Yahoo Finance v8 chart API (free, no key)."""
    try:
        url = f"https://query1.finance.yahoo.com/v8/finance/chart/{symbol}?interval=1m&range=1d"
        r = httpx.get(url, headers={"User-Agent": "Edge-GEX-Lab/1.0"}, timeout=2.5)
        if r.status_code == 200:
            meta = r.json().get("chart", {}).get("result", [{}])[0].get("meta", {})
            px = meta.get("regularMarketPrice")
            return float(px) if px is not None else None
    except Exception as exc:  # noqa: BLE001
        log.debug("Yahoo quote fetch skipped for %s: %s", symbol, exc)
    return None


def fetch_free_macro_snapshot() -> dict[str, dict]:
    """Fetch available free real-time/near-real-time macro & futures quotes.
    Returns {asset_key: {"price": float, "source": str, "ts": str}}.
    """
    out: dict[str, dict] = {}
    now_iso = datetime.now(timezone.utc).isoformat()

    btc = fetch_coinbase_btc()
    if btc is not None:
        out["BTC"] = {"price": btc, "source": "coinbase_realtime", "ts": now_iso}

    for key, ysym in YAHOO_SYMBOLS.items():
        px = fetch_yahoo_quote(ysym)
        if px is not None:
            out[key] = {"price": px, "source": f"yahoo_free({ysym})", "ts": now_iso}

    return out
