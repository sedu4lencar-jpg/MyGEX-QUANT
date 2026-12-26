import time
from types import SimpleNamespace

from gexlab.sources.schwab_stream import HybridMarketState, MAX_STREAM_CONTRACTS, SchwabStreamWorker


def test_hot_contract_limit_and_resubscribe_cooldown():
    st = HybridMarketState(demo=True)
    hot = st.select_hot_contracts("NDX", 21240.0, max_contracts=MAX_STREAM_CONTRACTS)
    assert 0 < len(hot) <= MAX_STREAM_CONTRACTS

    # Initial resubscribe should trigger
    now = time.time()
    assert st.should_resubscribe(21240.0, 200.0, now_ts=now) is True
    st.anchor_spot = 21240.0
    st.last_resub_ts = now

    # Within 10s cooldown -> False even on large move
    assert st.should_resubscribe(21400.0, 200.0, now_ts=now + 3.0) is False

    # After cooldown, small move <= 0.25 * sigma -> False
    assert st.should_resubscribe(21260.0, 200.0, now_ts=now + 12.0) is False

    # After cooldown, move > 0.25 * sigma -> True
    assert st.should_resubscribe(21310.0, 200.0, now_ts=now + 12.0) is True


def test_ws_tick_lee_ready_accumulation():
    st = HybridMarketState(demo=True)
    sym = next(iter(st.chains["NDX"].keys()))
    rec = st.chains["NDX"][sym]
    rec.prev_volume = 100.0
    rec.delta_volume = 0.0
    st.apply_ws_option_tick(sym, bid=10.0, ask=10.20, last=10.18, iv=0.22, volume=150.0)
    assert rec.delta_volume == 50.0
    st.apply_ws_option_tick(sym, bid=10.0, ask=10.20, last=10.02, iv=0.22, volume=170.0)
    assert rec.delta_volume == 30.0


