"""Medidor de Fôlego (Trend Exhaustion & Momentum Meter) on closed candles.

Evaluated strictly on closed candles for 5m, 15m, 1h, and 4h timeframes.

Academic & Technical References:
- Wilder, J. W. (1978). New Concepts in Technical Trading Systems. Trend Research.
  (RSI(14), ATR(14), ADX(14) with Wilder smoothing).
- Kaufman, P. J. (1995). Smarter Trading. McGraw-Hill.
  (Efficiency Ratio ER(10)).
"""
from __future__ import annotations

from typing import Sequence

import numpy as np


def _wilder_smooth(values: np.ndarray, period: int) -> np.ndarray:
    """Wilder's exponential smoothing (alpha = 1 / period)."""
    n = values.size
    out = np.full(n, np.nan, dtype=float)
    if n < period:
        return out
    out[period - 1] = float(np.mean(values[:period]))
    alpha = 1.0 / period
    for i in range(period, n):
        out[i] = out[i - 1] * (1.0 - alpha) + values[i] * alpha
    return out


def compute_rsi(closes: np.ndarray, period: int = 14) -> np.ndarray:
    """Wilder RSI(14)."""
    n = closes.size
    rsi = np.full(n, np.nan, dtype=float)
    if n <= period:
        return rsi
    deltas = np.diff(closes)
    gains = np.maximum(deltas, 0.0)
    losses = np.maximum(-deltas, 0.0)

    avg_gain = float(np.mean(gains[:period]))
    avg_loss = float(np.mean(losses[:period]))

    def _calc(ag: float, al: float) -> float:
        if al == 0.0:
            return 100.0 if ag > 0.0 else 50.0
        rs = ag / al
        return 100.0 - (100.0 / (1.0 + rs))

    rsi[period] = _calc(avg_gain, avg_loss)
    for i in range(period, deltas.size):
        avg_gain = (avg_gain * (period - 1) + gains[i]) / period
        avg_loss = (avg_loss * (period - 1) + losses[i]) / period
        rsi[i + 1] = _calc(avg_gain, avg_loss)
    return rsi


def compute_ema(values: np.ndarray, span: int) -> np.ndarray:
    """Standard EMA with alpha = 2 / (span + 1)."""
    n = values.size
    ema = np.full(n, np.nan, dtype=float)
    if n == 0:
        return ema
    alpha = 2.0 / (span + 1.0)
    ema[0] = float(values[0])
    for i in range(1, n):
        ema[i] = alpha * float(values[i]) + (1.0 - alpha) * ema[i - 1]
    return ema


def compute_macd(closes: np.ndarray, fast: int = 12, slow: int = 26, signal: int = 9) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """MACD (12, 26, 9): returns (macd_line, signal_line, histogram)."""
    ema_fast = compute_ema(closes, fast)
    ema_slow = compute_ema(closes, slow)
    macd_line = ema_fast - ema_slow
    signal_line = compute_ema(macd_line, signal)
    hist = macd_line - signal_line
    return macd_line, signal_line, hist


def compute_atr(highs: np.ndarray, lows: np.ndarray, closes: np.ndarray, period: int = 14) -> np.ndarray:
    """Wilder ATR(14)."""
    n = closes.size
    atr = np.full(n, np.nan, dtype=float)
    if n < period + 1:
        return atr
    prev_close = closes[:-1]
    tr = np.maximum(
        highs[1:] - lows[1:],
        np.maximum(np.abs(highs[1:] - prev_close), np.abs(lows[1:] - prev_close)),
    )
    sm_tr = _wilder_smooth(tr, period)
    atr[1:] = sm_tr
    return atr


def compute_adx(highs: np.ndarray, lows: np.ndarray, closes: np.ndarray, period: int = 14) -> np.ndarray:
    """Wilder ADX(14)."""
    n = closes.size
    adx = np.full(n, np.nan, dtype=float)
    if n < 2 * period + 1:
        return adx

    up_move = highs[1:] - highs[:-1]
    down_move = lows[:-1] - lows[1:]
    plus_dm = np.where((up_move > down_move) & (up_move > 0), up_move, 0.0)
    minus_dm = np.where((down_move > up_move) & (down_move > 0), down_move, 0.0)

    prev_close = closes[:-1]
    tr = np.maximum(
        highs[1:] - lows[1:],
        np.maximum(np.abs(highs[1:] - prev_close), np.abs(lows[1:] - prev_close)),
    )

    tr_s = _wilder_smooth(tr, period)
    p_dm_s = _wilder_smooth(plus_dm, period)
    m_dm_s = _wilder_smooth(minus_dm, period)

    with np.errstate(divide="ignore", invalid="ignore"):
        plus_di = 100.0 * (p_dm_s / tr_s)
        minus_di = 100.0 * (m_dm_s / tr_s)
        dx = 100.0 * np.abs(plus_di - minus_di) / (plus_di + minus_di)

    dx = np.where(np.isfinite(dx), dx, 0.0)
    valid_start = period - 1
    dx_valid = dx[valid_start:]
    adx_sub = _wilder_smooth(dx_valid, period)
    adx[1 + valid_start:] = adx_sub
    return adx


