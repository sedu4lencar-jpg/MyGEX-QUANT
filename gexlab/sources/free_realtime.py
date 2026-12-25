"""Free real-time / near-real-time market data adapter for assets or history
not covered by Schwab (Coinbase spot + Yahoo Finance v8 chart API).

Used for:
- Spot crypto (BTC-USD via Coinbase public spot API)
- Index futures / Macro indices / Commodities & real intraday history
  (NQ=F, ES=F, ^NDX, ^GSPC, DX-Y.NYB, ^TNX, ^IRX, JPY=X, ^VIX, GC=F, SI=F)
"""
from __future__ import annotations

import logging
from datetime import datetime, timezone

import httpx

log = logging.getLogger("gexlab.free_realtime")

YAHOO_SYMBOLS = {
    "NQ": "NQ=F",
    "ES": "ES=F",
    "NDX": "^NDX",
    "SPX": "^GSPC",
    "DXY": "DX-Y.NYB",
    "US10": "^TNX",
    "US02": "2YY=F",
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


def fetch_yahoo_history(symbol: str, interval: str = "5m", range_str: str = "5d") -> dict:
    """Fetch real OHLCV history and meta (price, prev_close, open) from Yahoo Finance v8 chart API."""
    try:
        url = f"https://query1.finance.yahoo.com/v8/finance/chart/{symbol}?interval={interval}&range={range_str}&includePrePost=true"
        r = httpx.get(url, headers={"User-Agent": "Edge-GEX-Lab/1.0"}, timeout=4.0)
        if r.status_code != 200:
            return {}
        res = (r.json().get("chart", {}).get("result") or [None])[0]
        if not res:
            return {}
        meta = res.get("meta") or {}
        timestamps = res.get("timestamp") or []
        quote = (res.get("indicators", {}).get("quote") or [{}])[0]
        opens = quote.get("open") or []
        highs = quote.get("high") or []
        lows = quote.get("low") or []
        closes = quote.get("close") or []
        vols = quote.get("volume") or []

        bars = []
        for ts, o, h, l, c, v in zip(timestamps, opens, highs, lows, closes, vols):
            if c is None:
                continue
            c_f = float(c)
            t_sec = (int(ts) // 60) * 60 if interval == "1m" else int(ts)
            bar = {
                "time": t_sec,
                "o": round(float(o if o is not None else c_f), 2),
                "h": round(float(h if h is not None else c_f), 2),
                "l": round(float(l if l is not None else c_f), 2),
                "c": round(c_f, 2),
                "v": int(v or 1),
            }
            if bars and bars[-1]["time"] == t_sec:
                bars[-1]["h"] = max(bars[-1]["h"], bar["h"])
                bars[-1]["l"] = min(bars[-1]["l"], bar["l"])
                bars[-1]["c"] = bar["c"]
                bars[-1]["v"] = max(bars[-1]["v"], bar["v"])
            else:
                bars.append(bar)

        return {
            "price": float(meta["regularMarketPrice"]) if meta.get("regularMarketPrice") is not None else (bars[-1]["c"] if bars else None),
            "prev_close": float(meta["chartPreviousClose"]) if meta.get("chartPreviousClose") is not None else None,
            "bars": bars,
        }
    except Exception as exc:  # noqa: BLE001
        log.debug("Yahoo history fetch skipped for %s: %s", symbol, exc)
    return {}


def fetch_us02_yahoo_history(interval: str = "5m", range_str: str = "5d", anchor_yield: float = 4.28) -> dict:
    """Fetch 2Y Treasury yield proxy: 2YY=F direct yield, else ZT=F duration-converted (D=1.9), else ^IRX."""
    import math

    h_2yy = fetch_yahoo_history("2YY=F", interval=interval, range_str=range_str)
    if h_2yy.get("bars"):
        return h_2yy

    h_zt = fetch_yahoo_history("ZT=F", interval=interval, range_str=range_str)
    bars_zt = h_zt.get("bars") or []
    if bars_zt:
        p0 = max(float(bars_zt[0]["c"]), 1e-6)
        conv_bars = []
        for b in bars_zt:
            # Duration approximation: dy ~= -(dP / P) / D_2Y
            dy = -math.log(max(float(b["c"]), 1e-6) / p0) * 100.0 / 1.9
            y_val = round(max(anchor_yield + dy, 0.05), 4)
            conv_bars.append({**b, "o": y_val, "h": y_val, "l": y_val, "c": y_val})
        return {"price": conv_bars[-1]["c"], "prev_close": conv_bars[0]["c"], "bars": conv_bars}

    return fetch_yahoo_history("^IRX", interval=interval, range_str=range_str)


def fetch_yahoo_quote(symbol: str) -> float | None:
    """Fetch latest market price from Yahoo Finance v8 chart API."""
    hist = fetch_yahoo_history(symbol, interval="1m", range_str="1d")
    return hist.get("price")


def fetch_free_macro_snapshot() -> dict[str, dict]:
    """Fetch available free real-time/near-real-time macro & futures quotes."""
    out: dict[str, dict] = {}
    now_iso = datetime.now(timezone.utc).isoformat()

    btc = fetch_coinbase_btc()
    if btc is not None:
        out["BTC"] = {"price": btc, "source": "coinbase_realtime", "ts": now_iso}

    for key, ysym in YAHOO_SYMBOLS.items():
        if key == "US02":
            uh = fetch_us02_yahoo_history(interval="1m", range_str="1d")
            px = uh.get("price")
        else:
            px = fetch_yahoo_quote(ysym)
        if px is not None:
            out[key] = {"price": px, "source": f"yahoo_free({ysym})", "ts": now_iso}

    return out
