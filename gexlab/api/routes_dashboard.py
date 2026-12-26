"""Operational Quant Dashboard FastAPI routes & WebSocket push."""
from __future__ import annotations

import asyncio
import json
import math
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

import numpy as np
from fastapi import APIRouter, HTTPException, Query, WebSocket, WebSocketDisconnect
from pydantic import BaseModel

from gexlab import config
from gexlab.analytics.breadth import (
    compute_roro_score,
    compute_sector_breadth,
    compute_synthetic_macro_analytics,
    compute_tech_leadership,
)
from gexlab.analytics.export_tv import build_tv_export_string
from gexlab.analytics.folego import analyze_all_timeframes
from gexlab.core.greeks import (
    compute_expected_move,
    compute_exposures,
    compute_flip_zone,
    compute_max_pain,
    compute_whatif_matrix,
    find_gamma_flips,
    nearest_gamma_flip,
    sigma_distance,
)
from gexlab.core.snapshot import SNAPSHOTS
from gexlab.core.zones import cluster_key_zones
from gexlab.db.timeseries import get_history_db
from gexlab.sources.schwab_stream import WORKER

from gexlab.engine.calendar import mex_time_rules

BRT = ZoneInfo("America/Sao_Paulo")
router = APIRouter(tags=["dashboard"])
_LAST_RORO_SCORE: dict[str, int] = {}


