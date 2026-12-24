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

