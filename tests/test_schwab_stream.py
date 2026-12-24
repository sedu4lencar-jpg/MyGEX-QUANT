import time

from gexlab.sources.schwab_stream import HybridMarketState, MAX_STREAM_CONTRACTS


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