def _aggregate_candles(m1_bars: list[dict], period_min: int) -> list[dict]:
    """Aggregate closed candles into higher timeframe closed candles aligned by Unix timestamp bucket."""
    if not m1_bars:
        return []
    closed = m1_bars[:-1] if len(m1_bars) > 1 else list(m1_bars)
    if period_min <= 1:
        return closed
    sec = period_min * 60
    buckets: dict[int, list[dict]] = {}
    for b in closed:
        t = int(b["time"])
        bkt = (t // sec) * sec
        buckets.setdefault(bkt, []).append(b)
    out = []
    for bkt in sorted(buckets):
        chunk = buckets[bkt]
        out.append({
            "time": bkt,
            "o": chunk[0]["o"],
            "h": max(b["h"] for b in chunk),
            "l": min(b["l"] for b in chunk),
            "c": chunk[-1]["c"],
        })
    if len(out) > 1 and out[-1]["time"] + sec > int(m1_bars[-1]["time"]):
        out.pop()
    return out


def _opt_mid(rec, spot: float) -> float:
    if rec is None:
        return spot * 0.005
    if rec.bid > 0 and rec.ask > 0:
        return 0.5 * (rec.bid + rec.ask)
    if rec.last > 0:
        return rec.last
    return max(rec.bid, rec.ask, spot * 0.005)


def _build_dashboard_state(ticker: str = "NDX", unit: str = "NDX", positions: str = "oi") -> dict:
    from gexlab import service
    from gexlab.engine.calendar import NY, time_to_expiry

    st = WORKER.state
    if config.is_demo() and (not st.candles_m1 or not st.iv_30d):
        st._init_demo_universe()
    tk = (ticker or "NDX").strip().upper()
    st.active_ticker = tk
    if not config.is_demo() and len(st.candles_m1.get(tk) or []) < 30:
        try:
            WORKER.ensure_ticker_hydrated(tk)
        except Exception:
            pass
    has_valid = any(getattr(r, "valid", False) and r.iv > 0 for r in (st.chains.get(tk) or {}).values())
    if not has_valid:
        try:
            ch, _, _ = service.cached_chain(tk)
            st.sync_from_chain(ch)
        except Exception:
            pass
    u_req = (unit or tk).strip().upper()
    if not config.is_demo() and u_req in ("MNQ", "NQ", "MES", "ES"):
        fut_idx = "NDX" if u_req in ("MNQ", "NQ") else "SPX"
        fut_key = "NQ" if fut_idx == "NDX" else "ES"
        if not st.spots.get(fut_key):
            try:
                service.futures_view(fut_idx)
            except Exception:
                pass

    with st._lock:
        recs = list((st.chains.get(tk) or {}).values())
        spot = float(st.spots.get(tk, 21240.0 if tk == "NDX" else (5980.0 if tk == "SPX" else 518.0)))
        if spot > 0 and st.candles_m1.get(tk):
            last_bar = st.candles_m1[tk][-1]
            if abs(float(last_bar.get("c", 0.0)) - spot) > 0.01:
                st._upsert_m1_tick(tk, spot)
        qqq_spot = float(st.spots.get("QQQ", 518.0))
        ndx_spot = float(st.spots.get("NDX", qqq_spot * 41.0))
        spy_spot = float(st.spots.get("SPY", 598.0))
        spx_spot = float(st.spots.get("SPX", spy_spot * 10.0))
        nq_raw = st.spots.get("NQ")
        es_raw = st.spots.get("ES")
        nq_valid = bool(nq_raw and abs(float(nq_raw) - ndx_spot) < ndx_spot * 0.15)
        es_valid = bool(es_raw and abs(float(es_raw) - spx_spot) < spx_spot * 0.15)
        nq_spot = float(nq_raw) if nq_valid else round(ndx_spot * 1.004, 2)
        es_spot = float(es_raw) if es_valid else round(spx_spot * 1.004, 2)
        spot_sources = dict(getattr(st, "spot_sources", {}))
        if not nq_valid:
            spot_sources["NQ"] = "parity_est"
        if not es_valid:
            spot_sources["ES"] = "parity_est"
        bars = list(st.candles_m1.get(tk, []))
        open_px_raw = st.session_open.get(tk)
        prev_close_px = float(st.prev_close.get(tk, spot))
        ov_hi, ov_lo = st.overnight_hi_lo.get(tk, (spot * 1.003, spot * 0.997))
        eq_day = dict(st.equities_day)
        eq_15m = dict(st.equities_15m)
        eq_15m_real = bool(getattr(st, "equities_15m_real", False))
        sector_hist = list(getattr(st, "sector_history", []))
        macro_hist = {k: list(v) for k, v in st.macro_history.items()}
        stream_status = {
            "mode": st.status.mode,
            "ws_connected": st.status.ws_connected,
            "subscribed_options": st.status.subscribed_options,
            "subscribed_equities": st.status.subscribed_equities,
            "last_ws_msg_ts": st.status.last_ws_msg_ts,
            "last_rest_poll_ts": st.status.last_rest_poll_ts,
            "error": st.status.error,
            "spot_sources": spot_sources,
        }

    # Latest NY session candles only (prevents blending yesterday's VWAP/High/Low)
    if bars:
        last_ny_date = datetime.fromtimestamp(bars[-1]["time"], tz=NY).date()
        sess_bars = [b for b in bars if datetime.fromtimestamp(b["time"], tz=NY).date() == last_ny_date]
        if not sess_bars:
            sess_bars = bars[-390:]
    else:
        sess_bars = []

    open_px = float(open_px_raw) if open_px_raw else (sess_bars[0]["o"] if sess_bars else spot)

    # Display unit transform matching LiveMap's futures transform:
    # futures = level * (index / etf) + (futures_spot - index), rounded to 0.25 tick
    u = (unit or tk).strip().upper()
    scale = 1.0
    offset = 0.0
    display_unit = tk
    is_fut_unit = False
    if tk == "QQQ":
        if u in ("MNQ", "NQ"):
            scale = ndx_spot / max(spot, 1e-6)
            offset = nq_spot - ndx_spot
            display_unit = u
            is_fut_unit = True
        elif u == "NDX":
            scale = ndx_spot / max(spot, 1e-6)
            display_unit = "NDX"
    elif tk == "NDX":
        if u in ("MNQ", "NQ"):
            offset = nq_spot - spot
            display_unit = u
            is_fut_unit = True
        elif u == "QQQ":
            scale = qqq_spot / max(spot, 1e-6)
            display_unit = "QQQ"
    elif tk == "SPY":
        if u in ("MES", "ES"):
            scale = spx_spot / max(spot, 1e-6)
            offset = es_spot - spx_spot
            display_unit = u
            is_fut_unit = True
        elif u == "SPX":
            scale = spx_spot / max(spot, 1e-6)
            display_unit = "SPX"
    elif tk == "SPX":
        if u in ("MES", "ES"):
            offset = es_spot - spot
            display_unit = u
            is_fut_unit = True
        elif u == "SPY":
            scale = spy_spot / max(spot, 1e-6)
            display_unit = "SPY"
    else:
        for sec_name, sec_cfg in st.cfg.get("secondary_assets", {}).items():
            if sec_cfg["etf"] == tk and u == sec_name:
                if sec_name == "XAU" and st.spots.get("XAU") and spot > 0:
                    scale = float(st.spots["XAU"]) / spot
                else:
                    scale = float(sec_cfg["ratio"])
                display_unit = sec_name
                break

    def _px(v: float | None) -> float | None:
        if v is None:
            return None
        val = v * scale + offset
        if is_fut_unit:
            return round(round(val * 4.0) / 4.0, 2)
        return round(val, 2)

    def _dp(v: float | None) -> float | None:
        if v is None:
            return None
        return round(v * scale, 2)

    display_spot = float(_px(spot))
    basis = round(display_spot - spot, 2)
    alpha_vol = 0.5 if positions == "oi_vol" else 0.0

    # Keep only valid option contracts (matches LiveMap gex.finalize validity)
    total_contracts_raw = len(recs)
    valid_recs = [r for r in recs if getattr(r, "valid", True) and r.iv > 0]
    recs = valid_recs
    chain_healthy = total_contracts_raw > 0 and (len(recs) / total_contracts_raw) >= 0.80

    now_utc = datetime.now(timezone.utc)
    cal = service.get_calendar(now_utc)
    try:
        econ_events = get_history_db().get_macro_events()
    except Exception:
        econ_events = []
    mex_rules = mex_time_rules(now_utc, economic_events=econ_events)

    # Partition 0DTE (disabled after 18h BRT in live mode) vs 1..14DTE vs Geral OI
    recs_0_all = [r for r in recs if r.dte == 0]
    recs_14 = [r for r in recs if 0 < r.dte <= 14]
    if not recs_14:
        recs_14 = recs
    if mex_rules["disable_0dte"] and not config.is_demo():
        recs_0 = recs_14
    else:
        recs_0 = recs_0_all
        if not recs_0 and recs_14:
            min_dte = min(r.dte for r in recs_14)
            recs_0 = [r for r in recs_14 if r.dte == min_dte]

    # Use r = 0, q = 0 matching LiveMap (gexlab/engine/gex.py Model v1.1) so walls, flip & GEX agree 1:1
    r_rate = 0.0
    q_yield = 0.0

    def _to_arrays(subset):
        K = np.array([r.strike for r in subset], dtype=float)
        ts = []
        for r in subset:
            t_yr = time_to_expiry(now_utc, r.expiry, getattr(r, "settlement", "PM") or "PM", cal)
            if t_yr <= 0:
                t_yr = max(r.dte / 365.0, 0.25 / 365.0)
            ts.append(t_yr)
        T = np.array(ts, dtype=float)
        sig = np.array([r.iv for r in subset], dtype=float)
        oi = np.array([r.oi for r in subset], dtype=float)
        vol = np.array([r.volume for r in subset], dtype=float)
        is_call = np.array([r.is_call for r in subset], dtype=bool)
        return K, T, sig, oi, vol, is_call

    K0, T0, sig0, oi0, vol0, ic0 = _to_arrays(recs_0)
    K14, T14, sig14, oi14, vol14, ic14 = _to_arrays(recs_14)
    K_all, T_all, sig_all, oi_all, vol_all, ic_all = _to_arrays(recs)

    uniq_strikes = np.unique(K0) if K0.size > 1 else np.unique(K14)
    strike_step = float(np.median(np.diff(uniq_strikes))) if uniq_strikes.size > 1 else 1.0
    wall_spot = st.get_wall_spot(tk, spot, strike_step=max(strike_step, 0.25))

    exp0 = compute_exposures(spot, K0, T0, sig0, oi0, ic0, r=r_rate, q=q_yield, volume=vol0, alpha_vol=alpha_vol, wall_spot=wall_spot)
    exp14 = compute_exposures(spot, K14, T14, sig14, oi14, ic14, r=r_rate, q=q_yield, volume=vol14, alpha_vol=alpha_vol, wall_spot=wall_spot)
    exp_all = compute_exposures(spot, K_all, T_all, sig_all, oi_all, ic_all, r=r_rate, q=q_yield, volume=None, alpha_vol=0.0, wall_spot=wall_spot)
    exp_vol = compute_exposures(spot, K14, T14, sig14, np.zeros_like(oi14), ic14, r=r_rate, q=q_yield, volume=vol14, alpha_vol=1.0, wall_spot=wall_spot)

    fz0 = compute_flip_zone(spot, K0, T0, sig0, oi0, ic0, r=r_rate, q=q_yield, volume=vol0, alpha_vol=alpha_vol, band=0.10, grid_points=200)
    fz14 = compute_flip_zone(spot, K14, T14, sig14, oi14, ic14, r=r_rate, q=q_yield, volume=vol14, alpha_vol=alpha_vol, band=0.10, grid_points=200)
    fz_active = fz0 if fz0["flip"] is not None else fz14
    raw_flip = fz_active["flip"]
    ny_day_str = now_utc.astimezone(NY).date().isoformat()
    locked_lv = st.stabilize_daily_levels(
        tk,
        positions,
        ny_day_str,
        spot,
        max(strike_step, 0.25),
        exp0,
        exp14,
        raw_flip,
        allow_lock=chain_healthy,
    )
    cw0_native = locked_lv["cw_0dte"]
    pw0_native = locked_lv["pw_0dte"]
    cw14_native = locked_lv["cw_14d"]
    pw14_native = locked_lv["pw_14d"]
    flip = locked_lv["gamma_flip"]
    mp0 = compute_max_pain(K0, oi0, ic0)

    # ATM straddle & IV (prefer 0DTE, fall back to nearest valid contract in <=14DTE)
    atm_rec_c = min([r for r in recs_0 if r.is_call], key=lambda r: abs(r.strike - spot), default=None)
    atm_rec_p = min([r for r in recs_0 if not r.is_call], key=lambda r: abs(r.strike - spot), default=None)
    if atm_rec_c is None:
        atm_rec_c = min([r for r in recs_14 if r.is_call], key=lambda r: (r.dte, abs(r.strike - spot)), default=None)
    if atm_rec_p is None:
        atm_rec_p = min([r for r in recs_14 if not r.is_call], key=lambda r: (r.dte, abs(r.strike - spot)), default=None)
    iv_atm_missing = (atm_rec_c is None and atm_rec_p is None)
    if atm_rec_c is not None and atm_rec_p is not None:
        iv_atm = 0.5 * (atm_rec_c.iv + atm_rec_p.iv)
    elif atm_rec_c is not None:
        iv_atm = atm_rec_c.iv
    elif atm_rec_p is not None:
        iv_atm = atm_rec_p.iv
    else:
        iv_atm = 0.0
    has_valid_straddle = bool(
        atm_rec_c and atm_rec_p
        and atm_rec_c.bid > 0 and atm_rec_c.ask > 0
        and atm_rec_p.bid > 0 and atm_rec_p.ask > 0
    )
    c_mid = _opt_mid(atm_rec_c, spot)
    p_mid = _opt_mid(atm_rec_p, spot)

    sess_high = max((b["h"] for b in sess_bars), default=spot)
    sess_low = min((b["l"] for b in sess_bars), default=spot)
    em_native = compute_expected_move(
        spot, c_mid, p_mid, iv_atm,
        session_high=sess_high, session_low=sess_low,
        has_valid_straddle=has_valid_straddle,
    )
    em_08_d = float(_dp(em_native["em_08"]))
    sigma_day_d = max(float(_dp(em_native["sigma_day"])), 0.05)
    straddle_d = float(_dp(em_native["straddle"]))

    cw0_d = _px(cw0_native)
    pw0_d = _px(pw0_native)
    cw14_d = _px(cw14_native)
    pw14_d = _px(pw14_native)
    cw_geral_d = _px(exp_all.call_wall)
    pw_geral_d = _px(exp_all.put_wall)
    cw_vol_d = _px(exp_vol.call_wall) if np.any(vol14 > 0) else None
    pw_vol_d = _px(exp_vol.put_wall) if np.any(vol14 > 0) else None
    flip_d = _px(flip)
    flip_zone_low_d = _px(fz_active["zone_low"])
    flip_zone_high_d = _px(fz_active["zone_high"])
    flip_14d_d = _px(fz14["flip"])
    mp0_d = _px(mp0)
    gp_d = _px(exp14.g_plus)
    gm_d = _px(exp14.g_minus)

    # Store SNAPSHOTS always in native tk units, then transform comparison to display_unit
    # Use 0DTE total_net_gex as primary net_gex so KpiRibbon, Comparison, and LiveMap agree 1:1
    native_snap = {
        "cw_14d": round(cw14_native, 2) if cw14_native is not None else None,
        "cw_0dte": round(cw0_native, 2) if cw0_native is not None else None,
        "g_plus": round(exp14.g_plus, 2) if exp14.g_plus is not None else None,
        "gamma_flip": round(flip, 2) if flip is not None else None,
        "max_pain": round(mp0, 2) if mp0 is not None else None,
        "g_minus": round(exp14.g_minus, 2) if exp14.g_minus is not None else None,
        "pw_0dte": round(pw0_native, 2) if pw0_native is not None else None,
        "pw_14d": round(pw14_native, 2) if pw14_native is not None else None,
        "net_gex": round(exp0.total_net_gex, 2),
    }
    SNAPSHOTS.update_live(tk, native_snap, allow_freeze=chain_healthy)
    pub_snap = SNAPSHOTS.get_published(tk) or native_snap
    raw_cmp = SNAPSHOTS.compare(tk)
    comparison = []
    for row in raw_cmp:
        if row["key"] == "net_gex":
            comparison.append(row)
        else:
            p_tr = _px(row["published"])
            l_tr = _px(row["live"])
            d_tr = round(l_tr - p_tr, 2) if (p_tr is not None and l_tr is not None) else None
            comparison.append({**row, "published": p_tr, "live": l_tr, "delta": d_tr})

    # True Volume-Weighted Average Price (VWAP = sum(TP * V) / sum(V))
    if sess_bars:
        tps = np.array([(b["h"] + b["l"] + b["c"]) / 3.0 for b in sess_bars], dtype=float)
        vols = np.array([max(float(b.get("v", 1.0)), 1.0) for b in sess_bars], dtype=float)
        vwap = float(_px(float(np.sum(tps * vols) / np.sum(vols))))
    else:
        vwap = display_spot

    # Key Zones (4 wall layers + confluence + 3-state wall evaluation)
    cand_levels = {
        "CW 14d": cw14_d,
        "CW 0DTE": cw0_d,
        "CW Geral": cw_geral_d,
        "CW Vol": cw_vol_d,
        "G+": gp_d,
        "Gamma Flip": flip_d,
        "Max Pain": mp0_d,
        "G-": gm_d,
        "PW 0DTE": pw0_d,
        "PW 14d": pw14_d,
        "PW Geral": pw_geral_d,
        "PW Vol": pw_vol_d,
        "EM +0.8σ": round(display_spot + em_08_d, 2),
        "EM -0.8σ": round(display_spot - em_08_d, 2),
        "Abertura": float(_px(open_px)),
        "Fechamento D-1": float(_px(prev_close_px)),
        "Máx. Overnight": float(_px(ov_hi)),
        "Mín. Overnight": float(_px(ov_lo)),
    }
    closed_sess = sess_bars[:-1] if len(sess_bars) > 1 else sess_bars
    closed_sess_px = [
        {"h": float(_px(b["h"])), "l": float(_px(b["l"])), "c": float(_px(b["c"]))}
        for b in closed_sess[-20:]
    ]
    zones = cluster_key_zones(
        cand_levels,
        display_spot,
        sigma_day_d,
        session_low=float(_px(sess_low)),
        session_high=float(_px(sess_high)),
        closed_bars=closed_sess_px,
    )

    # Breadth & Risk-on / Risk-off
    breadth = compute_sector_breadth(eq_day, eq_15m, nq_price=nq_spot if display_unit in ("NQ", "MNQ") else ndx_spot, cfg=st.cfg)
    semis_row = next((s for s in breadth["sectors"] if s["sector"] == "Semis"), None)
    if semis_row:
        if semis_row["day_pct"] >= 0.30 and semis_row["m15_pct"] >= 0.0:
            semis_status = "Permissão Upside"
        elif semis_row["day_pct"] <= -0.30 and semis_row["m15_pct"] <= 0.0:
            semis_status = "Pressão Baixista"
        else:
            semis_status = "Neutro"
        breadth["semis_filter"] = {
            "status": semis_status,
            "day_pct": semis_row["day_pct"],
            "m15_pct": semis_row["m15_pct"],
        }
    breadth["sector_series"] = sector_hist[-120:]
    breadth["equities_15m_real"] = eq_15m_real
    with st._lock:
        spx_s = float(st.spots.get("SPX", 5980.0))
        spx_p = float(st.prev_close.get("SPX", 0.0))
        if spx_p <= 0:
            spx_s = float(st.spots.get("SPY", spx_s))
            spx_p = float(st.prev_close.get("SPY", spx_s))
        ndx_s = float(st.spots.get("NDX", 21240.0))
        ndx_p = float(st.prev_close.get("NDX", 0.0))
        if ndx_p <= 0:
            ndx_s = float(st.spots.get("QQQ", ndx_s))
            ndx_p = float(st.prev_close.get("QQQ", ndx_s))
        ndx_bars_m1 = list(st.candles_m1.get("NDX") or st.candles_m1.get("QQQ") or [])
        spx_bars_m1 = list(st.candles_m1.get("SPX") or st.candles_m1.get("SPY") or [])

    spx_ret = (spx_s / spx_p - 1.0) if spx_p > 0 else 0.0
    ndx_ret = (ndx_s / ndx_p - 1.0) if ndx_p > 0 else 0.0
    tech_lead = compute_tech_leadership(ndx_ret, spx_ret)

    def _bar_ret_m(bar_list: list[dict], mins: int) -> float:
        if len(bar_list) < 2:
            return 0.0
        t_last = int(bar_list[-1]["time"])
        c_last = float(bar_list[-1]["c"])
        target = t_last - mins * 60
        ref_c = float(bar_list[0]["c"])
        for b in reversed(bar_list[:-1]):
            ref_c = float(b["c"])
            if int(b["time"]) <= target:
                break
        return (c_last / ref_c - 1.0) if ref_c > 0 else 0.0

    ndx_ret_15m = _bar_ret_m(ndx_bars_m1, 15)
    spx_ret_15m = _bar_ret_m(spx_bars_m1, 15)
    ndx_ret_5m = _bar_ret_m(ndx_bars_m1, 5)
    spx_ret_5m = _bar_ret_m(spx_bars_m1, 5)
    tech_lead_15m = compute_tech_leadership(ndx_ret_15m, spx_ret_15m)
    tech_lead_5m = compute_tech_leadership(ndx_ret_5m, spx_ret_5m)

    semis_row_cur = next((s for s in breadth["sectors"] if s["sector"] == "Semis"), None)
    semis_d1_pp = round((semis_row_cur["day_pct"] if semis_row_cur else 0.0) - ndx_ret * 100.0, 2)
    semis_m15_pp = round((semis_row_cur["m15_pct"] if semis_row_cur else 0.0) - ndx_ret_15m * 100.0, 2)

    mega_items = breadth["megacaps"]["items"]
    mega_day_avg = (sum(m["change_pct"] for m in mega_items) / len(mega_items)) if mega_items else 0.0
    mega_m15_avg = (sum(m.get("m15_pct", 0.0) for m in mega_items) / len(mega_items)) if mega_items else 0.0
    mega_d1_pp = round(mega_day_avg - ndx_ret * 100.0, 2)
    mega_m15_pp = round(mega_m15_avg - ndx_ret_15m * 100.0, 2)

    breadth["semis_vs_nq"] = {
        "m15_pp": semis_m15_pp,
        "d1_pp": semis_d1_pp,
        "series": [
            {"ts": p["ts"], "value": float(p.get("semis_vs_nq", 0.0))}
            for p in sector_hist[-120:]
            if "semis_vs_nq" in p
        ],
    }
    breadth["megacaps_vs_nq"] = {
        "m15_pp": mega_m15_pp,
        "d1_pp": mega_d1_pp,
        "series": [
            {"ts": p["ts"], "value": float(p.get("megacaps_vs_nq", 0.0))}
            for p in sector_hist[-120:]
            if "megacaps_vs_nq" in p
        ],
    }

    def _slice_macro_horizon(hist_map: dict[str, list[dict]], minutes: int, min_pts: int = 2) -> dict[str, list[float]]:
        out: dict[str, list[float]] = {}
        for k, pts in hist_map.items():
            if not pts:
                continue
            try:
                t_last = datetime.fromisoformat(str(pts[-1]["ts"]).replace("Z", "+00:00")).timestamp()
                cutoff = t_last - minutes * 60.0
                win = [float(p["value"]) for p in pts if datetime.fromisoformat(str(p["ts"]).replace("Z", "+00:00")).timestamp() >= cutoff]
                if len(win) < min_pts:
                    win = [float(p["value"]) for p in pts[-min_pts:]]
                out[k] = win
            except Exception:
                out[k] = [float(p["value"]) for p in pts[-min_pts:]]
        return out

    # Estimate baseline step minutes from SPX macro history (default 5m)
    _spx_pts = macro_hist.get("SPX") or next(iter(macro_hist.values()), [])
    _base_step_min = 5.0
    if len(_spx_pts) >= 10:
        try:
            _ts_sample = [
                datetime.fromisoformat(str(p["ts"]).replace("Z", "+00:00")).timestamp()
                for p in _spx_pts[-60:]
            ]
            _diffs = [(_ts_sample[i] - _ts_sample[i - 1]) / 60.0 for i in range(1, len(_ts_sample)) if _ts_sample[i] > _ts_sample[i - 1]]
            if _diffs:
                _diffs.sort()
                _base_step_min = max(1.0, float(_diffs[len(_diffs) // 2]))
        except Exception:
            _base_step_min = 5.0

    macro_profile = "gold" if tk == "GLD" else "nasdaq"
    macro_1m = _slice_macro_horizon(macro_hist, 1, min_pts=2)
    macro_5m = _slice_macro_horizon(macro_hist, 5, min_pts=2)
    macro_15m = _slice_macro_horizon(macro_hist, 15, min_pts=3)
    macro_d1 = {k: [float(p["value"]) for p in v[-288:]] for k, v in macro_hist.items()}
    roro_1m = compute_roro_score(macro_1m, macro_d1, horizon_step_ratio=1.0 / _base_step_min, cov_history_ts=macro_hist, profile=macro_profile)
    roro_5m = compute_roro_score(macro_5m, macro_d1, horizon_step_ratio=5.0 / _base_step_min, cov_history_ts=macro_hist, profile=macro_profile)
    roro = compute_roro_score(
        macro_15m,
        macro_d1,
        horizon_step_ratio=15.0 / _base_step_min,
        cov_history_ts=macro_hist,
        profile=macro_profile,
        prev_score=_LAST_RORO_SCORE.get(tk),
    )
    _LAST_RORO_SCORE[tk] = int(roro["score"])
    synthetic_macro = compute_synthetic_macro_analytics(macro_d1, benchmark_key="DXY" if macro_profile == "gold" else "SPX")

    def _macro_pct_ago(raw_pts: list[dict], minutes: float) -> float:
        if len(raw_pts) < 2:
            return 0.0
        try:
            t_last = datetime.fromisoformat(str(raw_pts[-1]["ts"]).replace("Z", "+00:00")).timestamp()
            v_last = float(raw_pts[-1]["value"])
            target = t_last - minutes * 60.0
            ref_v = float(raw_pts[-2]["value"])
            for p in reversed(raw_pts[:-1]):
                t_p = datetime.fromisoformat(str(p["ts"]).replace("Z", "+00:00")).timestamp()
                ref_v = float(p["value"])
                if t_p <= target:
                    break
            return (v_last / ref_v - 1.0) * 100.0 if ref_v > 0 else 0.0
        except Exception:
            return 0.0

    def _macro_d1_pct(raw_pts: list[dict]) -> float:
        if len(raw_pts) < 2:
            return 0.0
        try:
            last_dt = datetime.fromisoformat(str(raw_pts[-1]["ts"]).replace("Z", "+00:00")).astimezone(NY)
            ny_day = last_dt.date()
            v_last = float(raw_pts[-1]["value"])
            ref_v = None
            for p in raw_pts:
                p_dt = datetime.fromisoformat(str(p["ts"]).replace("Z", "+00:00")).astimezone(NY)
                if p_dt.date() < ny_day:
                    ref_v = float(p["value"])
                elif p_dt.date() == ny_day:
                    if ref_v is None:
                        ref_v = float(p["value"])
                    break
            if ref_v is None or ref_v <= 0:
                ref_v = float(raw_pts[0]["value"])
            return (v_last / ref_v - 1.0) * 100.0 if ref_v > 0 else 0.0
        except Exception:
            return 0.0

    # Macro direction table with timestamp-accurate 1m, 5m, 15m, D1 horizons
    macro_direction = []
    for key, meta in st.cfg["macro_proxies"].items():
        raw_pts = macro_hist.get(key, [])
        if len(raw_pts) < 4:
            continue
        last_v = float(raw_pts[-1]["value"])
        c1m = _macro_pct_ago(raw_pts, 1.0)
        c5m = _macro_pct_ago(raw_pts, 5.0)
        c15m = _macro_pct_ago(raw_pts, 15.0)
        cd1 = _macro_d1_pct(raw_pts)
        beta_info = synthetic_macro["betas"].get(key, {})
        macro_direction.append({
            "asset": key,
            "proxy": meta["symbol"],
            "inverted": meta["invert"],
            "last": round(last_v, 3),
            "m1_pct": round(c1m, 2),
            "m5_pct": round(c5m, 2),
            "m15_pct": round(c15m, 2),
            "d1_pct": round(cd1, 2),
            "beta_spx": beta_info.get("beta", 0.0),
            "corr_spx": beta_info.get("corr", 0.0),
            "is_negative_beta": beta_info.get("is_negative_beta", False),
        })

    # GEX, DHR (net_dex), DHP, Time Pressure (net_cex), VEX & Flow by strike +-5%
    lo_5, hi_5 = spot * 0.95, spot * 1.05
    max_abs_dex = float(np.max(np.abs(exp14.net_dex))) if exp14.net_dex.size else 1.0
    max_abs_dex = max(max_abs_dex, 1.0)
    gex_by_strike = [
        {
            "strike": float(_px(float(k))),
            "call_gex": round(float(cg), 2),
            "put_gex": round(float(pg), 2),
            "net_gex": round(float(ng), 2),
            "net_dex": round(float(nd), 2),
            "dhp": round(abs(float(nd)) / max_abs_dex, 3),
            "net_cex": round(float(nc), 2),
            "net_vex": round(float(nv), 2),
            "delta_vol": round(sum(r.delta_volume for r in recs_14 if abs(r.strike - k) < 1e-6), 1),
        }
        for k, cg, pg, ng, nd, nc, nv in zip(
            exp14.strikes, exp14.call_gex, exp14.put_gex, exp14.net_gex,
            exp14.net_dex, exp14.net_cex, exp14.net_vex,
        )
        if lo_5 <= k <= hi_5
    ]

    # Secondary asset equivalent if applicable
    secondary_conv = None
    for sec_name, sec_cfg in st.cfg.get("secondary_assets", {}).items():
        if sec_cfg["etf"] == tk:
            secondary_conv = {
                "asset": sec_name,
                "label": sec_cfg["label"],
                "ratio": sec_cfg["ratio"],
                "equiv_price": round(spot * sec_cfg["ratio"], 2),
            }

    regime_label = (
        ("+GAMMA" if display_spot >= flip_d else "-GAMMA")
        if flip_d is not None
        else ("+GAMMA" if exp0.total_net_gex >= 0 else "-GAMMA")
    )
    flip_dist_live = round(display_spot - flip_d, 2) if flip_d is not None else None
    flip_pub = _px(pub_snap.get("gamma_flip"))
    flip_dist_pub = round(display_spot - flip_pub, 2) if flip_pub is not None else None

    # Shifted M1 bars for chart
    chart_bars = [
        {
            "time": b["time"],
            "open": float(_px(b["o"])),
            "high": float(_px(b["h"])),
            "low": float(_px(b["l"])),
            "close": float(_px(b["c"])),
        }
        for b in bars
    ]

    # Persist 1m snapshot occasionally (throttle to avoid DB bloat on every poll)
    now_utc = datetime.now(timezone.utc)
    if now_utc.second < 5:
        try:
            get_history_db().insert_snapshot(
                timestamp=now_utc.isoformat(),
                ticker=tk,
                spot=display_spot,
                iv_atm=round(iv_atm, 4),
                net_gex=round(exp14.total_net_gex, 2),
                net_vex=round(exp14.total_net_vex, 2),
                net_cex=round(exp14.total_net_cex, 2),
                gamma_flip=flip_d,
                cw_0dte=cw0_d,
                pw_0dte=pw0_d,
                roro_score=roro["score"],
            )
        except Exception:
            pass

    if tk in ("SPX", "SPY"):
        ratio_nq = round((es_spot if display_unit in ("ES", "MES") else spx_spot) / spy_spot, 4) if spy_spot > 0 else 10.0
    elif tk in ("NDX", "QQQ"):
        ratio_nq = round((nq_spot if display_unit in ("NQ", "MNQ") else ndx_spot) / qqq_spot, 4) if qqq_spot > 0 else 41.0
    else:
        ratio_nq = round(scale, 4)

    # Sessions (Ásia 20h-04h, Pré-mercado 04h-11h30, Pregão NY 11h30-18h BRT)
    sess_defs = [
        ("Ásia", "20h-04h", lambda h, m: h >= 20 or h < 4),
        ("Pré-mercado", "04h-11h30", lambda h, m: (4 <= h < 11) or (h == 11 and m < 30)),
        ("Pregão NY", "11h30-18h", lambda h, m: (h == 11 and m >= 30) or (12 <= h < 18)),
    ]
    sessions_out = []
    recent_bars = bars[-1440:]
    for sname, shours, pred in sess_defs:
        sbars = []
        for b in recent_bars:
            dt_brt = datetime.fromtimestamp(b["time"], tz=BRT)
            if pred(dt_brt.hour, dt_brt.minute):
                sbars.append(b)
        if sbars:
            shi = float(_px(max(b["h"] for b in sbars)))
            slo = float(_px(min(b["l"] for b in sbars)))
            srng = round(shi - slo, 2)
            sstatus = "dentro" if slo <= display_spot <= shi else ("acima" if display_spot > shi else "abaixo")
        else:
            shi = slo = srng = 0.0
            sstatus = "—"
        sessions_out.append({
            "name": sname,
            "hours": shours,
            "high": shi,
            "low": slo,
            "range": srng,
            "status": sstatus,
        })

    # GEX by expiry matrix (Strikes +-2.5% x up to 6 nearest DTEs)
    dtes_avail = sorted({r.dte for r in recs})[:6]
    lo_25, hi_25 = spot * 0.975, spot * 1.025
    strikes_25 = sorted({r.strike for r in recs if lo_25 <= r.strike <= hi_25})
    if len(strikes_25) > 22:
        strikes_25 = sorted(sorted(strikes_25, key=lambda k: abs(k - spot))[:22], reverse=True)
    else:
        strikes_25 = sorted(strikes_25, reverse=True)

    dte_maps: dict[int, dict[float, float]] = {}
    for d in dtes_avail:
        sub = [r for r in recs if r.dte == d]
        if sub:
            Kd, Td, sigd, oid, vold, icd = _to_arrays(sub)
            expd = compute_exposures(spot, Kd, Td, sigd, oid, icd, r=r_rate, q=q_yield, volume=vold, alpha_vol=alpha_vol)
            dte_maps[d] = {round(float(k), 4): float(ng) for k, ng in zip(expd.strikes, expd.net_gex)}
        else:
            dte_maps[d] = {}

    vol_near_map: dict[float, float] = {}
    if dtes_avail:
        d0 = dtes_avail[0]
        for r in recs:
            if r.dte == d0:
                kr = round(r.strike, 4)
                vol_near_map[kr] = vol_near_map.get(kr, 0.0) + r.volume

    matrix_rows = []
    for k in strikes_25:
        kr = round(k, 4)
        cells = {str(d): round(dte_maps[d].get(kr, 0.0), 2) for d in dtes_avail}
        tot = round(sum(cells.values()), 2)
        matrix_rows.append({
            "strike": float(_px(k)),
            "vol_0dte": int(vol_near_map.get(kr, 0.0)),
            "cells": cells,
            "total": tot,
        })

    # Beyond GEX: Skew, Term, PCR, Surface by expiry, Exposures by strike, Flow of day
    calls_0 = [r for r in recs_0 if r.is_call]
    puts_0 = [r for r in recs_0 if not r.is_call]
    c_25 = min(calls_0, key=lambda r: abs(r.strike - spot * 1.03), default=None)
    p_25 = min(puts_0, key=lambda r: abs(r.strike - spot * 0.97), default=None)
    skew_25 = round(((p_25.iv if p_25 else iv_atm) - (c_25.iv if c_25 else iv_atm)) * 100.0, 2)

    all_call_oi = sum(r.oi for r in recs if r.is_call)
    all_put_oi = sum(r.oi for r in recs if not r.is_call)
    all_call_vol = sum(r.volume for r in recs if r.is_call)
    all_put_vol = sum(r.volume for r in recs if not r.is_call)
    pcr_oi = round(all_put_oi / max(all_call_oi, 1.0), 2)
    pcr_vol = round(all_put_vol / max(all_call_vol, 1.0), 2)

    surface_rows = []
    by_exp: dict[tuple, list] = {}
    for r in recs:
        by_exp.setdefault((r.expiry, r.dte), []).append(r)
    for (exp_dt, dte_v), er in sorted(by_exp.items(), key=lambda x: x[0][1])[:8]:
        ec = [r for r in er if r.is_call]
        ep = [r for r in er if not r.is_call]
        ac = min(ec, key=lambda r: abs(r.strike - spot), default=None)
        ap = min(ep, key=lambda r: abs(r.strike - spot), default=None)
        e_iv = 0.5 * ((ac.iv if ac else iv_atm) + (ap.iv if ap else iv_atm))
        ec25 = min(ec, key=lambda r: abs(r.strike - spot * 1.03), default=None)
        ep25 = min(ep, key=lambda r: abs(r.strike - spot * 0.97), default=None)
        e_skew = round(((ep25.iv if ep25 else e_iv) - (ec25.iv if ec25 else e_iv)) * 100.0, 1)
        e_em = round(display_spot * e_iv * math.sqrt(max(dte_v, 1) / 252.0), 1)
        coi = sum(r.oi for r in ec)
        poi = sum(r.oi for r in ep)
        cvol = sum(r.volume for r in ec)
        pvol = sum(r.volume for r in ep)
        surface_rows.append({
            "expiry": exp_dt.strftime("%d/%m"),
            "dte": dte_v,
            "iv_atm_pct": round(e_iv * 100.0, 1),
            "skew_25d": e_skew,
            "em_pts": e_em,
            "pcr_oi": round(poi / max(coi, 1.0), 2),
            "pcr_vol": round(pvol / max(cvol, 1.0), 2),
        })
    term_ratio = round(surface_rows[-1]["iv_atm_pct"] / max(surface_rows[0]["iv_atm_pct"], 0.1), 2) if len(surface_rows) >= 2 else 1.0

    exp_by_price = [
        {"strike": g["strike"], "gex": g["net_gex"], "vanna": g["net_vex"], "charm": g["net_cex"]}
        for g in sorted(gex_by_strike, key=lambda x: x["strike"], reverse=True)
        if abs(g["strike"] - display_spot) <= display_spot * 0.025
    ][:18]

    flow_sorted = sorted(
        recs,
        key=lambda r: r.volume * max(r.last, 0.5 * (r.bid + r.ask), 0.01) * 100.0,
        reverse=True,
    )[:12]
    flow_rows = []
    for r in flow_sorted:
        px_opt = max(r.last, 0.5 * (r.bid + r.ask), 0.01)
        prem = r.volume * px_opt * 100.0
        flow_rows.append({
            "contract": f"{tk} {'CALL' if r.is_call else 'PUT'}",
            "strike": float(_px(r.strike)),
            "dte": r.dte,
            "volume": int(r.volume),
            "oi": int(r.oi),
            "vol_oi": round(r.volume / max(r.oi, 1.0), 1),
            "premium": round(prem, 0),
            "iv_pct": round(r.iv * 100.0, 1),
        })

    def _macro_summary_for(r_obj: dict) -> str:
        contribs = r_obj.get("contributions") or []
        top = sorted(contribs, key=lambda c: abs(float(c.get("z_15m", 0.0))), reverse=True)[:3]
        parts = [f"{c['asset']} {float(c['z_15m']):+.1f}σ" for c in top if abs(float(c.get("z_15m", 0.0))) > 0.01]
        ar = r_obj.get("absorption_ratio")
        if ar is not None:
            parts.append(f"AR {round(float(ar) * 100)}%")
        return " · ".join(parts) if parts else "Fatores estáveis no período"

    macro_readings = [
        {"horizon": "1M", "regime": roro_1m["regime"], "summary": _macro_summary_for(roro_1m)},
        {"horizon": "5M", "regime": roro_5m["regime"], "summary": _macro_summary_for(roro_5m)},
        {"horizon": "15M", "regime": roro["regime"], "summary": _macro_summary_for(roro)},
    ]

    open_d = float(_px(open_px))
    prev_close_d = float(_px(prev_close_px))

    unit_transforms: dict[str, dict[str, float]] = {
        tk: {"scale": 1.0, "offset": 0.0, "tick_step": 0.01},
    }
    if tk == "QQQ":
        r_ndx = ndx_spot / max(spot, 1e-6)
        unit_transforms["NDX"] = {"scale": r_ndx, "offset": 0.0, "tick_step": 0.01}
        unit_transforms["MNQ"] = {"scale": r_ndx, "offset": nq_spot - ndx_spot, "tick_step": 0.25}
        unit_transforms["NQ"] = {"scale": r_ndx, "offset": nq_spot - ndx_spot, "tick_step": 0.25}
    elif tk == "NDX":
        unit_transforms["QQQ"] = {"scale": qqq_spot / max(spot, 1e-6), "offset": 0.0, "tick_step": 0.01}
        unit_transforms["MNQ"] = {"scale": 1.0, "offset": nq_spot - spot, "tick_step": 0.25}
        unit_transforms["NQ"] = {"scale": 1.0, "offset": nq_spot - spot, "tick_step": 0.25}
    elif tk == "SPY":
        r_spx = spx_spot / max(spot, 1e-6)
        unit_transforms["SPX"] = {"scale": r_spx, "offset": 0.0, "tick_step": 0.01}
        unit_transforms["MES"] = {"scale": r_spx, "offset": es_spot - spx_spot, "tick_step": 0.25}
        unit_transforms["ES"] = {"scale": r_spx, "offset": es_spot - spx_spot, "tick_step": 0.25}
    elif tk == "SPX":
        unit_transforms["SPY"] = {"scale": spy_spot / max(spot, 1e-6), "offset": 0.0, "tick_step": 0.01}
        unit_transforms["MES"] = {"scale": 1.0, "offset": es_spot - spot, "tick_step": 0.25}
        unit_transforms["ES"] = {"scale": 1.0, "offset": es_spot - spot, "tick_step": 0.25}
    else:
        for sec_name, sec_cfg in st.cfg.get("secondary_assets", {}).items():
            if sec_cfg["etf"] == tk:
                if sec_name == "XAU" and st.spots.get("XAU") and spot > 0:
                    r_sec = float(st.spots["XAU"]) / spot
                else:
                    r_sec = float(sec_cfg["ratio"])
                unit_transforms[sec_name] = {"scale": r_sec, "offset": 0.0, "tick_step": 0.01}

    vix_pts = macro_hist.get("VIX") or []
    vix_last = round(float(vix_pts[-1]["value"]), 2) if (vix_pts and vix_pts[-1].get("value") is not None) else None

    valid_pct = round((len(recs) / total_contracts_raw) * 100.0, 1) if total_contracts_raw > 0 else 0.0
    chain_age_s: int | None = None
    macro_age_s: int | None = None
    dq_warnings: list[str] = []
    if not config.is_demo():
        ts_cands = [t for t in (stream_status.get("last_ws_msg_ts"), stream_status.get("last_rest_poll_ts")) if t]
        if ts_cands:
            try:
                newest_ts = max(datetime.fromisoformat(str(t).replace("Z", "+00:00")).timestamp() for t in ts_cands)
                chain_age_s = max(0, int(now_utc.timestamp() - newest_ts))
            except Exception:
                chain_age_s = None
        macro_ages = []
        for mk in ("DXY", "US10", "VIX"):
            pts_m = macro_hist.get(mk) or []
            if pts_m and pts_m[-1].get("ts"):
                try:
                    tm = datetime.fromisoformat(str(pts_m[-1]["ts"]).replace("Z", "+00:00")).timestamp()
                    macro_ages.append(max(0, int(now_utc.timestamp() - tm)))
                except Exception:
                    pass
        if macro_ages:
            macro_age_s = max(macro_ages)
        if total_contracts_raw == 0 or len(recs) == 0:
            dq_warnings.append("Sem contratos válidos na cadeia")
        elif valid_pct < 80.0:
            dq_warnings.append(f"Cadeia parcial ({valid_pct:.0f}% válidos)")
        if chain_age_s is not None and chain_age_s > 180 and cal.market_open(now_utc):
            dq_warnings.append(f"Feed de opções há {chain_age_s}s")
        if not eq_15m_real:
            dq_warnings.append("15m das ações aquecendo")
        if spot_sources.get("NQ") == "parity_est" and u in ("MNQ", "NQ"):
            dq_warnings.append("NQ estimado por paridade")
        if spot_sources.get("ES") == "parity_est" and u in ("MES", "ES"):
            dq_warnings.append("ES estimado por paridade")
    if vix_last is None:
        dq_warnings.append("VIX indisponível")
    if iv_atm_missing:
        dq_warnings.append("IV ATM indisponível")

    data_quality = {
        "status": "degraded" if dq_warnings else "ok",
        "valid_contracts": len(recs),
        "total_contracts": total_contracts_raw,
        "valid_pct": valid_pct,
        "chain_age_s": chain_age_s,
        "macro_age_s": macro_age_s,
        "warnings": dq_warnings,
    }

    return {
        "timestamp": now_utc.isoformat(),
        "ticker": tk,
        "unit": display_unit,
        "basis": basis,
        "unit_transforms": unit_transforms,
        "stream": stream_status,
        "data_quality": data_quality,
        "kpis": {
            "spot": display_spot,
            "vwap": vwap,
            "regime": regime_label,
            "net_gex": round(exp0.total_net_gex, 2),
            "net_vex": round(exp14.total_net_vex, 2),
            "net_cex": round(exp14.total_net_cex, 2),
            "flip_live": flip_d,
            "flip_pub": flip_pub,
            "flip_dist_live": flip_dist_live,
            "flip_dist_pub": flip_dist_pub,
            "macro_bias": {
                "m1": roro_1m["regime"],
                "m5": roro_5m["regime"],
                "m15": roro["regime"],
            },
            "roro": roro,
            "tech_leadership_pp": tech_lead,
            "tech_leadership_15m_pp": tech_lead_15m,
            "tech_leadership_5m_pp": tech_lead_5m,
            "ndx_pct": round(ndx_ret * 100.0, 2),
            "spx_pct": round(spx_ret * 100.0, 2),
            "vix_last": vix_last,
            "vix_day_pct": round(_macro_d1_pct(vix_pts), 2) if vix_pts else None,
        },
        "levels": {
            "cw_14d": cw14_d,
            "cw_0dte": cw0_d,
            "g_plus": gp_d,
            "gamma_flip": flip_d,
            "flip_zone_low": flip_zone_low_d,
            "flip_zone_high": flip_zone_high_d,
            "flip_14d": flip_14d_d,
            "max_pain": mp0_d,
            "g_minus": gm_d,
            "pw_0dte": pw0_d,
            "pw_14d": pw14_d,
            "cw_14d_gex": (
                round(float(exp14.call_gex[int(np.argmin(np.abs(exp14.strikes - cw14_native)))]), 2)
                if cw14_native is not None and exp14.strikes.size > 0
                else None
            ),
            "cw_0dte_gex": (
                round(float(exp0.call_gex[int(np.argmin(np.abs(exp0.strikes - cw0_native)))]), 2)
                if cw0_native is not None and exp0.strikes.size > 0
                else None
            ),
            "pw_0dte_gex": (
                round(float(exp0.put_gex[int(np.argmin(np.abs(exp0.strikes - pw0_native)))]), 2)
                if pw0_native is not None and exp0.strikes.size > 0
                else None
            ),
            "pw_14d_gex": (
                round(float(exp14.put_gex[int(np.argmin(np.abs(exp14.strikes - pw14_native)))]), 2)
                if pw14_native is not None and exp14.strikes.size > 0
                else None
            ),
            "cw_geral": cw_geral_d,
            "pw_geral": pw_geral_d,
            "cw_vol": cw_vol_d,
            "pw_vol": pw_vol_d,
            "qqq_spot": round(qqq_spot, 2),
            "ndx_spot": round(ndx_spot, 2),
            "spy_spot": round(spy_spot, 2),
            "spx_spot": round(spx_spot, 2),
            "ratio_nq_chain": ratio_nq,
        },
        "mex_execution": {
            "brt_time": mex_rules["brt_time"],
            "disable_0dte": mex_rules["disable_0dte"],
            "window_blocked": mex_rules["window_blocked"],
            "news_blocked": mex_rules["news_blocked"],
            "active_news": mex_rules["active_news"],
            "blocked_reasons": mex_rules["blocked_reasons"],
            "macro_profile": macro_profile,
            "macro_confirmed": roro["regime"] != "Neutro",
            "exit_on_macro_flip": bool(roro.get("regime_transition") or abs(int(roro.get("score_delta", 0))) >= 12),
            "active_wall_state": (
                zones["NO_PRECO"][0]["wall_state"]
                if zones["NO_PRECO"]
                else (
                    zones["ACIMA"][0]["wall_state"]
                    if zones["ACIMA"] and zones["ACIMA"][0]["wall_state"] != "intacta"
                    else (zones["ABAIXO"][0]["wall_state"] if zones["ABAIXO"] else "intacta")
                )
            ),
            "em_source": em_native.get("em_source", "straddle"),
        },
        "day_map": {
            "open": open_d,
            "prev_close": prev_close_d,
            "from_open_pts": round(display_spot - open_d, 2),
            "from_open_pct": round(((display_spot / open_d) - 1.0) * 100.0, 2) if open_d > 0 else 0.0,
            "em_08": em_08_d,
            "sigma_day": sigma_day_d,
            "em_covered_pct": em_native["em_covered_pct"],
            "straddle_remaining": straddle_d,
            "overnight_high": float(_px(ov_hi)),
            "overnight_low": float(_px(ov_lo)),
            "flip_pub": flip_pub,
            "flip_live": flip_d,
            "flip_sigma": round(sigma_distance(flip_d, display_spot, sigma_day_d), 2) if flip_d is not None else 0.0,
        },
        "zones": zones,
        "comparison": comparison,
        "published_label": pub_snap.get("frozen_label", "OFICIAL (11:25)"),
        "breadth": breadth,
        "macro_direction": macro_direction,
        "macro_readings": macro_readings,
        "synthetic_macro": synthetic_macro,
        "gex_by_strike": gex_by_strike,
        "sessions": sessions_out,
        "gex_by_expiry_matrix": {
            "dtes": dtes_avail,
            "rows": matrix_rows,
        },
        "beyond_gex": {
            "kpis": {
                "iv_atm_pct": round(iv_atm * 100.0, 1),
                "skew_25d": skew_25,
                "term_ratio": term_ratio,
                "pcr_oi": pcr_oi,
                "pcr_vol": pcr_vol,
                "net_dex": round(exp14.total_net_dex, 2),
                "net_vex": round(exp14.total_net_vex, 2),
                "net_cex": round(exp14.total_net_cex, 2),
            },
            "surface_by_expiry": surface_rows,
            "exposures_by_price": exp_by_price,
            "flow_of_day": flow_rows,
        },
        "candles_m1": chart_bars,
        "iv_band": _build_iv_band_payload(tk, iv_atm, prev_close_d, open_d, st, surface_rows),
        "secondary_conversion": secondary_conv,
    }


def _build_iv_band_payload(tk: str, iv_atm_0dte: float, prev_close_d: float, open_d: float, st, surface_rows: list[dict]) -> dict:
    iv_30 = None
    iv_src = "0dte_fallback"
    with st._lock:
        iv_30 = st.iv_30d.get(tk)
        iv_hist = list(st.iv_history.get(tk, []))
    if iv_30 is None and not config.is_demo():
        iv_30 = WORKER.fetch_30d_iv_atm(tk)
        with st._lock:
            iv_hist = list(st.iv_history.get(tk, []))
    if len(iv_hist) < 2 and not config.is_demo():
        try:
            db_hist = get_history_db().get_iv_history(tk, limit=90)
            if db_hist:
                iv_hist = db_hist
        except Exception:
            pass
    if iv_30 is not None and iv_30 > 0:
        iv_src = "demo_30d" if config.is_demo() else "schwab_30d_interp"
    elif surface_rows:
        # Fallback: longest available expiry IV from the active chain surface
        iv_30 = float(surface_rows[-1]["iv_atm_pct"]) / 100.0
        iv_src = "chain_term_fallback"
    else:
        iv_30 = iv_atm_0dte
    if not iv_hist:
        iv_hist = [{"ts": datetime.now(BRT).strftime("%H:%M"), "iv_30d_pct": round(iv_30 * 100.0, 2)}]
    return {
        "iv_atm_30d_pct": round(float(iv_30) * 100.0, 2),
        "iv_atm_0dte_pct": round(float(iv_atm_0dte) * 100.0, 2),
        "iv_source": iv_src,
        "prev_close": prev_close_d,
        "open": open_d,
        "iv_history": iv_hist,
    }


@router.get("/api/dashboard/state")
def dashboard_state(
    ticker: str = Query("NDX"),
    unit: str = Query("NDX"),
    positions: str = Query("oi", pattern="^(oi|oi_vol)$"),
):
    return _build_dashboard_state(ticker=ticker, unit=unit, positions=positions)


@router.get("/api/dashboard/sparklines")
def dashboard_sparklines(window: str = Query("4h", pattern="^(1h|4h|24h)$")):
    win_sec = {"1h": 3600, "4h": 14400, "24h": 86400}[window]
    cutoff_dt = datetime.now(timezone.utc) - timedelta(seconds=win_sec)
    cutoff_iso = cutoff_dt.isoformat()
    st = WORKER.state
    with st._lock:
        out = {}
        for key, meta in st.cfg["macro_proxies"].items():
            all_pts = st.macro_history.get(key, [])
            pts = [p for p in all_pts if str(p.get("ts", "")) >= cutoff_iso]
            if len(pts) < 4:
                fallback_n = {"1h": 12, "4h": 48, "24h": 288}[window]
                pts = all_pts[-fallback_n:]
            out[key] = {
                "label": meta["label"],
                "proxy": meta["symbol"],
                "invert": meta["invert"],
                "points": pts,
                "last": pts[-1]["value"] if pts else None,
                "change_pct": round((pts[-1]["value"] / pts[0]["value"] - 1.0) * 100.0, 2) if len(pts) >= 2 and pts[0]["value"] else 0.0,
            }
    return {"window": window, "series": out}


@router.get("/api/dashboard/folego")
def dashboard_folego(ticker: str = Query("NDX")):
    st = WORKER.state
    tk = ticker.upper()
    with st._lock:
        bars = list(st.candles_m1.get(tk, st.candles_m1.get("NDX", [])))
        h1_bars = list(getattr(st, "candles_h1", {}).get(tk, []))
    agg_1h = _aggregate_candles(bars, 60)
    agg_4h = _aggregate_candles(bars, 240)
    if len(h1_bars) > len(agg_1h):
        closed_h1 = h1_bars[:-1] if len(h1_bars) > 1 else h1_bars
        agg_1h = closed_h1
    if len(h1_bars) >= 40:
        h1_to_4h = _aggregate_candles(h1_bars, 240)
        if len(h1_to_4h) > len(agg_4h):
            agg_4h = h1_to_4h
    by_tf = {
        "5m": _aggregate_candles(bars, 5),
        "15m": _aggregate_candles(bars, 15),
        "1h": agg_1h,
        "4h": agg_4h,
    }
    return {"ticker": tk, "rows": analyze_all_timeframes(by_tf)}


@router.get("/api/dashboard/whatif")
def dashboard_whatif(
    ticker: str = Query("NDX"),
    positions: str = Query("oi", pattern="^(oi|oi_vol)$"),
):
    from gexlab import service
    from gexlab.engine.calendar import time_to_expiry

    st = WORKER.state
    tk = ticker.upper()
    alpha_vol = 0.5 if positions == "oi_vol" else 0.0
    with st._lock:
        chain_map = st.chains.get(tk) or st.chains.get("NDX") or {}
        valid_recs = [
            r
            for r in chain_map.values()
            if getattr(r, "valid", True) and r.iv > 0
        ]
        recs = [r for r in valid_recs if r.dte <= 14]
        if not recs:
            recs = valid_recs
        spot = float(st.spots.get(tk, 21240.0 if tk == "NDX" else (5980.0 if tk == "SPX" else 518.0)))

    now_utc = datetime.now(timezone.utc)
    cal = service.get_calendar(now_utc)
    K = np.array([r.strike for r in recs], dtype=float)
    ts = []
    for r in recs:
        t_yr = time_to_expiry(now_utc, r.expiry, getattr(r, "settlement", "PM") or "PM", cal)
        if t_yr <= 0:
            t_yr = max(r.dte / 365.0, 0.25 / 365.0)
        ts.append(t_yr)
    T = np.array(ts, dtype=float)
    sig = np.array([r.iv for r in recs], dtype=float)
    oi = np.array([r.oi for r in recs], dtype=float)
    vol = np.array([r.volume for r in recs], dtype=float)
    ic = np.array([r.is_call for r in recs], dtype=bool)
    return {
        "ticker": tk,
        "spot": spot,
        "positions": positions,
        **compute_whatif_matrix(
            spot,
            K,
            T,
            sig,
            oi,
            ic,
            r=0.0,
            q=0.0,
            volume=vol,
            alpha_vol=alpha_vol,
        ),
    }


@router.get("/api/dashboard/export-tv")
def dashboard_export_tv(ticker: str = Query("NDX"), unit: str = Query("NQ")):
    state = _build_dashboard_state(ticker=ticker, unit=unit)
    lv = state["levels"]
    today_brt = datetime.now(BRT).date()
    tv_str = build_tv_export_string(
        today_brt,
        cw14=lv["cw_14d"],
        cw0=lv["cw_0dte"],
        mp0=lv["max_pain"],
        pw0=lv["pw_0dte"],
        pw14=lv["pw_14d"],
        flip=lv["gamma_flip"],
        gp=lv["g_plus"],
        gm=lv["g_minus"],
        pw=lv["pw_0dte"],
    )
    return {"ticker": ticker.upper(), "unit": unit.upper(), "export_string": tv_str}


class FreezeBody(BaseModel):
    ticker: str = "NDX"
    unit: str = "NDX"
    label: str = "MANUAL"


@router.post("/api/dashboard/snapshot/freeze")
def dashboard_freeze(body: FreezeBody):
    WORKER.state.clear_daily_lock(body.ticker)
    state = _build_dashboard_state(ticker=body.ticker, unit=body.unit)
    lv = state["levels"]
    payload = {
        "cw_14d": lv["cw_14d"],
        "cw_0dte": lv["cw_0dte"],
        "g_plus": lv["g_plus"],
        "gamma_flip": lv["gamma_flip"],
        "max_pain": lv["max_pain"],
        "g_minus": lv["g_minus"],
        "pw_0dte": lv["pw_0dte"],
        "pw_14d": lv["pw_14d"],
        "net_gex": state["kpis"]["net_gex"],
    }
    frozen = SNAPSHOTS.freeze(body.ticker, payload, label=body.label)
    return {"ok": True, "published": frozen, "comparison": SNAPSHOTS.compare(body.ticker)}


@router.get("/api/dashboard/history")
def dashboard_history(
    date: str = Query(..., pattern=r"^\d{4}-\d{2}-\d{2}$"),
    ticker: str | None = Query(None),
):
    rows = get_history_db().get_history(date, ticker)
    events = get_history_db().get_macro_events()
    return {"date": date, "ticker": ticker, "snapshots": rows, "macro_events": events}


@router.websocket("/ws/dashboard")
async def dashboard_ws(websocket: WebSocket):
    await websocket.accept()
    ticker = websocket.query_params.get("ticker", "NDX")
    unit = websocket.query_params.get("unit", "NDX")
    positions = websocket.query_params.get("positions", "oi")
    last_sig: tuple | None = None
    last_sent_at = 0.0
    sent_full = False
    last_bar_count = 0
    try:
        while True:
            st = WORKER.state
            tk = ticker.upper()
            with st._lock:
                lb = st.candles_m1.get(tk, [{}])[-1] if st.candles_m1.get(tk) else {}
                cur_sig = (
                    st.spots.get(tk),
                    st.status.last_ws_msg_ts,
                    st.status.last_rest_poll_ts,
                    len(st.candles_m1.get(tk, [])),
                    lb.get("c"),
                    lb.get("h"),
                    lb.get("l"),
                )
            now_m = asyncio.get_running_loop().time()
            if cur_sig != last_sig or (now_m - last_sent_at) >= 1.5:
                try:
                    payload = await asyncio.to_thread(_build_dashboard_state, ticker=ticker, unit=unit, positions=positions)
                    bars_all = payload.get("candles_m1") or []
                    cur_count = len(bars_all)
                    if sent_full and cur_count >= last_bar_count and (cur_count - last_bar_count) <= 3:
                        payload["candles_m1_delta"] = bars_all[-2:]
                        payload["candles_m1"] = None
                    else:
                        sent_full = True
                    last_bar_count = cur_count
                    await websocket.send_text(json.dumps(payload))
                    last_sig = cur_sig
                    last_sent_at = now_m
                except WebSocketDisconnect:
                    return
                except Exception:
                    pass
            await asyncio.sleep(0.25)
    except WebSocketDisconnect:
        return
