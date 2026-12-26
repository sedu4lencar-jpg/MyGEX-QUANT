"""Free real-time / near-real-time market data adapter for assets or history
not covered by Schwab (Coinbase spot + Yahoo Finance v8 chart API).

Used for:
- Spot crypto (BTC-USD via Coinbase public spot API)
- Index futures / Macro indices / Commodities & real intraday history
  (NQ=F, ES=F, ^NDX, ^GSPC, DX-Y.NYB, ^TNX, ^IRX, JPY=X, ^VIX, GC=F, SI=F)
"""
from __future__ import annotations

import logging
from datetime import datetime, timedelta, timezone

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


def fetch_yahoo_daily_bars(symbol: str, start, end) -> list[dict]:
    """Fetch free daily OHLCV bars from Yahoo Finance v8 formatted like Alpaca bars ({t, o, h, l, c, v, vw})."""
    ysym = {"SPX": "^GSPC", "NDX": "^NDX"}.get(symbol.upper(), symbol.upper())
    days = max(int((end - start).days) + 14, 45)
    range_str = "6mo" if days > 90 else ("3mo" if days > 30 else "1mo")
    hist = fetch_yahoo_history(ysym, interval="1d", range_str=range_str)
    bars = hist.get("bars") or []
    out: list[dict] = []
    for b in bars:
        ts_dt = datetime.fromtimestamp(int(b["time"]), tz=timezone.utc)
        d = ts_dt.date()
        if d < start - timedelta(days=7) or d > end:
            continue
        o, h, lo, c, v = float(b["o"]), float(b["h"]), float(b["l"]), float(b["c"]), float(b.get("v") or 0)
        if min(o, h, lo, c) <= 0:
            continue
        out.append({
            "t": ts_dt.isoformat().replace("+00:00", "Z"),
            "o": o,
            "h": h,
            "l": lo,
            "c": c,
            "v": v,
            "vw": (o + h + lo + c) / 4.0,
        })
    return out


IV_INDEX_YAHOO = {
    "NDX": "^VXN",
    "QQQ": "^VXN",
    "SPX": "^VIX",
    "SPY": "^VIX",
    "GLD": "^GVZ",
}


def fetch_yahoo_30d_iv_history(ticker: str) -> list[dict]:
    """Fetch real 30-day implied volatility index history (^VXN for NDX/QQQ, ^VIX for SPX/SPY, ^GVZ for GLD)."""
    ysym = IV_INDEX_YAHOO.get(ticker.upper())
    if not ysym:
        return []
    hist = fetch_yahoo_history(ysym, interval="1d", range_str="1mo")
    bars = hist.get("bars") or []
    out: list[dict] = []
    for b in bars[-30:]:
        d_str = datetime.fromtimestamp(int(b["time"]), tz=timezone.utc).date().isoformat()
        val = round(float(b["c"]), 2)
        if 1.0 <= val <= 300.0:
            out.append({"ts": d_str, "iv_30d_pct": val})
    return out


def fetch_yahoo_equity_15m(symbols: list[str]) -> dict[str, tuple[float | None, float | None]]:
    """Concurrently fetch real (day_return, m15_return) from Yahoo 15m/2d bars for a list of equities."""
    from concurrent.futures import ThreadPoolExecutor

    def _one(sym: str) -> tuple[str, float | None, float | None]:
        yh = fetch_yahoo_history(sym, interval="15m", range_str="2d")
        bars = yh.get("bars") or []
        prev_c = yh.get("prev_close")
        px = yh.get("price") or (bars[-1]["c"] if bars else None)
        day_r = (float(px) / float(prev_c) - 1.0) if (px and prev_c and prev_c > 0) else None
        m15_r = (float(bars[-1]["c"]) / float(bars[-2]["c"]) - 1.0) if len(bars) >= 2 and bars[-2]["c"] > 0 else None
        return sym, day_r, m15_r

    out: dict[str, tuple[float | None, float | None]] = {}
    if not symbols:
        return out
    with ThreadPoolExecutor(max_workers=min(8, len(symbols))) as pool:
        for sym, dr, mr in pool.map(_one, symbols):
            out[sym] = (dr, mr)
    return out


