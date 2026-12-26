"""Hybrid Schwab Streamer + REST Cold-Layer Worker & Demo Simulator.

Runs schwabdev.Stream in an isolated background thread so FastAPI's main event
loop is never blocked.

Architecture:
- Hot Layer (LEVELONE_OPTIONS via WebSocket):
  - Caps simultaneous subscriptions at MAX_STREAM_CONTRACTS (480, within 450-500).
  - Filters ATM +- N strikes on 0DTE, 1DTE, and nearest weekly.
  - Dynamically re-subscribes (UNSUBS + ADD) when |S_now - S_anchor| > 0.25 * sigma_day
    with a minimum 10s cooldown to prevent thrashing.
- Cold Layer (GET /marketdata/v1/chains via REST):
  - Polls every 120-300s covering up to 14-30 DTE and distant wings.
  - Atomically merges WS live quote/IV/volume updates over the REST snapshot.
- Equities & Macro (LEVELONE_EQUITIES):
  - Subscribes 29 NDX stocks, $VIX, and macro proxies (UUP, SHY, IEF, FXY).
- Automatic Fallback & Demo Mode:
  - Exponential backoff on WS disconnect, degrading gracefully to REST.
  - Full deterministic + jittered synthetic market simulator when GEXLAB_DEMO=1
    or when Schwab keys/tokens are unavailable.
"""
from __future__ import annotations

import copy
import logging
import math
import threading
import time
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo

import numpy as np

from gexlab import config, service
from gexlab.analytics.breadth import load_ndx_config
from gexlab.core.greeks import (
    compute_expected_move,
    compute_exposures,
    compute_max_pain,
    compute_whatif_matrix,
    find_gamma_flips,
    nearest_gamma_flip,
)
from gexlab.engine import bsm
from gexlab.sources import schwab

log = logging.getLogger("gexlab.schwab_stream")
BRT = ZoneInfo("America/Sao_Paulo")

MAX_STREAM_CONTRACTS = 480
RESUBSCRIBE_COOLDOWN_S = 10.0
COLD_POLL_INTERVAL_S = 180.0
RESUBSCRIBE_SIGMA_FRAC = 0.25


@dataclass
class StreamStatus:
    mode: str = "demo"               # "ws_live" | "rest_fallback" | "demo"
    ws_connected: bool = False
    subscribed_options: int = 0
    subscribed_equities: int = 0
    last_ws_msg_ts: str | None = None
    last_rest_poll_ts: str | None = None
    backoff_s: float = 0.0
    error: str | None = None


@dataclass
class OptionRecord:
    symbol: str
    expiry: date
    dte: int
    strike: float
    is_call: bool
    oi: float
    volume: float
    iv: float
    bid: float
    ask: float
    last: float
    settlement: str = "PM"
    valid: bool = True
    delta_volume: float = 0.0
    prev_volume: float = 0.0
    prev_price: float | None = None


