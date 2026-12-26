import numpy as np

from gexlab.analytics.folego import analyze_all_timeframes, analyze_timeframe


def _make_candles(n: int = 120, drift: float = 1.5):
    rng = np.random.default_rng(42)
    candles = []
    px = 21000.0
    for _ in range(n):
        o = px
        chg = drift + rng.normal(0, 4.0)
        c = o + chg
        h = max(o, c) + abs(rng.normal(0, 2.0))
        l = min(o, c) - abs(rng.normal(0, 2.0))
        candles.append({"o": o, "h": h, "l": l, "c": c})
        px = c
    return candles


def test_folego_closed_candles_analysis():
    c5 = _make_candles(120, drift=3.0)
    res = analyze_timeframe(c5, "5m")
    assert res["timeframe"] == "5m"
    assert 1 <= res["candles"] < 120
    assert res["status"] in ("com fôlego", "perdendo fôlego", "cansado")
    assert 0.0 <= res["rsi"] <= 100.0
    assert 0.0 <= res["new_extreme_6c_pct"] <= 100.0
    assert set(res["badges"].keys()) == {"DIV", "RSI", "MACD", "ADX", "ER", "ESTIC"}

    all_rows = analyze_all_timeframes({"5m": c5, "15m": c5, "1h": c5, "4h": c5})
    assert [r["timeframe"] for r in all_rows] == ["5m", "15m", "1h", "4h"]