def test_m1_tick_does_not_spike_across_session_gap():
    st = HybridMarketState(demo=False)
    cur_ts = (int(time.time()) // 60) * 60
    st.candles_m1["QQQ"] = [{"time": cur_ts - 16 * 3600, "o": 676.0, "h": 676.1, "l": 675.9, "c": 676.05, "v": 100}]
    st._upsert_m1_tick("QQQ", 681.91)
    bar = st.candles_m1["QQQ"][-1]
    assert bar["time"] == cur_ts
    assert bar["o"] == 681.91 and bar["l"] == 681.91 and bar["h"] == 681.91 and bar["c"] == 681.91

    st.candles_m1["QQQ"] = [{"time": cur_ts - 60, "o": 681.5, "h": 681.8, "l": 681.4, "c": 681.75, "v": 50}]
    st._upsert_m1_tick("QQQ", 682.10)
    bar2 = st.candles_m1["QQQ"][-1]
    assert bar2["o"] == 681.75 and bar2["c"] == 682.10


def test_can_stream_detects_401_without_starting_streamer():
    worker = SchwabStreamWorker(HybridMarketState(demo=False))
    fake_client = SimpleNamespace(preferences=lambda: SimpleNamespace(ok=False, status_code=401, json=lambda: {}))
    ok, msg = worker._can_stream(fake_client)
    assert ok is False
    assert msg is not None and "401" in msg

    ok_client = SimpleNamespace(preferences=lambda: SimpleNamespace(ok=True, status_code=200, json=lambda: {"streamerInfo": [{"streamerSocketUrl": "wss://x"}]}))
    ok2, msg2 = worker._can_stream(ok_client)
    assert ok2 is True and msg2 is None


def test_wall_spot_hysteresis_ignores_penny_wiggles():
    st = HybridMarketState(demo=False)
    t0 = 1_700_000_000.0
    assert st.get_wall_spot("QQQ", 681.99, strike_step=1.0, now_ts=t0) == 681.99
    # Oscillating 681.99 <-> 682.01 across strike 682.00 stays latched at 681.99
    assert st.get_wall_spot("QQQ", 682.01, strike_step=1.0, now_ts=t0 + 1.0) == 681.99
    assert st.get_wall_spot("QQQ", 682.05, strike_step=1.0, now_ts=t0 + 5.0) == 681.99
    # Large move before 60s cooldown also stays latched
    assert st.get_wall_spot("QQQ", 684.50, strike_step=1.0, now_ts=t0 + 30.0) == 681.99
    # Confirmed move >= max(0.75 * step, 0.2% * spot) after 60s updates cleanly
    assert st.get_wall_spot("QQQ", 684.50, strike_step=1.0, now_ts=t0 + 65.0) == 684.50


def test_stabilize_daily_levels_locks_until_relevant_shift():
    import numpy as np
    from gexlab.core.greeks import compute_exposures

    st = HybridMarketState(demo=False)
    t0 = 1_700_000_000.0
    strikes = np.array([675.0, 680.0, 683.0, 685.0])
    K = np.concatenate([strikes, strikes])
    ic = np.array([True] * 4 + [False] * 4)
    T = np.full(8, 1.0 / 365.0)
    sig = np.full(8, 0.18)

    # Initial lock: Put wall 675, Call wall 685, flip 674.8
    oi1 = np.array([500.0, 2000.0, 6000.0, 12000.0, 15000.0, 4000.0, 1000.0, 200.0])
    exp1 = compute_exposures(682.0, K, T, sig, oi1, ic)
    lv1 = st.stabilize_daily_levels("QQQ", "oi", "2026-12-24", 682.0, 1.0, exp1, exp1, 674.8, now_ts=t0)
    assert lv1["cw_0dte"] == 685.0 and lv1["pw_0dte"] == 675.0 and lv1["gamma_flip"] == 674.8

    # Minor change (683 only +10% stronger than 685) stays locked even after 10 minutes
    oi_minor = np.array([500.0, 2000.0, 13200.0, 12000.0, 15000.0, 16000.0, 1000.0, 200.0])
    exp_minor = compute_exposures(682.2, K, T, sig, oi_minor, ic)
    lv2 = st.stabilize_daily_levels("QQQ", "oi", "2026-12-24", 682.2, 1.0, exp_minor, exp_minor, 675.1, now_ts=t0 + 600.0)
    assert lv2["cw_0dte"] == 685.0 and lv2["pw_0dte"] == 675.0 and lv2["gamma_flip"] == 674.8

    # Dominant shift (+50% stronger at 683 & 680) after >= 300s unlocks cleanly
    oi_dom = np.array([500.0, 2000.0, 20000.0, 12000.0, 15000.0, 25000.0, 1000.0, 200.0])
    exp_dom = compute_exposures(681.5, K, T, sig, oi_dom, ic)
    lv3 = st.stabilize_daily_levels("QQQ", "oi", "2026-12-24", 681.5, 1.0, exp_dom, exp_dom, 677.5, now_ts=t0 + 600.0)
    assert lv3["cw_0dte"] == 683.0 and lv3["pw_0dte"] == 680.0 and lv3["gamma_flip"] == 677.5


def test_demo_universe_seeds_qqq_spy_m1_candles():
    st = HybridMarketState(demo=True)
    for tk in ("NDX", "QQQ", "SPX", "SPY", "GLD", "SLV", "IBIT"):
        bars = st.candles_m1.get(tk, [])
        assert len(bars) >= 1000, f"{tk} expected >=1000 M1 bars, got {len(bars)}"
        assert any(b["h"] > b["l"] for b in bars[-50:]), f"{tk} bars should not be flat"
        assert tk in st.chains and len(st.chains[tk]) > 0


def test_ensure_ticker_hydrated_fills_when_single_tick_present(monkeypatch):
    st = HybridMarketState(demo=False)
    st._upsert_m1_tick("QQQ", 611.80)
    assert len(st.candles_m1["QQQ"]) == 1
    worker = SchwabStreamWorker(st)
    import gexlab.sources.free_realtime as fr
    import gexlab.sources.schwab as schwab_mod

    monkeypatch.setattr(schwab_mod, "connected", lambda: False)
    sample_bars = [
        {"time": 1_700_000_000 + i * 60, "o": 610.0 + i * 0.1, "h": 610.5 + i * 0.1, "l": 609.5 + i * 0.1, "c": 610.2 + i * 0.1, "v": 1000}
        for i in range(60)
    ]
    monkeypatch.setattr(fr, "fetch_yahoo_history", lambda *a, **kw: {"bars": sample_bars, "price": 615.9, "prev_close": 610.0})
    worker.ensure_ticker_hydrated("QQQ")
    assert len(st.candles_m1["QQQ"]) >= 60