class HybridMarketState:
    """Thread-safe in-memory state merging REST cold chain + WS hot ticks + equities."""

    def __init__(self, demo: bool | None = None) -> None:
        self._lock = threading.Lock()
        self.cfg = load_ndx_config()
        self.status = StreamStatus()
        self.active_ticker: str = "NDX"
        self.anchor_spot: float | None = None
        self.last_resub_ts: float = 0.0
        self.subscribed_symbols: list[str] = []

        self.chains: dict[str, dict[str, OptionRecord]] = {}
        self.spots: dict[str, float] = {}
        self.session_open: dict[str, float] = {}
        self.prev_close: dict[str, float] = {}
        self.overnight_hi_lo: dict[str, tuple[float, float]] = {}
        self.equities_day: dict[str, float] = {}
        self.equities_15m: dict[str, float] = {}
        self.macro_history: dict[str, list[dict]] = {}
        self.candles_m1: dict[str, list[dict]] = {}
        self.candles_h1: dict[str, list[dict]] = {}
        self.sector_history: list[dict] = []
        self.spot_sources: dict[str, str] = {}
        self.iv_30d: dict[str, float] = {}
        self.iv_history: dict[str, list[dict]] = {}
        self._iv_30d_ts: dict[str, float] = {}
        self._etf_macro_anchor: dict[str, tuple[float, float]] = {}
        self._eq_15m_anchor: dict[str, tuple[float, float]] = {}
        self._wall_anchor: dict[str, tuple[float, float]] = {}
        self._last_cum_vol: dict[str, float] = {}
        self._daily_level_lock: dict[tuple[str, str, str], dict[str, float | None]] = {}
        self.equities_15m_real: bool = False

        use_demo = config.is_demo() if demo is None else demo
        if use_demo:
            self._init_demo_universe()

    def _init_demo_universe(self) -> None:
        self.spots.update({
            "NDX": 21240.0, "NQ": 21315.0, "QQQ": 518.0,
            "SPX": 5980.0, "ES": 6002.0, "SPY": 596.5,
            "GLD": 244.5, "SLV": 28.2, "IBIT": 54.8,
        })
        self.session_open.update({
            "NDX": 21180.0, "NQ": 21255.0, "QQQ": 516.5, "SPX": 5965.0, "SPY": 595.0,
            "GLD": 243.8, "SLV": 28.0, "IBIT": 54.2,
        })
        self.prev_close.update({
            "NDX": 21145.0, "NQ": 21220.0, "QQQ": 515.6, "SPX": 5955.0, "SPY": 594.0,
            "GLD": 243.2, "SLV": 27.9, "IBIT": 53.9,
        })
        self.overnight_hi_lo.update({
            "NDX": (21265.0, 21120.0), "NQ": (21340.0, 21195.0), "QQQ": (518.6, 515.1),
            "SPX": (5992.0, 5948.0), "SPY": (597.8, 593.2),
            "GLD": (245.1, 242.9), "SLV": (28.5, 27.7), "IBIT": (55.4, 53.5),
        })
        now_demo = datetime.now(timezone.utc)
        for tk_i, base_iv in (("NDX", 0.180), ("QQQ", 0.180), ("SPX", 0.142), ("SPY", 0.142), ("GLD", 0.165), ("SLV", 0.285), ("IBIT", 0.520)):
            self.iv_30d[tk_i] = base_iv
            pts = []
            for d_ago in range(29, -1, -1):
                # Smooth realistic term decay matching 30-day trend into live ATM IV
                v = base_iv * (1.0 + 0.45 * (d_ago / 29.0) * (0.85 + 0.15 * math.sin(d_ago * 0.6)))
                pts.append({
                    "ts": (now_demo - timedelta(days=d_ago)).date().isoformat(),
                    "iv_30d_pct": round(v * 100.0, 2),
                })
            self.iv_history[tk_i] = pts
        rng = np.random.default_rng(20261224)
        for sector_tickers in self.cfg["sectors"].values():
            for t in sector_tickers:
                r_day = float(rng.normal(0.0045, 0.012))
                r_15m = float(rng.normal(0.0008, 0.003))
                self.equities_day[t] = r_day
                self.equities_15m[t] = r_15m

        now = datetime.now(timezone.utc).replace(second=0, microsecond=0)
        # Generate 5 days (1440 x 5m points) of macro history for multi-day covariance/beta
        macro_bases = {
            "DXY": 106.4,
            "US02": 4.28,
            "US10": 4.46,
            "USDJPY": 154.2,
            "VIX": 16.4,
            "SPX": 5980.0,
        }
        for key, base in macro_bases.items():
            pts = []
            val = base
            vol = base * 0.0012 if key != "VIX" else 0.18
            for i in range(1440):
                ts = (now - timedelta(minutes=5 * (1439 - i))).isoformat()
                val = max(val + float(rng.normal(0, vol)), 0.1)
                pts.append({"ts": ts, "value": round(val, 4)})
            self.macro_history[key] = pts

        # Generate 7440 M1 candles (~5.1 days = 124h) so 1h (124) & 4h (31) have >= 30 closed bars
        n_m1 = 7440
        for tk in ("NDX", "QQQ", "SPX", "SPY", "GLD", "SLV", "IBIT"):
            base_px = self.session_open.get(tk, 21180.0)
            bars = []
            px = base_px
            step_vol = base_px * 0.00045
            for i in range(n_m1):
                ts_dt = now - timedelta(minutes=n_m1 - 1 - i)
                o = px
                c = max(o + float(rng.normal(0.005 * step_vol, step_vol)), 1.0)
                h = max(o, c) + abs(float(rng.normal(0, step_vol * 0.5)))
                l = min(o, c) - abs(float(rng.normal(0, step_vol * 0.5)))
                u_shape = 1.0 + 1.4 * (((i % 390) / 390.0 - 0.5) ** 2)
                vol = int(max(100, rng.integers(800, 3200) * u_shape))
                bars.append({
                    "time": int(ts_dt.timestamp()),
                    "o": round(o, 2),
                    "h": round(h, 2),
                    "l": round(l, 2),
                    "c": round(c, 2),
                    "v": vol,
                })
                px = c
            self.candles_m1[tk] = bars
            self.spots[tk] = round(px, 2)
            if tk == "NDX":
                self.spots["NQ"] = round(px + 75.0, 2)
            elif tk == "SPX":
                self.spots["ES"] = round(px + 22.0, 2)
                # Sync macro_history["SPX"] with up to 1440 5m points (~5 days) from SPX M1 bars
                self.macro_history["SPX"] = [
                    {
                        "ts": datetime.fromtimestamp(b["time"], tz=timezone.utc).isoformat(),
                        "value": b["c"],
                    }
                    for b in bars[::5][-1440:]
                ]

        # Build initial chains for all primary + secondary demo tickers
        for tk in ("NDX", "QQQ", "SPX", "SPY", "GLD", "SLV", "IBIT"):
            self.chains[tk] = self._build_synthetic_chain(tk)
            self.spot_sources[tk] = "demo"
        self.spot_sources["NQ"] = "demo"
        self.spot_sources["ES"] = "demo"
        self.equities_15m_real = True
        self.sector_history = []
        base_semis = 0.0
        base_mega = 0.0
        if self.cfg.get("sectors", {}).get("Semis"):
            sw = self.cfg["sectors"]["Semis"]
            base_semis = sum(w * self.equities_day.get(t, 0.0) for t, w in sw.items()) / max(sum(sw.values()), 1e-6) * 100.0
        megas = self.cfg.get("megacaps", [])
        if megas:
            base_mega = (sum(self.equities_day.get(t, 0.0) for t in megas) / len(megas)) * 100.0
        ndx_d = ((self.spots.get("NDX", 21240.0) / max(self.prev_close.get("NDX", 21145.0), 1e-6)) - 1.0) * 100.0
        s_spread = base_semis - ndx_d
        m_spread = base_mega - ndx_d
        for idx_s in range(29, 0, -1):
            t_pt = (now - timedelta(minutes=idx_s)).isoformat()
            frac = (30 - idx_s) / 30.0
            self.sector_history.append({
                "ts": t_pt,
                "sectors": {},
                "semis_vs_nq": round(s_spread * frac + float(rng.normal(0, 0.04)), 3),
                "megacaps_vs_nq": round(m_spread * frac + float(rng.normal(0, 0.03)), 3),
            })
        self._record_sector_snapshot_locked(now.isoformat())

    def _build_synthetic_chain(self, ticker: str) -> dict[str, OptionRecord]:
        from gexlab.engine.calendar import ny_today
        spot = self.spots.get(ticker, 21200.0)
        today = ny_today(datetime.now(timezone.utc))
        expiries = [today, today + timedelta(days=1), today + timedelta(days=7), today + timedelta(days=14)]
        step = (
            50.0 if ticker == "NDX"
            else (25.0 if ticker == "SPX" else (2.0 if ticker == "GLD" else (1.0 if ticker in ("QQQ", "SPY") else 0.5)))
        )
        center = round(spot / step) * step
        strikes = [center + i * step for i in range(-22, 23)]
        rng = np.random.default_rng(abs(hash(ticker)) % (2**31))

        out: dict[str, OptionRecord] = {}
        for exp in expiries:
            dte = max((exp - today).days, 0)
            T = max(dte / 365.0, 0.25 / 365.0)
            for k in strikes:
                dist = abs(k - spot) / spot
                iv_base = 0.19 if ticker in ("NDX", "QQQ", "SPX", "SPY") else 0.24
                iv = iv_base + 0.35 * dist + (0.02 if k < spot else 0.0)
                for is_call in (True, False):
                    cp = "C" if is_call else "P"
                    sym = f"{ticker}{exp.strftime('%y%m%d')}{cp}{int(round(k * 1000)):08d}"
                    px = bsm.option_price(spot, k, T, 0.0418, iv, "call" if is_call else "put")
                    # Place heavy call OI above spot and heavy put OI below spot
                    if is_call and k >= spot:
                        oi = float(rng.integers(400, 3800)) * math.exp(-8.0 * dist)
                        if abs(k - (center + 5 * step)) < 1e-6:
                            oi *= 2.4
                    elif (not is_call) and k <= spot:
                        oi = float(rng.integers(400, 4200)) * math.exp(-8.0 * dist)
                        if abs(k - (center - 5 * step)) < 1e-6:
                            oi *= 2.5
                    else:
                        oi = float(rng.integers(50, 600)) * math.exp(-10.0 * dist)
                    vol = float(int(oi * rng.uniform(0.1, 0.6)))
                    out[sym] = OptionRecord(
                        symbol=sym,
                        expiry=exp,
                        dte=dte,
                        strike=float(k),
                        is_call=is_call,
                        oi=round(oi, 0),
                        volume=vol,
                        iv=round(iv, 4),
                        bid=round(max(px * 0.98, 0.05), 2),
                        ask=round(max(px * 1.02, 0.10), 2),
                        last=round(max(px, 0.05), 2),
                    )
        return out

    def select_hot_contracts(self, ticker: str, spot: float, max_contracts: int = MAX_STREAM_CONTRACTS) -> list[str]:
        """Select up to max_contracts ATM +- N strikes from 0DTE, 1DTE, and nearest weekly."""
        with self._lock:
            chain = self.chains.get(ticker.upper(), {})
            short_exps = [rec for rec in chain.values() if rec.dte <= 7]
            short_exps.sort(key=lambda r: (r.dte, abs(r.strike - spot), r.strike))
            return [r.symbol for r in short_exps[:max_contracts]]

    def should_resubscribe(self, current_spot: float, sigma_day: float, now_ts: float | None = None) -> bool:
        """Return True when |S_now - S_anchor| > 0.25 * sigma_day and cooldown >= 10s."""
        now_ts = time.time() if now_ts is None else now_ts
        with self._lock:
            if self.anchor_spot is None or sigma_day <= 0:
                return True
            if now_ts - self.last_resub_ts < RESUBSCRIBE_COOLDOWN_S:
                return False
            return abs(current_spot - self.anchor_spot) > RESUBSCRIBE_SIGMA_FRAC * sigma_day

    def get_wall_spot(self, ticker: str, spot: float, strike_step: float = 1.0, now_ts: float | None = None) -> float:
        """Hysteresis-latched spot for Call/Put Wall fences so penny wiggles across a strike never flip walls every second."""
        now_t = time.time() if now_ts is None else now_ts
        tk_u = ticker.upper()
        with self._lock:
            anc = self._wall_anchor.get(tk_u)
            if anc is None:
                self._wall_anchor[tk_u] = (spot, now_t)
                return spot
            prev_s, prev_t = anc
            thresh = max(strike_step * 0.75, spot * 0.002)
            if abs(spot - prev_s) >= thresh and (now_t - prev_t) >= 60.0:
                self._wall_anchor[tk_u] = (spot, now_t)
                return spot
            return prev_s

    def clear_daily_lock(self, ticker: str | None = None) -> None:
        with self._lock:
            if ticker is None:
                self._daily_level_lock.clear()
                self._wall_anchor.clear()
            else:
                tk_u = ticker.upper()
                for k in [k for k in self._daily_level_lock if k[1] == tk_u]:
                    self._daily_level_lock.pop(k, None)
                self._wall_anchor.pop(tk_u, None)

    def stabilize_daily_levels(
        self,
        ticker: str,
        positions: str,
        ny_day_str: str,
        spot: float,
        strike_step: float,
        exp0,
        exp14,
        raw_flip: float | None,
        now_ts: float | None = None,
        allow_lock: bool = True,
    ) -> dict[str, float | None]:
        """Lock daily Gamma levels (Call/Put Walls 0DTE/14d and Gamma Flip) and only change on relevant events."""
        if not allow_lock:
            return {
                "cw_0dte": exp0.call_wall,
                "pw_0dte": exp0.put_wall,
                "cw_14d": exp14.call_wall,
                "pw_14d": exp14.put_wall,
                "gamma_flip": raw_flip,
            }
        now_t = time.time() if now_ts is None else now_ts
        key = (ny_day_str, ticker.upper(), positions)
        brk_buf = max(strike_step * 0.75, spot * 0.0025)
        flip_buf = max(strike_step * 0.50, spot * 0.0020)

        def _pin_strength(exp, strike: float | None, side: str) -> float:
            if exp is None or strike is None or exp.strikes.size == 0:
                return 0.0
            arr = exp.pin_call_gex if side == "call" else exp.pin_put_gex
            if arr is None or arr.size != exp.strikes.size:
                arr = exp.call_gex if side == "call" else exp.put_gex
            diffs = np.abs(exp.strikes - strike)
            idx = int(np.argmin(diffs))
            return float(abs(arr[idx])) if diffs[idx] <= max(strike_step * 0.25, 0.05) else 0.0

        with self._lock:
            cur = self._daily_level_lock.get(key)
            if cur is None:
                cur = {
                    "cw_0dte": exp0.call_wall,
                    "pw_0dte": exp0.put_wall,
                    "cw_14d": exp14.call_wall,
                    "pw_14d": exp14.put_wall,
                    "gamma_flip": raw_flip,
                    "cw_0dte_ts": now_t,
                    "pw_0dte_ts": now_t,
                    "cw_14d_ts": now_t,
                    "pw_14d_ts": now_t,
                    "flip_ts": now_t,
                }
                self._daily_level_lock[key] = cur
                return {k: cur[k] for k in ("cw_0dte", "pw_0dte", "cw_14d", "pw_14d", "gamma_flip")}

            for name, exp, side in (
                ("cw_0dte", exp0, "call"),
                ("pw_0dte", exp0, "put"),
                ("cw_14d", exp14, "call"),
                ("pw_14d", exp14, "put"),
            ):
                cand = exp.call_wall if side == "call" else exp.put_wall
                locked = cur[name]
                if locked is None and cand is not None:
                    cur[name] = cand
                    cur[f"{name}_ts"] = now_t
                    continue
                if cand is None or locked is None or abs(cand - locked) < 1e-6:
                    continue
                last_t = float(cur.get(f"{name}_ts", now_t) or now_t)
                broke = (spot > locked + brk_buf) if side == "call" else (spot < locked - brk_buf)
                locked_str = _pin_strength(exp, locked, side)
                cand_str = _pin_strength(exp, cand, side)
                side_ok = (cand >= spot) if side == "call" else (cand <= spot)
                dominant = (now_t - last_t) >= 300.0 and side_ok and (locked_str <= 0.0 or cand_str >= 1.35 * locked_str)
                if (broke or dominant) and side_ok:
                    cur[name] = cand
                    cur[f"{name}_ts"] = now_t

            locked_flip = cur["gamma_flip"]
            if locked_flip is None and raw_flip is not None:
                cur["gamma_flip"] = raw_flip
                cur["flip_ts"] = now_t
            elif locked_flip is not None and raw_flip is not None:
                if abs(raw_flip - locked_flip) >= flip_buf and (now_t - float(cur.get("flip_ts", now_t) or now_t)) >= 300.0:
                    cur["gamma_flip"] = raw_flip
                    cur["flip_ts"] = now_t

            return {k: cur[k] for k in ("cw_0dte", "pw_0dte", "cw_14d", "pw_14d", "gamma_flip")}

    def sync_from_chain(self, chain) -> None:
        """Bridge a gexlab.models.Chain (from Live map / service.cached_chain) into HybridMarketState."""
        from gexlab.engine.calendar import ny_today
        tk = chain.ticker.upper()
        today = ny_today(datetime.now(timezone.utc))
        recs = [
            OptionRecord(
                symbol=c.symbol,
                expiry=c.expiry,
                dte=max((c.expiry - today).days, 0),
                strike=float(c.strike),
                is_call=(c.type == "call"),
                oi=float(c.oi or 0.0),
                volume=float(c.volume or 0.0),
                iv=float(c.iv or 0.0),
                bid=float(c.bid or 0.0),
                ask=float(c.ask or 0.0),
                last=float(c.bid or 0.0),
                settlement=c.settlement or "PM",
                valid=bool(c.valid and c.iv is not None and c.iv > 0),
            )
            for c in chain.contracts
        ]
        self.merge_rest_chain(tk, recs)
        with self._lock:
            px = float(chain.spot.price)
            if px > 0:
                bars = self.candles_m1.get(tk)
                if config.is_demo() and bars:
                    prev_c = float(bars[-1]["c"])
                    if prev_c > 0 and abs(px - prev_c) / prev_c > 0.015:
                        ratio = px / prev_c
                        for b in bars:
                            b["o"] = round(b["o"] * ratio, 2)
                            b["h"] = round(b["h"] * ratio, 2)
                            b["l"] = round(b["l"] * ratio, 2)
                            b["c"] = round(b["c"] * ratio, 2)
                        if tk in self.session_open:
                            self.session_open[tk] = round(self.session_open[tk] * ratio, 2)
                        if tk in self.prev_close:
                            self.prev_close[tk] = round(self.prev_close[tk] * ratio, 2)
                        if tk in self.overnight_hi_lo:
                            hi_o, lo_o = self.overnight_hi_lo[tk]
                            self.overnight_hi_lo[tk] = (round(hi_o * ratio, 2), round(lo_o * ratio, 2))
                self.spots[tk] = px
                self._upsert_m1_tick(tk, px)

    def merge_rest_chain(self, ticker: str, records: list[OptionRecord]) -> None:
        """Cold-layer REST merge without wiping out fresher WS quote fields."""
        tk = ticker.upper()
        with self._lock:
            existing = self.chains.setdefault(tk, {})
            fresh_syms = {rec.symbol for rec in records}
            for sym in list(existing.keys()):
                if sym not in fresh_syms:
                    existing.pop(sym, None)
            for rec in records:
                prev = existing.get(rec.symbol)
                if prev is not None and self.status.ws_connected and rec.symbol in self.subscribed_symbols:
                    # Keep hot WS bid/ask/last/iv/volume, refresh OI & validity from REST
                    prev.oi = rec.oi
                    prev.settlement = rec.settlement
                    prev.valid = rec.valid
                else:
                    if prev is not None:
                        rec.delta_volume = prev.delta_volume
                        rec.prev_volume = prev.prev_volume if prev.prev_volume > 0 else float(rec.volume)
                    existing[rec.symbol] = rec
            self.status.last_rest_poll_ts = datetime.now(timezone.utc).isoformat()

    def apply_ws_option_tick(self, symbol: str, bid: float | None, ask: float | None,
                             last: float | None, iv: float | None, volume: float | None) -> None:
        """Hot-layer WS update with Lee-Ready delta volume inference."""
        from gexlab.core.greeks import lee_ready_sign

        with self._lock:
            for chain in self.chains.values():
                rec = chain.get(symbol)
                if rec is None:
                    continue
                if bid is not None and bid > 0:
                    rec.bid = float(bid)
                if ask is not None and ask > 0:
                    rec.ask = float(ask)
                if last is not None and last > 0:
                    rec.last = float(last)
                if iv is not None and iv > 0:
                    rec.iv = float(iv) if iv < 3.0 else float(iv) / 100.0
                if volume is not None and volume >= rec.prev_volume:
                    if rec.prev_volume == 0.0 and rec.volume > 0.0:
                        rec.prev_volume = float(rec.volume)
                    dv = volume - rec.prev_volume
                    if dv > 0 and rec.bid > 0 and rec.ask > 0 and rec.prev_volume > 0.0:
                        sgn = lee_ready_sign(rec.last, rec.bid, rec.ask, rec.prev_price)
                        rec.delta_volume += sgn * dv
                    rec.prev_volume = float(volume)
                    rec.volume = float(volume)
                rec.prev_price = rec.last
                self.status.last_ws_msg_ts = datetime.now(timezone.utc).isoformat()
                break

    def step_demo_tick(self) -> None:
        """Advance synthetic market state slightly for live Demo Mode."""
        rng = np.random.default_rng()
        now_utc = datetime.now(timezone.utc)
        bar_ts = int(now_utc.replace(second=0, microsecond=0).timestamp())
        with self._lock:
            for tk in ("NDX", "QQQ", "SPX", "SPY", "GLD", "SLV", "IBIT"):
                bars = self.candles_m1.get(tk)
                if not bars:
                    continue
                last_bar = bars[-1]
                step = last_bar["c"] * 0.00035
                new_c = round(max(last_bar["c"] + float(rng.normal(0, step)), 1.0), 2)
                if bar_ts > last_bar["time"]:
                    bars.append({
                        "time": bar_ts,
                        "o": last_bar["c"],
                        "h": max(last_bar["c"], new_c),
                        "l": min(last_bar["c"], new_c),
                        "c": new_c,
                        "v": int(rng.integers(900, 2800)),
                    })
                    if len(bars) > 4500:
                        del bars[0]
                else:
                    last_bar["c"] = new_c
                    last_bar["h"] = max(last_bar["h"], new_c)
                    last_bar["l"] = min(last_bar["l"], new_c)
                    last_bar["v"] = int(last_bar.get("v", 1000)) + int(rng.integers(20, 180))
                self.spots[tk] = new_c
            self.spots["NQ"] = round(self.spots["NDX"] + 75.0, 2)
            self.spots["ES"] = round(self.spots["SPX"] + 22.0, 2)
            for key, pts in self.macro_history.items():
                if not pts:
                    continue
                last_v = pts[-1]["value"]
                vol = last_v * 0.0005 if key != "VIX" else 0.05
                nxt = round(max(last_v + float(rng.normal(0, vol)), 0.1), 4)
                pts.append({"ts": now_utc.isoformat(), "value": nxt})
                if len(pts) > 360:
                    del pts[0]
            for t in list(self.equities_day):
                self.equities_day[t] = float(np.clip(self.equities_day[t] + rng.normal(0, 0.0004), -0.06, 0.06))
                self.equities_15m[t] = float(np.clip(self.equities_15m[t] + rng.normal(0, 0.0002), -0.02, 0.02))
            self._record_sector_snapshot_locked(now_utc.isoformat())

    def _record_sector_snapshot_locked(self, now_iso: str | None = None) -> None:
        """Record a real timestamped sector-return & rotation-vs-NQ snapshot (caller holds _lock)."""
        if not self.equities_day:
            return
        iso = now_iso or datetime.now(timezone.utc).isoformat()
        sectors_cfg = self.cfg.get("sectors") or {}
        vals: dict[str, float] = {}
        for s_name, weights in sectors_cfg.items():
            w_sum = sum(weights.values())
            if w_sum > 0:
                r_day = sum(w * float(self.equities_day.get(t, 0.0)) for t, w in weights.items()) / w_sum
                vals[s_name] = round(r_day * 100.0, 3)

        ndx_s = float(self.spots.get("NDX", 0.0))
        ndx_p = float(self.prev_close.get("NDX", 0.0))
        if ndx_p <= 0:
            ndx_s = float(self.spots.get("QQQ", 0.0))
            ndx_p = float(self.prev_close.get("QQQ", 0.0))
        ndx_day_pct = ((ndx_s / ndx_p) - 1.0) * 100.0 if (ndx_s > 0 and ndx_p > 0) else 0.0

        semis_day_pct = vals.get("Semis", 0.0)
        megas = self.cfg.get("megacaps") or []
        mega_day_pct = (
            (sum(float(self.equities_day.get(t, 0.0)) for t in megas) / len(megas)) * 100.0
            if megas
            else 0.0
        )

        pt = {
            "ts": iso,
            "sectors": vals,
            "semis_vs_nq": round(semis_day_pct - ndx_day_pct, 3),
            "megacaps_vs_nq": round(mega_day_pct - ndx_day_pct, 3),
        }
        min_pfx = iso[:16]
        if self.sector_history and str(self.sector_history[-1].get("ts", ""))[:16] == min_pfx:
            self.sector_history[-1] = pt
        else:
            self.sector_history.append(pt)
            if len(self.sector_history) > 390:
                del self.sector_history[0]

    def _upsert_m1_tick(
        self,
        tk_key: str,
        px: float,
        vol: float | None = None,
        cum_vol: float | None = None,
    ) -> None:
        """Update or open the current minute bar in candles_m1 (caller holds _lock)."""
        now_utc = datetime.now(timezone.utc)
        bar_ts = int(now_utc.replace(second=0, microsecond=0).timestamp())
        delta_v: int | None = None
        if cum_vol is not None and float(cum_vol) >= 0:
            cv = float(cum_vol)
            prev_cv = self._last_cum_vol.get(tk_key)
            if prev_cv is not None and cv >= prev_cv:
                delta_v = int(cv - prev_cv)
            self._last_cum_vol[tk_key] = cv
        elif vol is not None and float(vol) > 0:
            delta_v = int(float(vol))

        bars = self.candles_m1.setdefault(tk_key, [])
        if bars and bars[-1]["time"] == bar_ts:
            b = bars[-1]
            b["c"] = round(px, 2)
            b["h"] = round(max(b["h"], px), 2)
            b["l"] = round(min(b["l"], px), 2)
            if delta_v is not None and delta_v > 0:
                b["v"] = max(int(b.get("v", 1)), 0) + delta_v
        elif not bars or bar_ts > bars[-1]["time"]:
            prev_bar = bars[-1] if bars else None
            open_px = prev_bar["c"] if (prev_bar is not None and (bar_ts - prev_bar["time"]) <= 120) else px
            bars.append({
                "time": bar_ts,
                "o": round(open_px, 2),
                "h": round(max(open_px, px), 2),
                "l": round(min(open_px, px), 2),
                "c": round(px, 2),
                "v": max(delta_v or 1, 1),
            })
            if len(bars) > 4500:
                del bars[0]

    def apply_ws_equity_tick(
        self,
        key: str,
        last_px: float | None,
        bid: float | None = None,
        ask: float | None = None,
        net_pct: float | None = None,
        volume: float | None = None,
        stamp_ws: bool = True,
    ) -> None:
        """Apply a real-time equity/index/ETF tick to spots, M1 candles, breadth, and macro series."""
        px: float | None = None
        if last_px is not None and float(last_px) > 0:
            px = float(last_px)
        elif bid is not None and ask is not None and float(bid) > 0 and float(ask) > 0:
            px = 0.5 * (float(bid) + float(ask))

        now_ts = time.time()
        now_iso = datetime.now(timezone.utc).isoformat()
        src_tag = "schwab_ws" if stamp_ws else "schwab_rest"
        sym_to_tk = {
            "$NDX": "NDX",
            "$SPX": "SPX",
            "QQQ": "QQQ",
            "SPY": "SPY",
            "GLD": "GLD",
            "SLV": "SLV",
            "IBIT": "IBIT",
        }
        etf_macro_map = {
            "UUP": ("DXY", "direct", 0.0),
            "SHY": ("US02", "duration", 1.9),
            "IEF": ("US10", "duration", 7.5),
            "FXY": ("USDJPY", "reciprocal", 0.0),
            "/DX": ("DXY", "direct", 0.0),
            "/ZT": ("US02", "duration", 1.9),
            "/ZN": ("US10", "duration", 6.5),
        }

        with self._lock:
            eq_set = {t for s in self.cfg["sectors"].values() for t in s}
            if key in eq_set and net_pct is not None:
                day_r = float(net_pct) / 100.0
                self.equities_day[key] = day_r
                anc = self._eq_15m_anchor.get(key)
                if anc is None:
                    self._eq_15m_anchor[key] = (now_ts, day_r)
                elif (now_ts - anc[0]) >= 900.0:
                    self.equities_15m[key] = day_r - anc[1]
                    self._eq_15m_anchor[key] = (now_ts, day_r)
                    self.equities_15m_real = True
                else:
                    self.equities_15m[key] = day_r - anc[1]
                self._record_sector_snapshot_locked(now_iso)

            if px is not None:
                if key in sym_to_tk:
                    tk_key = sym_to_tk[key]
                    self.spots[tk_key] = px
                    self.spot_sources[tk_key] = src_tag
                    self._upsert_m1_tick(tk_key, px, cum_vol=volume)
                    if net_pct is not None and abs(float(net_pct)) > 1e-9:
                        self.prev_close[tk_key] = round(px / (1.0 + float(net_pct) / 100.0), 4)
                    if tk_key == "SPX":
                        self._upsert_macro_point_locked("SPX", px, now_iso)
                elif key == "$VIX":
                    self._upsert_macro_point_locked("VIX", px, now_iso)
                    self.iv_30d.setdefault("SPX", px / 100.0)
                    self.iv_30d.setdefault("SPY", px / 100.0)
                elif key == "$VXN":
                    self.iv_30d.setdefault("NDX", px / 100.0)
                    self.iv_30d.setdefault("QQQ", px / 100.0)
                elif key in etf_macro_map:
                    m_alias, mode, dur = etf_macro_map[key]
                    pts = self.macro_history.setdefault(m_alias, [])
                    anc = self._etf_macro_anchor.get(key)
                    if anc is None:
                        base_macro = pts[-1]["value"] if pts else px
                        self._etf_macro_anchor[key] = (px, float(base_macro))
                        scaled = float(base_macro)
                    else:
                        etf0, mac0 = anc
                        rel = (px / etf0) if etf0 > 0 else 1.0
                        if mode == "duration" and dur > 0:
                            scaled = max(mac0 - ((rel - 1.0) * 100.0) / dur, 0.05)
                        elif mode == "reciprocal" and rel > 0:
                            scaled = mac0 / rel
                        else:
                            scaled = mac0 * rel
                    self._upsert_macro_point_locked(m_alias, scaled, now_iso)
                elif key == "$TNX":
                    self._upsert_macro_point_locked("US10", px / 10.0, now_iso)

            if stamp_ws:
                self.status.last_ws_msg_ts = now_iso

    def _upsert_macro_point_locked(self, mkey: str, val: float, now_iso: str | None = None) -> None:
        iso = now_iso or datetime.now(timezone.utc).isoformat()
        pts = self.macro_history.setdefault(mkey, [])
        rounded = round(float(val), 4)
        min_prefix = iso[:16]
        if pts and str(pts[-1].get("ts", ""))[:16] == min_prefix:
            pts[-1]["ts"] = iso
            pts[-1]["value"] = rounded
        else:
            pts.append({"ts": iso, "value": rounded})
            if len(pts) > 1500:
                del pts[0]

    def apply_macro_future_or_fx_tick(self, sym: str, px: float) -> None:
        """Route live Schwab futures (/DX, /ZT, /ZN) or FX (USD/JPY) ticks into macro_history."""
        if px <= 0:
            return
        now_iso = datetime.now(timezone.utc).isoformat()
        fut_map = {
            "/DX": ("DXY", "direct", 0.0),
            "/ZT": ("US02", "duration", 1.9),
            "/ZN": ("US10", "duration", 6.5),
        }
        with self._lock:
            if "JPY" in sym:
                self._upsert_macro_point_locked("USDJPY", float(px), now_iso)
            else:
                matched = next((cfg for pfx, cfg in fut_map.items() if sym.startswith(pfx)), None)
                if matched is not None:
                    m_alias, mode, dur = matched
                    pts = self.macro_history.setdefault(m_alias, [])
                    anc_key = f"FUT:{m_alias}"
                    anc = self._etf_macro_anchor.get(anc_key)
                    if anc is None:
                        base_macro = pts[-1]["value"] if pts else float(px)
                        self._etf_macro_anchor[anc_key] = (float(px), float(base_macro))
                        scaled = float(base_macro)
                    else:
                        p0, mac0 = anc
                        rel = (float(px) / p0) if p0 > 0 else 1.0
                        if mode == "duration" and dur > 0:
                            scaled = max(mac0 - ((rel - 1.0) * 100.0) / dur, 0.05)
                        else:
                            scaled = mac0 * rel
                    self._upsert_macro_point_locked(m_alias, scaled, now_iso)
            self.status.last_ws_msg_ts = now_iso