def compute_kaufman_er(closes: np.ndarray, window: int = 10) -> np.ndarray:
    """Kaufman Efficiency Ratio ER_t = |C_t - C_{t-n}| / sum(|C_i - C_{i-1}|)."""
    n = closes.size
    er = np.full(n, np.nan, dtype=float)
    if n <= window:
        return er
    diffs = np.abs(np.diff(closes))
    for i in range(window, n):
        net = abs(float(closes[i]) - float(closes[i - window]))
        vol = float(np.sum(diffs[i - window:i]))
        er[i] = net / vol if vol > 0.0 else 0.0
    return er


def _detect_rsi_divergence(highs: np.ndarray, lows: np.ndarray, rsi: np.ndarray, lookback: int = 30) -> bool:
    """Detect bearish (higher high + lower RSI) or bullish (lower low + higher RSI)
    divergence between the last 2 local pivots within lookback.
    """
    n = highs.size
    start = max(1, n - lookback)
    if n - start < 6:
        return False

    high_pivots = [
        i for i in range(start, n - 1)
        if highs[i] > highs[i - 1] and highs[i] >= highs[i + 1] and np.isfinite(rsi[i])
    ]
    if len(high_pivots) >= 2:
        p1, p2 = high_pivots[-2], high_pivots[-1]
        if highs[p2] > highs[p1] and rsi[p2] < rsi[p1]:
            return True

    low_pivots = [
        i for i in range(start, n - 1)
        if lows[i] < lows[i - 1] and lows[i] <= lows[i + 1] and np.isfinite(rsi[i])
    ]
    if len(low_pivots) >= 2:
        p1, p2 = low_pivots[-2], low_pivots[-1]
        if lows[p2] < lows[p1] and rsi[p2] > rsi[p1]:
            return True

    return False


def _evaluate_index(
    i: int,
    highs: np.ndarray,
    lows: np.ndarray,
    closes: np.ndarray,
    rsi: np.ndarray,
    hist: np.ndarray,
    adx: np.ndarray,
    er: np.ndarray,
    ema20: np.ndarray,
    atr14: np.ndarray,
) -> dict:
    """Evaluate all 6 Fôlego signals at closed candle index i."""
    rsi_val = float(rsi[i]) if np.isfinite(rsi[i]) else 50.0
    sig_rsi = rsi_val > 70.0 or rsi_val < 30.0
    sig_div = _detect_rsi_divergence(highs[: i + 1], lows[: i + 1], rsi[: i + 1])

    # MACD shrinking for 2+ consecutive candles in trend direction
    sig_macd = False
    if i >= 2 and np.all(np.isfinite(hist[i - 2: i + 1])):
        h0, h1, h2 = float(hist[i - 2]), float(hist[i - 1]), float(hist[i])
        if h0 > 0 and h1 > 0 and h2 > 0 and h2 < h1 < h0:
            sig_macd = True
        elif h0 < 0 and h1 < 0 and h2 < 0 and abs(h2) < abs(h1) < abs(h0):
            sig_macd = True

    sig_adx = False
    if i >= 1 and np.isfinite(adx[i - 1]) and np.isfinite(adx[i]):
        sig_adx = float(adx[i - 1]) > 25.0 and float(adx[i]) < float(adx[i - 1])

    sig_er = False
    if np.isfinite(er[i]):
        if float(er[i]) < 0.30 and np.isfinite(adx[i]) and float(adx[i]) > 20.0:
            sig_er = True
        elif i >= 3 and np.all(np.isfinite(er[i - 3: i + 1])):
            if er[i] < er[i - 1] < er[i - 2] < er[i - 3]:
                sig_er = True

    sig_estic = False
    if np.isfinite(ema20[i]) and np.isfinite(atr14[i]) and float(atr14[i]) > 0:
        estic_val = abs(float(closes[i]) - float(ema20[i])) / float(atr14[i])
        sig_estic = estic_val >= 2.0

    badges = {
        "DIV": sig_div,
        "RSI": sig_rsi,
        "MACD": sig_macd,
        "ADX": sig_adx,
        "ER": sig_er,
        "ESTIC": sig_estic,
    }
    active_count = sum(1 for v in badges.values() if v)
    if active_count <= 1:
        status = "com fôlego"
    elif active_count == 2:
        status = "perdendo fôlego"
    else:
        status = "cansado"

    return {
        "rsi": round(rsi_val, 1),
        "badges": badges,
        "active_count": active_count,
        "status": status,
    }