def fetch_yahoo_rotation_history(
    semis_weights: dict[str, float],
    megacaps: list[str],
    ndx_bars: list[dict] | None = None,
    ndx_prev_close: float | None = None,
) -> list[dict]:
    """Build real intraday Semis x NQ and Megacaps x NQ rotation points (p.p.) from 5m/1d bars."""
    from concurrent.futures import ThreadPoolExecutor
    from datetime import datetime, timezone
    from zoneinfo import ZoneInfo

    NY = ZoneInfo("America/New_York")
    syms = sorted(set(semis_weights.keys()) | set(megacaps))
    if not syms:
        return []

    def _fetch(sym: str) -> tuple[str, dict[int, float], float | None]:
        yh = fetch_yahoo_history(sym, interval="5m", range_str="2d")
        bars = yh.get("bars") or []
        pc = yh.get("prev_close")
        bmap = {int(b["time"] // 300) * 300: float(b["c"]) for b in bars if b.get("c")}
        return sym, bmap, (float(pc) if pc and float(pc) > 0 else None)

    eq_maps: dict[str, dict[int, float]] = {}
    eq_prev: dict[str, float] = {}
    with ThreadPoolExecutor(max_workers=min(8, len(syms))) as pool:
        for sym, bmap, pc in pool.map(_fetch, syms):
            if bmap:
                eq_maps[sym] = bmap
                if pc is not None:
                    eq_prev[sym] = pc

    if not eq_maps:
        return []

    ndx_bmap: dict[int, float] = {}
    if ndx_bars:
        for b in ndx_bars:
            if b.get("c"):
                ndx_bmap[int(b["time"] // 300) * 300] = float(b["c"])
    if not ndx_bmap or not ndx_prev_close or ndx_prev_close <= 0:
        yh_ndx = fetch_yahoo_history("^NDX", interval="5m", range_str="2d")
        for b in yh_ndx.get("bars") or []:
            if b.get("c"):
                ndx_bmap[int(b["time"] // 300) * 300] = float(b["c"])
        if not ndx_prev_close or ndx_prev_close <= 0:
            ndx_prev_close = float(yh_ndx.get("prev_close") or 0.0) or None

    if not ndx_bmap or not ndx_prev_close or ndx_prev_close <= 0:
        return []

    all_bkts = sorted(ndx_bmap.keys())
    if not all_bkts:
        return []
    last_day = datetime.fromtimestamp(all_bkts[-1], tz=NY).date()
    day_bkts = [t for t in all_bkts if datetime.fromtimestamp(t, tz=NY).date() == last_day]

    # Infer prev_close from last bar of prior session if Yahoo omitted chartPreviousClose
    prior_bkts = [t for t in all_bkts if datetime.fromtimestamp(t, tz=NY).date() < last_day]
    if prior_bkts:
        last_prior = prior_bkts[-1]
        for sym, bmap in eq_maps.items():
            if sym not in eq_prev and last_prior in bmap:
                eq_prev[sym] = bmap[last_prior]

    out: list[dict] = []
    for t in day_bkts:
        ndx_c = ndx_bmap.get(t)
        if not ndx_c:
            continue
        ndx_pct = (ndx_c / ndx_prev_close - 1.0) * 100.0

        s_num = 0.0
        s_den = 0.0
        for sym, w in semis_weights.items():
            c = eq_maps.get(sym, {}).get(t)
            pc = eq_prev.get(sym)
            if c is not None and pc and pc > 0:
                s_num += w * ((c / pc - 1.0) * 100.0)
                s_den += w

        m_vals = []
        for sym in megacaps:
            c = eq_maps.get(sym, {}).get(t)
            pc = eq_prev.get(sym)
            if c is not None and pc and pc > 0:
                m_vals.append((c / pc - 1.0) * 100.0)

        if s_den <= 0 or not m_vals:
            continue
        semis_pct = s_num / s_den
        mega_pct = sum(m_vals) / len(m_vals)
        ts_iso = datetime.fromtimestamp(t, tz=timezone.utc).isoformat()
        out.append({
            "ts": ts_iso,
            "sectors": {"Semis": round(semis_pct, 3)},
            "semis_vs_nq": round(semis_pct - ndx_pct, 3),
            "megacaps_vs_nq": round(mega_pct - ndx_pct, 3),
        })
    return out[-120:]