class SchwabStreamWorker:
    """Isolated background worker managing Schwab Stream + REST cold polling + Demo tick."""

    def __init__(self, state: HybridMarketState | None = None) -> None:
        self.state = state or HybridMarketState()
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None

    def start(self) -> None:
        if self._thread is not None and self._thread.is_alive():
            return
        self._stop.clear()
        self._thread = threading.Thread(target=self._run_loop, name="schwab-stream-worker", daemon=True)
        self._thread.start()

    def stop(self) -> None:
        self._stop.set()
        if self._thread is not None and self._thread.is_alive():
            self._thread.join(timeout=2.0)

    def _hydrate_real_data(self) -> None:
        """Hydrate real market data from Schwab REST (when connected) + free Yahoo Finance v8."""
        from gexlab import futures as fut_mod
        from gexlab.db.timeseries import get_history_db
        from gexlab.engine.calendar import ny_today
        from gexlab.sources.free_realtime import (
            fetch_us02_yahoo_history,
            fetch_yahoo_30d_iv_history,
            fetch_yahoo_equity_15m,
            fetch_yahoo_history,
        )

        today_ny = ny_today(datetime.now(timezone.utc))
        nq_fut = fut_mod.front_contract("NDX", today_ny).symbol
        es_fut = fut_mod.front_contract("SPX", today_ny).symbol
        eq_syms = [t for s in self.state.cfg["sectors"].values() for t in s]

        # 1. Schwab REST batch quotes + M1/1H price_history
        if schwab.connected():
            try:
                creds = schwab.load_credentials()
                if creds is not None:
                    client = schwab._client(creds)
                    all_syms = [*eq_syms, "$NDX", "$SPX", "$VIX", "$TNX", "$IRX", "QQQ", "SPY", "GLD", "SLV", "IBIT", "UUP", "SHY", "IEF", "FXY", nq_fut, es_fut]
                    resp = client.quotes(all_syms)
                    if resp.ok:
                        qmap = resp.json()
                        sym_to_tk = {
                            "$NDX": "NDX",
                            "$SPX": "SPX",
                            "QQQ": "QQQ",
                            "SPY": "SPY",
                            "GLD": "GLD",
                            "SLV": "SLV",
                            "IBIT": "IBIT",
                            nq_fut: "NQ",
                            es_fut: "ES",
                        }
                        with self.state._lock:
                            for sym, payload in qmap.items():
                                q = payload.get("quote") or {}
                                last_px = q.get("lastPrice") or q.get("mark") or q.get("regularMarketLastPrice") or q.get("closePrice")
                                open_px = q.get("openPrice")
                                close_px = q.get("closePrice")
                                net_pct = q.get("netPercentChange")
                                if sym in eq_syms and net_pct is not None:
                                    self.state.equities_day[sym] = float(net_pct) / 100.0
                                elif sym in sym_to_tk and last_px:
                                    tk_key = sym_to_tk[sym]
                                    lp = float(last_px)
                                    self.state.spots[tk_key] = lp
                                    self.state.spot_sources[tk_key] = "schwab_rest"
                                    if open_px:
                                        self.state.session_open[tk_key] = float(open_px)
                                    if net_pct is not None and abs(float(net_pct)) > 1e-9:
                                        self.state.prev_close[tk_key] = round(lp / (1.0 + float(net_pct) / 100.0), 4)
                                    elif close_px:
                                        self.state.prev_close[tk_key] = float(close_px)
                            self.state._record_sector_snapshot_locked()
                    # Real M1 candles (up to 10 days = ~3900-4500 bars) + 1H (1 month) from Schwab price_history
                    ph_map = {"NDX": "$NDX", "QQQ": "QQQ", "SPX": "$SPX", "SPY": "SPY"}
                    act = self.state.active_ticker.upper()
                    if act in ("GLD", "SLV", "IBIT"):
                        ph_map[act] = act
                    end_dt = datetime.now(timezone.utc) + timedelta(minutes=2)
                    for tk_key, ssym in ph_map.items():
                        try:
                            ext = ssym not in ("$NDX", "$SPX")
                            ph = client.price_history(
                                ssym, periodType="day", period=10, frequencyType="minute",
                                frequency=1, needExtendedHoursData=ext,
                            )
                            candles = (ph.json().get("candles") or []) if ph.ok else []
                            if not candles:
                                ph2 = client.price_history(
                                    ssym, periodType="day", period=2, frequencyType="minute",
                                    frequency=1, needExtendedHoursData=ext,
                                )
                                candles = (ph2.json().get("candles") or []) if ph2.ok else []
                            if candles:
                                bars = [
                                    {
                                        "time": (int(c["datetime"] // 1000) // 60) * 60,
                                        "o": round(float(c["open"]), 2),
                                        "h": round(float(c["high"]), 2),
                                        "l": round(float(c["low"]), 2),
                                        "c": round(float(c["close"]), 2),
                                        "v": int(c.get("volume") or 1),
                                    }
                                    for c in candles
                                ]
                                with self.state._lock:
                                    merged_map = {b["time"]: b for b in self.state.candles_m1.get(tk_key, [])}
                                    for b in bars:
                                        merged_map[b["time"]] = b
                                    merged = [merged_map[t] for t in sorted(merged_map)][-4500:]
                                    self.state.candles_m1[tk_key] = merged
                                    if tk_key in self.state.spots and self.state.spots[tk_key] > 0:
                                        self.state._upsert_m1_tick(tk_key, float(self.state.spots[tk_key]))
                                    elif merged:
                                        self.state.spots[tk_key] = merged[-1]["c"]
                                    hi = max(b["h"] for b in merged[-390:])
                                    lo = min(b["l"] for b in merged[-390:])
                                    self.state.overnight_hi_lo[tk_key] = (hi, lo)

                            # 1H candles (1 month) for 1h/4h Fôlego >= 30 bars
                            cur_h1 = self.state.candles_h1.get(tk_key) or []
                            if len(cur_h1) < 120:
                                ph_h1 = client.price_history(
                                    ssym, periodType="month", period=1, frequencyType="minute",
                                    frequency=60, needExtendedHoursData=ext,
                                )
                                h1_rows = (ph_h1.json().get("candles") or []) if ph_h1.ok else []
                                if h1_rows:
                                    h1_bars = [
                                        {
                                            "time": (int(c["datetime"] // 1000) // 3600) * 3600,
                                            "o": round(float(c["open"]), 2),
                                            "h": round(float(c["high"]), 2),
                                            "l": round(float(c["low"]), 2),
                                            "c": round(float(c["close"]), 2),
                                            "v": int(c.get("volume") or 1),
                                        }
                                        for c in h1_rows
                                    ]
                                    with self.state._lock:
                                        self.state.candles_h1[tk_key] = h1_bars[-300:]
                        except Exception:
                            pass
                    # Real 5m history (5 days = up to 1440 bars) from Schwab price_history for $VIX and $SPX (zero delay);
                    # DXY, US02, US10, USDJPY use real index/yield/futures symbols below plus live ETF/FX/futures ticks
                    schwab_macro_map = {
                        "VIX": "$VIX",
                        "SPX": "$SPX",
                    }
                    for mkey, ssym in schwab_macro_map.items():
                        try:
                            mph = client.price_history(
                                ssym, periodType="day", period=5, frequencyType="minute",
                                frequency=5, endDate=end_dt, needExtendedHoursData=True,
                            )
                            if mph.ok:
                                mcandles = mph.json().get("candles") or []
                                if mcandles:
                                    with self.state._lock:
                                        existing = {
                                            str(p.get("ts", ""))[:16]: p
                                            for p in self.state.macro_history.get(mkey, [])
                                        }
                                        for c in mcandles[-1440:]:
                                            ts_iso = datetime.fromtimestamp(int(c["datetime"] // 1000), tz=timezone.utc).isoformat()
                                            existing.setdefault(
                                                ts_iso[:16],
                                                {"ts": ts_iso, "value": round(float(c["close"]), 4)},
                                            )
                                        self.state.macro_history[mkey] = [
                                            existing[k] for k in sorted(existing)
                                        ][-1500:]
                        except Exception:
                            pass
            except Exception as exc:  # noqa: BLE001
                log.debug("Schwab REST hydration error: %s", exc)

        # 2. Free Yahoo Finance v8 as 5-day baseline/refresh for macro series not covered natively by Schwab indices
        macro_map = {
            "DXY": "DX-Y.NYB",
            "US02": "2YY=F",
            "US10": "^TNX",
            "USDJPY": "JPY=X",
            "VIX": "^VIX",
            "SPX": "^GSPC",
        }
        now_iso_prefix = datetime.now(timezone.utc).isoformat()[:13]
        for key, ysym in macro_map.items():
            cur_pts = self.state.macro_history.get(key) or []
            if len(cur_pts) >= 300 and str(cur_pts[-1].get("ts", ""))[:13] == now_iso_prefix and key in ("VIX", "SPX"):
                continue
            last_yh_ts = getattr(self, "_last_yh_macro_ts", {}).get(key, 0.0)
            if cur_pts and (time.time() - last_yh_ts) < 180.0:
                continue
            yh = fetch_us02_yahoo_history(interval="5m", range_str="5d") if key == "US02" else fetch_yahoo_history(ysym, interval="5m", range_str="5d")
            if not hasattr(self, "_last_yh_macro_ts"):
                self._last_yh_macro_ts = {}
            self._last_yh_macro_ts[key] = time.time()
            bars = yh.get("bars") or []
            if bars:
                with self.state._lock:
                    existing = {
                        str(p.get("ts", ""))[:16]: p
                        for p in self.state.macro_history.get(key, [])
                    }
                    for b in bars[-1440:]:
                        ts_iso = datetime.fromtimestamp(b["time"], tz=timezone.utc).isoformat()
                        existing.setdefault(ts_iso[:16], {"ts": ts_iso, "value": b["c"]})
                    self.state.macro_history[key] = [existing[k] for k in sorted(existing)][-1500:]
                    if key == "SPX" and yh.get("price"):
                        self.state.spots.setdefault("SPX", float(yh["price"]))
                        self.state.spot_sources.setdefault("SPX", "yahoo")
                        if yh.get("prev_close"):
                            self.state.prev_close.setdefault("SPX", float(yh["prev_close"]))

        # Futures NQ/ES (and GC=F for GLD->XAU dynamic ratio): use Yahoo only if not already fed by Schwab
        fut_y_pairs = [("NQ", "NQ=F"), ("ES", "ES=F")]
        if self.state.active_ticker.upper() == "GLD" or "GLD" in self.state.spots:
            fut_y_pairs.append(("XAU", "GC=F"))
        for fut_k, ysym in fut_y_pairs:
            if fut_k not in self.state.spots:
                yh = fetch_yahoo_history(ysym, interval="1m", range_str="1d")
                if yh.get("price"):
                    with self.state._lock:
                        self.state.spots[fut_k] = float(yh["price"])
                        self.state.spot_sources[fut_k] = "yahoo"

        yh_candle_map = {"NDX": "^NDX", "QQQ": "QQQ", "SPX": "^GSPC", "SPY": "SPY"}
        act = self.state.active_ticker.upper()
        if act in ("GLD", "SLV", "IBIT"):
            yh_candle_map[act] = act
        now_s = int(time.time())
        for tk_key, ysym in yh_candle_map.items():
            cur_bars = self.state.candles_m1.get(tk_key) or []
            need_gap_fill = (
                len(cur_bars) < 30
                or (len(cur_bars) >= 2 and (cur_bars[-1]["time"] - cur_bars[-2]["time"]) > 600)
                or (now_s - cur_bars[-1]["time"] > 600)
            )
            if need_gap_fill:
                yh_tk = fetch_yahoo_history(ysym, interval="1m", range_str="1d")
                if not yh_tk.get("bars"):
                    yh_tk = fetch_yahoo_history(ysym, interval="5m", range_str="5d")
                if yh_tk.get("bars"):
                    bars_tk = yh_tk["bars"]
                    with self.state._lock:
                        merged_map = {b["time"]: b for b in self.state.candles_m1.get(tk_key, [])}
                        for b in bars_tk:
                            merged_map[b["time"]] = b
                        merged = [merged_map[t] for t in sorted(merged_map)][-4500:]
                        self.state.candles_m1[tk_key] = merged
                        if tk_key in self.state.spots and self.state.spots[tk_key] > 0:
                            self.state._upsert_m1_tick(tk_key, float(self.state.spots[tk_key]))
                        elif yh_tk.get("price"):
                            self.state.spots.setdefault(tk_key, float(yh_tk["price"]))
                            self.state.spot_sources.setdefault(tk_key, "yahoo")
                        if yh_tk.get("prev_close"):
                            self.state.prev_close.setdefault(tk_key, float(yh_tk["prev_close"]))
                        self.state.overnight_hi_lo.setdefault(
                            tk_key,
                            (max(b["h"] for b in merged[-390:]), min(b["l"] for b in merged[-390:])),
                        )
            # Ensure >= 120 1H bars for 4h Fôlego (>= 30 closed 4h candles)
            if len(self.state.candles_h1.get(tk_key) or []) < 120:
                yh_h1 = fetch_yahoo_history(ysym, interval="1h", range_str="1mo")
                if yh_h1.get("bars"):
                    with self.state._lock:
                        self.state.candles_h1[tk_key] = yh_h1["bars"][-300:]

        # Real 15m equity returns (never net_pct / 4): batch via Yahoo 15m/2d for missing or un-anchored equities
        last_eq15_ts = getattr(self, "_last_eq15_ts", 0.0)
        need_15m = [t for t in eq_syms if t not in self.state.equities_day or t not in self.state.equities_15m]
        if (not self.state.equities_15m_real and (time.time() - last_eq15_ts) >= 300.0) or need_15m:
            batch_syms = eq_syms if not self.state.equities_15m_real else need_15m
            eq_res = fetch_yahoo_equity_15m(batch_syms)
            self._last_eq15_ts = time.time()
            got_any_15m = False
            with self.state._lock:
                for sym, (dr, mr) in eq_res.items():
                    if dr is not None and sym not in self.state.equities_day:
                        self.state.equities_day[sym] = dr
                    if mr is not None:
                        self.state.equities_15m[sym] = mr
                        got_any_15m = True
                if got_any_15m:
                    self.state.equities_15m_real = True
                    self.state._record_sector_snapshot_locked()

        if len(self.state.sector_history) < 10:
            rot_pts: list[dict] = []
            with self.state._lock:
                semis_w = dict(self.state.cfg.get("sectors", {}).get("Semis", {}))
                megas_l = list(self.state.cfg.get("megacaps", []))
                ndx_bars_snap = list(self.state.candles_m1.get("NDX") or [])
                ndx_prev_snap = self.state.prev_close.get("NDX")

            if schwab.connected():
                try:
                    creds = schwab.load_credentials()
                    if creds is not None:
                        client = schwab._client(creds)
                        from gexlab.engine.calendar import NY as _NY
                        syms_rot = sorted(set(semis_w.keys()) | set(megas_l))
                        eq_maps: dict[str, dict[int, float]] = {}
                        eq_prev: dict[str, float] = {}
                        for sym in syms_rot:
                            ph = client.price_history(sym, periodType="day", period=2, frequencyType="minute", frequency=5, needExtendedHoursData=False)
                            if ph.ok:
                                jph = ph.json() or {}
                                pc = jph.get("previousClose")
                                if pc and float(pc) > 0:
                                    eq_prev[sym] = float(pc)
                                bmap = {
                                    (int(c["datetime"] // 1000) // 300) * 300: float(c["close"])
                                    for c in (jph.get("candles") or [])
                                    if c.get("close")
                                }
                                if bmap:
                                    eq_maps[sym] = bmap
                        ndx_bmap = {(b["time"] // 300) * 300: float(b["c"]) for b in ndx_bars_snap if b.get("c")}
                        if ndx_bmap and ndx_prev_snap and ndx_prev_snap > 0 and eq_maps:
                            all_bkts = sorted(ndx_bmap.keys())
                            last_day = datetime.fromtimestamp(all_bkts[-1], tz=_NY).date()
                            prior_bkts = [t for t in all_bkts if datetime.fromtimestamp(t, tz=_NY).date() < last_day]
                            if prior_bkts:
                                lp = prior_bkts[-1]
                                for sym, bm in eq_maps.items():
                                    if sym not in eq_prev and lp in bm:
                                        eq_prev[sym] = bm[lp]
                            for t in [x for x in all_bkts if datetime.fromtimestamp(x, tz=_NY).date() == last_day]:
                                nc = ndx_bmap.get(t)
                                if not nc:
                                    continue
                                ndx_pct = (nc / ndx_prev_snap - 1.0) * 100.0
                                s_num = sum(w * ((eq_maps[s][t] / eq_prev[s] - 1.0) * 100.0) for s, w in semis_w.items() if t in eq_maps.get(s, {}) and eq_prev.get(s))
                                s_den = sum(w for s, w in semis_w.items() if t in eq_maps.get(s, {}) and eq_prev.get(s))
                                m_vals = [(eq_maps[s][t] / eq_prev[s] - 1.0) * 100.0 for s in megas_l if t in eq_maps.get(s, {}) and eq_prev.get(s)]
                                if s_den > 0 and m_vals:
                                    semis_pct = s_num / s_den
                                    mega_pct = sum(m_vals) / len(m_vals)
                                    rot_pts.append({
                                        "ts": datetime.fromtimestamp(t, tz=timezone.utc).isoformat(),
                                        "sectors": {"Semis": round(semis_pct, 3)},
                                        "semis_vs_nq": round(semis_pct - ndx_pct, 3),
                                        "megacaps_vs_nq": round(mega_pct - ndx_pct, 3),
                                    })
                            rot_pts = rot_pts[-120:]
                except Exception:
                    rot_pts = []

            if not rot_pts:
                from gexlab.sources.free_realtime import fetch_yahoo_rotation_history
                rot_pts = fetch_yahoo_rotation_history(
                    semis_w,
                    megas_l,
                    ndx_bars=ndx_bars_snap,
                    ndx_prev_close=ndx_prev_snap,
                )
            if rot_pts:
                with self.state._lock:
                    existing_r = {str(p.get("ts", ""))[:16]: p for p in self.state.sector_history}
                    for rp in rot_pts:
                        existing_r.setdefault(str(rp.get("ts", ""))[:16], rp)
                    self.state.sector_history = [existing_r[k] for k in sorted(existing_r)][-390:]

        # Seed real 30-day IV history from SQLite + Schwab ($VXN/$VIX) first, Yahoo fallback
        for iv_tk in (act, "NDX", "QQQ", "SPX", "SPY"):
            if len(self.state.iv_history.get(iv_tk) or []) >= 5:
                continue
            db_pts = []
            try:
                db_pts = get_history_db().get_iv_history(iv_tk, limit=90)
            except Exception:
                pass
            if len(db_pts) < 5:
                s_iv_pts: list[dict] = []
                if schwab.connected() and iv_tk in ("NDX", "QQQ", "SPX", "SPY"):
                    try:
                        creds = schwab.load_credentials()
                        if creds is not None:
                            client = schwab._client(creds)
                            v_sym = "$VXN" if iv_tk in ("NDX", "QQQ") else "$VIX"
                            ph_v = client.price_history(v_sym, periodType="month", period=2, frequencyType="daily", frequency=1, needExtendedHoursData=False)
                            if ph_v.ok:
                                for c in (ph_v.json() or {}).get("candles") or []:
                                    if c.get("close") and float(c["close"]) > 0:
                                        dt_s = datetime.fromtimestamp(int(c["datetime"] // 1000), tz=timezone.utc).date().isoformat()
                                        s_iv_pts.append({"ts": dt_s, "iv_30d_pct": round(float(c["close"]), 2)})
                    except Exception:
                        s_iv_pts = []
                if s_iv_pts:
                    try:
                        db = get_history_db()
                        for pt in s_iv_pts:
                            db.upsert_iv_point(iv_tk, pt["ts"], pt["iv_30d_pct"], source="schwab_vol_idx")
                        db_pts = db.get_iv_history(iv_tk, limit=90)
                    except Exception:
                        db_pts = s_iv_pts
                else:
                    y_iv = fetch_yahoo_30d_iv_history(iv_tk)
                    if y_iv:
                        try:
                            db = get_history_db()
                            for pt in y_iv:
                                db.upsert_iv_point(iv_tk, pt["ts"], pt["iv_30d_pct"], source="yahoo_vol_idx")
                            db_pts = db.get_iv_history(iv_tk, limit=90)
                        except Exception:
                            db_pts = y_iv
            if db_pts:
                with self.state._lock:
                    self.state.iv_history[iv_tk] = db_pts
                    if iv_tk not in self.state.iv_30d:
                        self.state.iv_30d[iv_tk] = db_pts[-1]["iv_30d_pct"] / 100.0

    def ensure_ticker_hydrated(self, ticker: str) -> None:
        """On-demand M1 + 1H candle & quote hydration when user switches to a ticker with thin/empty candles."""
        tk = ticker.upper()
        with self.state._lock:
            have_m1 = len(self.state.candles_m1.get(tk) or []) >= 30
            have_h1 = len(self.state.candles_h1.get(tk) or []) >= 120
            if have_m1 and have_h1:
                return
        ssym = {"$NDX": "$NDX", "NDX": "$NDX", "SPX": "$SPX"}.get(tk, tk)
        if schwab.connected():
            try:
                creds = schwab.load_credentials()
                if creds is not None:
                    client = schwab._client(creds)
                    ext = ssym not in ("$NDX", "$SPX")
                    if not have_m1:
                        ph = client.price_history(
                            ssym, periodType="day", period=10, frequencyType="minute",
                            frequency=1, needExtendedHoursData=ext,
                        )
                        candles = (ph.json().get("candles") or []) if ph.ok else []
                        if not candles:
                            ph2 = client.price_history(
                                ssym, periodType="day", period=2, frequencyType="minute",
                                frequency=1, needExtendedHoursData=ext,
                            )
                            candles = (ph2.json().get("candles") or []) if ph2.ok else []
                        if candles:
                            bars = [
                                {
                                    "time": (int(c["datetime"] // 1000) // 60) * 60,
                                    "o": round(float(c["open"]), 2),
                                    "h": round(float(c["high"]), 2),
                                    "l": round(float(c["low"]), 2),
                                    "c": round(float(c["close"]), 2),
                                    "v": int(c.get("volume") or 1),
                                }
                                for c in candles
                            ]
                            with self.state._lock:
                                merged_map = {b["time"]: b for b in self.state.candles_m1.get(tk, [])}
                                for b in bars:
                                    merged_map[b["time"]] = b
                                merged = [merged_map[t] for t in sorted(merged_map)][-4500:]
                                self.state.candles_m1[tk] = merged
                                if tk in self.state.spots and self.state.spots[tk] > 0:
                                    self.state._upsert_m1_tick(tk, float(self.state.spots[tk]))
                                else:
                                    self.state.spots[tk] = merged[-1]["c"]
                                    self.state.spot_sources.setdefault(tk, "schwab_rest")
                                self.state.overnight_hi_lo[tk] = (
                                    max(b["h"] for b in merged[-390:]),
                                    min(b["l"] for b in merged[-390:]),
                                )
                    if not have_h1:
                        ph_h1 = client.price_history(
                            ssym, periodType="month", period=1, frequencyType="minute",
                            frequency=60, needExtendedHoursData=ext,
                        )
                        h1_rows = (ph_h1.json().get("candles") or []) if ph_h1.ok else []
                        if h1_rows:
                            h1_bars = [
                                {
                                    "time": (int(c["datetime"] // 1000) // 3600) * 3600,
                                    "o": round(float(c["open"]), 2),
                                    "h": round(float(c["high"]), 2),
                                    "l": round(float(c["low"]), 2),
                                    "c": round(float(c["close"]), 2),
                                    "v": int(c.get("volume") or 1),
                                }
                                for c in h1_rows
                            ]
                            with self.state._lock:
                                self.state.candles_h1[tk] = h1_bars[-300:]
                    with self.state._lock:
                        cur_m = self.state.candles_m1.get(tk) or []
                        cur_h = self.state.candles_h1.get(tk) or []
                        if cur_m and (int(time.time()) - cur_m[-1]["time"]) <= 600 and len(cur_m) >= 30 and len(cur_h) >= 120:
                            return
            except Exception:
                pass
        from gexlab.sources.free_realtime import fetch_yahoo_history
        ysym = {"NDX": "^NDX", "SPX": "^GSPC"}.get(tk, tk)
        if not have_m1 or len(self.state.candles_m1.get(tk) or []) < 30:
            yh = fetch_yahoo_history(ysym, interval="1m", range_str="1d")
            if not yh.get("bars"):
                yh = fetch_yahoo_history(ysym, interval="5m", range_str="5d")
            if yh.get("bars"):
                bars = yh["bars"]
                with self.state._lock:
                    merged_map = {b["time"]: b for b in self.state.candles_m1.get(tk, [])}
                    for b in bars:
                        merged_map[b["time"]] = b
                    merged = [merged_map[t] for t in sorted(merged_map)][-4500:]
                    self.state.candles_m1[tk] = merged
                    if yh.get("price"):
                        self.state.spots.setdefault(tk, float(yh["price"]))
                        self.state.spot_sources.setdefault(tk, "yahoo")
                    if yh.get("prev_close"):
                        self.state.prev_close.setdefault(tk, float(yh["prev_close"]))
                    self.state.overnight_hi_lo.setdefault(
                        tk,
                        (max(b["h"] for b in merged[-390:]), min(b["l"] for b in merged[-390:])),
                    )
        if len(self.state.candles_h1.get(tk) or []) < 120:
            yh_h1 = fetch_yahoo_history(ysym, interval="1h", range_str="1mo")
            if yh_h1.get("bars"):
                with self.state._lock:
                    self.state.candles_h1[tk] = yh_h1["bars"][-300:]

    def _run_loop(self) -> None:
        backoff = 2.0
        hydrated = False
        last_full_hydrate = 0.0
        while not self._stop.is_set():
            if config.is_demo():
                self.state.status.mode = "demo"
                self.state.status.ws_connected = False
                if not self.state.candles_m1:
                    self.state._init_demo_universe()
                self.state.step_demo_tick()
                self._stop.wait(1.0)
                continue

            if not hydrated:
                self._hydrate_real_data()
                self._poll_cold_rest()
                hydrated = True
                last_full_hydrate = time.time()

            if not schwab.connected():
                self.state.status.mode = "free_realtime"
                self.state.status.ws_connected = False
                if time.time() - last_full_hydrate >= 30.0:
                    self._hydrate_real_data()
                    last_full_hydrate = time.time()
                self._stop.wait(2.0)
                continue

            # Attempt live Schwab stream + REST cold polling
            try:
                self._run_schwab_session()
                backoff = 2.0
            except Exception as exc:  # noqa: BLE001
                log.warning("Schwab stream degraded to REST fallback (%s); retrying in %.1fs", exc, backoff)
                self.state.status.mode = "rest_fallback"
                self.state.status.ws_connected = False
                self.state.status.error = str(exc)
                self.state.status.backoff_s = backoff
                self._poll_cold_rest()
                # During backoff, still refresh live quotes every 2.5s so UI stays tick-reactive
                waited = 0.0
                while waited < backoff and not self._stop.is_set():
                    self._poll_live_quotes()
                    step = min(2.5, backoff - waited)
                    self._stop.wait(step)
                    waited += step
                if time.time() - last_full_hydrate >= 120.0:
                    self._hydrate_real_data()
                    last_full_hydrate = time.time()
                backoff = min(backoff * 2.0, 60.0)

    def _poll_live_quotes(self) -> None:
        """Lightweight 1-call quote refresh for live spots, M1 bars, equities, futures, and macro ratios."""
        try:
            from gexlab import futures as fut_mod
            from gexlab.engine.calendar import ny_today

            creds = schwab.load_credentials()
            if creds is None:
                return
            client = schwab._client(creds)
            today_ny = ny_today(datetime.now(timezone.utc))
            nq_fut = fut_mod.front_contract("NDX", today_ny).symbol
            es_fut = fut_mod.front_contract("SPX", today_ny).symbol
            code_q = nq_fut.replace("/NQ", "")
            gc_fut = f"/GC{code_q}"
            eq_syms = [t for s in self.state.cfg["sectors"].values() for t in s]
            all_syms = [*eq_syms, "$NDX", "$SPX", "$VIX", "$VXN", "QQQ", "SPY", "GLD", "SLV", "IBIT", "UUP", "SHY", "IEF", "FXY", nq_fut, es_fut, gc_fut]
            resp = client.quotes(all_syms)
            if not resp.ok:
                return
            qmap = resp.json()
            for sym, payload in qmap.items():
                q = payload.get("quote") or {}
                last_px = q.get("lastPrice") or q.get("mark") or q.get("regularMarketLastPrice") or q.get("closePrice")
                if sym == nq_fut and last_px and float(last_px) > 0:
                    with self.state._lock:
                        self.state.spots["NQ"] = float(last_px)
                        self.state.spot_sources["NQ"] = "schwab_rest"
                    continue
                if sym == es_fut and last_px and float(last_px) > 0:
                    with self.state._lock:
                        self.state.spots["ES"] = float(last_px)
                        self.state.spot_sources["ES"] = "schwab_rest"
                    continue
                if sym == gc_fut and last_px and float(last_px) > 0:
                    with self.state._lock:
                        self.state.spots["XAU"] = float(last_px)
                        self.state.spot_sources["XAU"] = "schwab_rest"
                    continue
                if sym == "$VXN" and last_px and float(last_px) > 0:
                    with self.state._lock:
                        vxn_iv = float(last_px) / 100.0
                        self.state.iv_30d.setdefault("NDX", vxn_iv)
                        self.state.iv_30d.setdefault("QQQ", vxn_iv)
                    continue
                self.state.apply_ws_equity_tick(
                    sym,
                    last_px,
                    bid=q.get("bidPrice"),
                    ask=q.get("askPrice"),
                    net_pct=q.get("netPercentChange"),
                    volume=q.get("totalVolume"),
                    stamp_ws=False,
                )
            with self.state._lock:
                self.state.status.last_rest_poll_ts = datetime.now(timezone.utc).isoformat()
        except Exception:
            pass

    def fetch_30d_iv_atm(self, ticker: str, force: bool = False) -> float | None:
        """Compute live 30-day interpolated ATM IV from Schwab 18-45 DTE ATM option quotes and persist in SQLite."""
        from gexlab.db.timeseries import get_history_db
        from gexlab.engine.calendar import ny_today
        tk = ticker.upper()
        now_ts = time.time()
        with self.state._lock:
            last_ts = self.state._iv_30d_ts.get(tk, 0.0)
            cached_v = self.state.iv_30d.get(tk)
        if not force and cached_v is not None and (now_ts - last_ts) < 60.0:
            return cached_v
        if config.is_demo() or not schwab.connected():
            return cached_v
        try:
            creds = schwab.load_credentials()
            if creds is None:
                return cached_v
            client = schwab._client(creds)
            today = ny_today(datetime.now(timezone.utc))
            d_lo = today + timedelta(days=18)
            d_hi = today + timedelta(days=45)
            r = client.option_chains(
                schwab.market_symbol(tk),
                contractType="ALL",
                strikeCount=4,
                includeUnderlyingQuote=True,
                fromDate=d_lo.isoformat(),
                toDate=d_hi.isoformat(),
            )
            if r.status_code != 200:
                return cached_v
            j = r.json() or {}
            u = j.get("underlying") or {}
            spot = float(u.get("last") or j.get("underlyingPrice") or u.get("mark") or 0.0)
            if spot <= 0:
                return cached_v
            by_dte: dict[int, list[float]] = {}
            for side in ("callExpDateMap", "putExpDateMap"):
                for exp_key, strikes in (j.get(side) or {}).items():
                    try:
                        dte = max(int(str(exp_key).split(":")[1]), 1)
                    except Exception:
                        continue
                    best_k = None
                    best_iv = None
                    best_dist = float("inf")
                    for k_str, rows in strikes.items():
                        try:
                            k_val = float(k_str)
                        except ValueError:
                            continue
                        dist = abs(k_val - spot)
                        if dist < best_dist and rows:
                            v_raw = rows[0].get("volatility")
                            if v_raw is not None:
                                try:
                                    v_f = float(v_raw)
                                    if 0.5 <= v_f <= 300.0:
                                        best_dist = dist
                                        best_k = k_val
                                        best_iv = v_f / 100.0
                                except (TypeError, ValueError):
                                    pass
                    if best_k is not None and best_iv is not None:
                        by_dte.setdefault(dte, []).append(best_iv)
            term_pts = sorted((d, sum(vs) / len(vs)) for d, vs in by_dte.items() if vs)
            if not term_pts:
                return cached_v
            # Linear total-variance interpolation at T = 30 days
            below = [pt for pt in term_pts if pt[0] <= 30]
            above = [pt for pt in term_pts if pt[0] >= 30]
            if below and above and below[-1][0] != above[0][0]:
                d1, s1 = below[-1]
                d2, s2 = above[0]
                t1, t2, t30 = d1 / 365.0, d2 / 365.0, 30.0 / 365.0
                var30 = (s1 * s1 * t1) + ((t30 - t1) / (t2 - t1)) * (s2 * s2 * t2 - s1 * s1 * t1)
                iv30 = math.sqrt(max(var30 / t30, 1e-6))
            else:
                nearest = min(term_pts, key=lambda pt: abs(pt[0] - 30))
                iv30 = nearest[1]
            iv_pct = round(iv30 * 100.0, 2)
            today_key = datetime.now(BRT).strftime("%Y-%m-%d %H:%M")
            try:
                get_history_db().upsert_iv_point(tk, today_key, iv_pct, source="schwab_30d_interp")
            except Exception:
                pass
            with self.state._lock:
                self.state.iv_30d[tk] = iv30
                self.state._iv_30d_ts[tk] = now_ts
                hist = self.state.iv_history.setdefault(tk, [])
                ts_label = today_key
                if not hist or hist[-1].get("ts") != ts_label:
                    hist.append({"ts": ts_label, "iv_30d_pct": iv_pct})
                else:
                    hist[-1]["iv_30d_pct"] = iv_pct
                if len(hist) > 120:
                    del hist[0]
            return iv30
        except Exception:
            return cached_v

    def _poll_cold_rest(self) -> None:
        """Fetch and finalize full option chain via schwab.fetch_chain + G.finalize."""
        from gexlab.engine import gex as G
        tk = self.state.active_ticker
        try:
            as_of = datetime.now(timezone.utc)
            cal = service.get_calendar(as_of)
            ch = schwab.fetch_chain(tk, as_of, cal)
            ch.contracts = G.finalize(ch.contracts, ch.spot.price, ch.valuation, cal)
            self.state.sync_from_chain(ch)
            self.fetch_30d_iv_atm(tk)
            if tk in ("QQQ", "NDX", "SPY", "SPX"):
                try:
                    service.futures_view("NDX" if tk in ("QQQ", "NDX") else "SPX")
                except Exception:
                    pass
        except Exception as exc:  # noqa: BLE001
            self.state.status.error = f"REST poll error: {exc}"

    def _can_stream(self, client) -> tuple[bool, str | None]:
        """Check whether userPreference (Accounts & Trading Production) is authorized for Schwab Stream."""
        try:
            pref = client.preferences()
            if not pref.ok:
                return (
                    False,
                    f"REST tempo real ativo (WebSocket requer 'Accounts and Trading Production' no app Schwab; HTTP {pref.status_code} em userPreference)",
                )
            info = (pref.json() or {}).get("streamerInfo") or []
            if not info:
                return False, "REST tempo real ativo (streamerInfo ausente em userPreference)"
            return True, None
        except Exception as exc:  # noqa: BLE001
            return False, f"REST tempo real ativo (userPreference indisponível: {exc})"

    def _run_rest_realtime_loop(self, reason: str | None) -> None:
        """Continuous high-frequency REST real-time mode when WebSocket streaming is unavailable (e.g. HTTP 401)."""
        self.state.status.ws_connected = False
        self.state.status.mode = "rest_realtime"
        self.state.status.error = reason
        self.state.status.backoff_s = 0.0
        started = time.time()
        last_quotes = 0.0
        last_hist = time.time()
        last_cold = time.time()
        while not self._stop.is_set() and (time.time() - started) < 300.0:
            now_ts = time.time()
            if now_ts - last_quotes >= 1.5:
                self._poll_live_quotes()
                last_quotes = now_ts
            if now_ts - last_hist >= 30.0:
                self._hydrate_real_data()
                last_hist = now_ts
            if now_ts - last_cold >= COLD_POLL_INTERVAL_S:
                self._poll_cold_rest()
                last_cold = now_ts
            self._stop.wait(0.5)

    def _run_schwab_session(self) -> None:
        """Connect schwabdev Stream in this worker thread and manage hot subscriptions."""
        import schwabdev
        creds = schwab.load_credentials()
        if creds is None:
            raise RuntimeError("Missing Schwab credentials")
        client = schwab._client(creds)
        can_ws, ws_reason = self._can_stream(client)
        if not can_ws:
            self._run_rest_realtime_loop(ws_reason)
            return
        streamer = getattr(client, "stream", None)
        if callable(streamer):
            streamer = streamer()
        if streamer is None:
            streamer = schwabdev.Stream(client)

        def _on_message(msg: dict | str) -> None:
            try:
                import json as _json
                data = _json.loads(msg) if isinstance(msg, str) else msg
                if not isinstance(data, dict):
                    return
                for item in data.get("data", []):
                    svc = item.get("service")
                    for row in item.get("content", []):
                        key = row.get("key")
                        if not key:
                            continue
                        if svc == "LEVELONE_OPTIONS":
                            self.state.apply_ws_option_tick(
                                key,
                                row.get("2"),   # bid
                                row.get("3"),   # ask
                                row.get("4"),   # last
                                row.get("10"),  # volatility
                                row.get("8"),   # total volume
                            )
                        elif svc == "LEVELONE_EQUITIES":
                            self.state.apply_ws_equity_tick(
                                key,
                                row.get("3"),   # lastPrice
                                bid=row.get("1"),
                                ask=row.get("2"),
                                net_pct=row.get("43"),
                                volume=row.get("8"),
                                stamp_ws=True,
                            )
                        elif svc == "CHART_EQUITY":
                            bar_t = row.get("7")
                            if bar_t is not None:
                                t_sec = (int(float(bar_t) / 1000.0) // 60) * 60
                                c_px = float(row.get("4") or 0.0)
                                o_px = float(row.get("1") or c_px)
                                h_px = float(row.get("2") or c_px)
                                l_px = float(row.get("3") or c_px)
                                if c_px <= 0 or o_px <= 0:
                                    continue
                                bar = {
                                    "time": t_sec,
                                    "o": round(o_px, 2),
                                    "h": round(max(h_px, o_px, c_px), 2),
                                    "l": round(min(l_px, o_px, c_px), 2),
                                    "c": round(c_px, 2),
                                    "v": int(row.get("5") or 1),
                                }
                                with self.state._lock:
                                    bars = self.state.candles_m1.setdefault(key, [])
                                    if bars and bars[-1]["time"] == t_sec:
                                        bars[-1] = bar
                                    elif not bars or t_sec > bars[-1]["time"]:
                                        bars.append(bar)
                                        if len(bars) > 4500:
                                            del bars[0]
                                    self.state.spots[key] = bar["c"]
                                    self.state.spot_sources[key] = "schwab_ws"
                                    self.state.status.last_ws_msg_ts = datetime.now(timezone.utc).isoformat()
                        elif svc == "LEVELONE_FUTURES":
                            last_px = row.get("3")
                            if last_px is not None:
                                px_f = float(last_px)
                                if key.startswith("/NQ"):
                                    with self.state._lock:
                                        self.state.spots["NQ"] = px_f
                                        self.state.spot_sources["NQ"] = "schwab_ws"
                                        self.state.status.last_ws_msg_ts = datetime.now(timezone.utc).isoformat()
                                elif key.startswith("/ES"):
                                    with self.state._lock:
                                        self.state.spots["ES"] = px_f
                                        self.state.spot_sources["ES"] = "schwab_ws"
                                        self.state.status.last_ws_msg_ts = datetime.now(timezone.utc).isoformat()
                                elif key.startswith("/GC"):
                                    with self.state._lock:
                                        self.state.spots["XAU"] = px_f
                                        self.state.spot_sources["XAU"] = "schwab_ws"
                                        self.state.status.last_ws_msg_ts = datetime.now(timezone.utc).isoformat()
                                elif key.startswith("/SI"):
                                    with self.state._lock:
                                        self.state.spots["XAG"] = px_f
                                        self.state.spot_sources["XAG"] = "schwab_ws"
                                        self.state.status.last_ws_msg_ts = datetime.now(timezone.utc).isoformat()
                                elif key.startswith(("/DX", "/ZT", "/ZN")):
                                    self.state.apply_macro_future_or_fx_tick(key, px_f)
                        elif svc == "LEVELONE_FOREX":
                            last_px = row.get("3")
                            if last_px is not None and "JPY" in key:
                                self.state.apply_macro_future_or_fx_tick(key, float(last_px))
            except Exception as exc:  # noqa: BLE001
                log.debug("WS message parse error: %s", exc)

        ws_started = time.time()
        streamer.start(_on_message)
        try:
            self.state.status.ws_connected = True
            self.state.status.mode = "ws_live"
            self.state.status.error = None
            self.state.status.backoff_s = 0.0

            # 1. Subscribe equities + $indices + macro ETF proxies
            eq_syms = [t for s in self.state.cfg["sectors"].values() for t in s]
            macro_syms = [m["symbol"] for m in self.state.cfg["macro_proxies"].values()]
            index_syms = ["$NDX", "$SPX", "$VIX", "$VXN", "$TNX", "$IRX", "QQQ", "SPY", "GLD", "SLV", "IBIT"]
            all_eq = list(dict.fromkeys([*eq_syms, *macro_syms, *index_syms]))
            streamer.send(streamer.level_one_equities(all_eq, "0,1,2,3,8,43"))
            self.state.status.subscribed_equities = len(all_eq)

            # 2. Subscribe CHART_EQUITY for real-time M1 candles on core ETFs/indices
            try:
                streamer.send(streamer.chart_equity(["QQQ", "SPY", "GLD", "SLV", "IBIT"], "0,1,2,3,4,5,6,7"))
            except Exception:
                pass

            # 3. Attempt LEVELONE_FUTURES (real front-month contract codes) & LEVELONE_FOREX if enabled
            try:
                from gexlab import futures as fut_mod
                from gexlab.engine.calendar import ny_today

                today_ny = ny_today(datetime.now(timezone.utc))
                nq_c = fut_mod.front_contract("NDX", today_ny)
                es_c = fut_mod.front_contract("SPX", today_ny)
                code_q = nq_c.symbol.replace("/NQ", "")
                fut_syms = [nq_c.symbol, es_c.symbol, f"/ZN{code_q}", f"/ZT{code_q}", f"/DX{code_q}", f"/GC{code_q}", f"/SI{code_q}"]
                streamer.send(streamer.level_one_futures(fut_syms, "0,1,2,3,8"))
            except Exception:
                pass
            try:
                streamer.send(streamer.level_one_forex(["USD/JPY"], "0,1,2,3"))
            except Exception:
                pass

            last_cold = 0.0
            last_quotes = 0.0
            last_hist = time.time()
            while not self._stop.is_set():
                now_ts = time.time()
                if not getattr(streamer, "active", False) and (now_ts - ws_started) > 10.0:
                    raise RuntimeError("Schwab WebSocket stream disconnected")
                if now_ts - last_quotes >= 2.0:
                    self._poll_live_quotes()
                    last_quotes = now_ts
                if now_ts - last_hist >= 45.0:
                    self._hydrate_real_data()
                    last_hist = now_ts
                if now_ts - last_cold >= COLD_POLL_INTERVAL_S:
                    self._poll_cold_rest()
                    last_cold = now_ts

                tk = self.state.active_ticker
                spot = self.state.spots.get(tk, 21200.0)
                sigma_day = spot * 0.20 / math.sqrt(252.0)
                if self.state.should_resubscribe(spot, sigma_day, now_ts):
                    new_syms = self.state.select_hot_contracts(tk, spot, MAX_STREAM_CONTRACTS)
                    old_syms = self.state.subscribed_symbols
                    to_unsub = [s for s in old_syms if s not in new_syms]
                    to_add = [s for s in new_syms if s not in old_syms]
                    if to_unsub:
                        streamer.send(streamer.level_one_options(to_unsub, "0,2,3,4,8,10", command="UNSUBS"))
                    if to_add:
                        streamer.send(streamer.level_one_options(to_add, "0,2,3,4,8,10", command="ADD"))
                    self.state.subscribed_symbols = new_syms
                    self.state.status.subscribed_options = len(new_syms)
                    self.state.anchor_spot = spot
                    self.state.last_resub_ts = now_ts

                self._stop.wait(1.0)
        finally:
            try:
                streamer.stop()
            except Exception:
                pass


WORKER = SchwabStreamWorker()