def _candles_since_last_pivot(closes: np.ndarray, ema20: np.ndarray) -> int:
    """Count closed candles since the last confirmed EMA20 trend-direction pivot."""
    n = closes.size
    if n <= 1:
        return int(n)
    cur_up = bool(closes[-1] >= ema20[-1]) if np.isfinite(ema20[-1]) else True
    count = 1
    for i in range(n - 2, -1, -1):
        if not np.isfinite(ema20[i]):
            break
        up_i = bool(closes[i] >= ema20[i])
        if up_i != cur_up:
            break
        count += 1
    return min(count, max(1, n - 1))


def analyze_timeframe(candles: Sequence[dict], timeframe: str) -> dict:
    """Analyze closed OHLC candles for a single timeframe (5m, 15m, 1h, 4h).

    Each candle dict must have keys: 'o', 'h', 'l', 'c' (closed candles only).
    """
    n = len(candles)
    if n < 30:
        return {
            "timeframe": timeframe,
            "candles": n,
            "status": "com fôlego",
            "phrase": "Amostra insuficiente para exaustão",
            "rsi": 50.0,
            "badges": {"DIV": False, "RSI": False, "MACD": False, "ADX": False, "ER": False, "ESTIC": False},
            "active_count": 0,
            "new_extreme_6c_pct": 50.0,
        }

    highs = np.array([float(c["h"]) for c in candles], dtype=float)
    lows = np.array([float(c["l"]) for c in candles], dtype=float)
    closes = np.array([float(c["c"]) for c in candles], dtype=float)

    rsi = compute_rsi(closes, 14)
    _, _, hist = compute_macd(closes, 12, 26, 9)
    adx = compute_adx(highs, lows, closes, 14)
    er = compute_kaufman_er(closes, 10)
    ema20 = compute_ema(closes, 20)
    atr14 = compute_atr(highs, lows, closes, 14)

    curr = _evaluate_index(n - 1, highs, lows, closes, rsi, hist, adx, er, ema20, atr14)
    leg_candles = _candles_since_last_pivot(closes, ema20)

    # Empirical probability over last 60 closed candles of making a new high/low in next 6 candles
    # given a similar Fôlego state
    eval_end = n - 6
    eval_start = max(26, eval_end - 60)
    matches = 0
    hits = 0
    uptrend = closes[-1] >= ema20[-1] if np.isfinite(ema20[-1]) else True
    for idx in range(eval_start, eval_end):
        st = _evaluate_index(idx, highs, lows, closes, rsi, hist, adx, er, ema20, atr14)
        if st["status"] == curr["status"]:
            matches += 1
            hist_up = closes[idx] >= ema20[idx] if np.isfinite(ema20[idx]) else uptrend
            if hist_up:
                if float(np.max(highs[idx + 1: idx + 7])) > float(highs[idx]):
                    hits += 1
            else:
                if float(np.min(lows[idx + 1: idx + 7])) < float(lows[idx]):
                    hits += 1

    prob_6c = round((hits / matches) * 100.0, 1) if matches > 0 else 50.0

    direction = "alta" if uptrend else "baixa"
    if curr["status"] == "com fôlego":
        phrase = f"Tendência de {direction} com fôlego preservado"
    elif curr["status"] == "perdendo fôlego":
        phrase = f"Movimento de {direction} perdendo fôlego"
    else:
        phrase = f"Exaustão avançada na perna de {direction}"

    return {
        "timeframe": timeframe,
        "candles": leg_candles,
        "status": curr["status"],
        "phrase": phrase,
        "rsi": curr["rsi"],
        "badges": curr["badges"],
        "active_count": curr["active_count"],
        "new_extreme_6c_pct": prob_6c,
    }


def analyze_all_timeframes(candles_by_tf: dict[str, Sequence[dict]]) -> list[dict]:
    """Compute Fôlego rows in canonical order: 5m, 15m, 1h, 4h."""
    order = ("5m", "15m", "1h", "4h")
    return [analyze_timeframe(candles_by_tf.get(tf, []), tf) for tf in order]
