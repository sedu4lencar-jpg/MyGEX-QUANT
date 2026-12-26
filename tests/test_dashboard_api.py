from fastapi.testclient import TestClient

from gexlab.api import app


def test_dashboard_endpoints_demo_mode(monkeypatch):
    monkeypatch.setenv("GEXLAB_DEMO", "1")
    with TestClient(app, base_url="http://127.0.0.1:8240") as client:
        r = client.get("/api/dashboard/state?ticker=NDX&unit=NQ")
        assert r.status_code == 200
        j = r.json()
        assert j["ticker"] == "NDX"
        assert j["unit"] == "NQ"
        assert "kpis" in j and "levels" in j and "zones" in j
        assert "iv_band" in j
        assert j["iv_band"]["iv_atm_30d_pct"] > 0
        assert j["iv_band"]["iv_atm_0dte_pct"] > 0
        assert len(j["iv_band"]["iv_history"]) >= 10
        assert len(j["breadth"]["sectors"]) == 5
        assert len(j["breadth"]["heatmap"]) == 29
        assert "weighted_avg_pct" in j["breadth"]
        assert len(j["breadth"]["semis_vs_nq"]["series"]) >= 10
        assert len(j["breadth"]["megacaps_vs_nq"]["series"]) >= 10
        assert "m15_pct" in j["breadth"]["megacaps"]["items"][0]
        assert j["kpis"]["roro"]["min_score"] == -100 and j["kpis"]["roro"]["max_score"] == 100
        assert j["kpis"]["roro"]["score"] == sum(c["contribution"] for c in j["kpis"]["roro"]["contributions"])
        assert "tech_leadership_15m_pp" in j["kpis"] and "tech_leadership_5m_pp" in j["kpis"]

        # QQQ -> MNQ unit conversion keeps call_wall >= put_wall and exposes Flip Zone
        r_mnq = client.get("/api/dashboard/state?ticker=QQQ&unit=MNQ")
        assert r_mnq.status_code == 200
        jm = r_mnq.json()
        assert jm["unit"] == "MNQ"
        assert jm["kpis"]["spot"] > 10000
        assert jm["levels"]["cw_0dte"] >= jm["levels"]["pw_0dte"]
        assert "flip_zone_low" in jm["levels"] and "flip_zone_high" in jm["levels"] and "flip_14d" in jm["levels"]

        r_map = client.get("/api/map?ticker=QQQ")
        assert r_map.status_code == 200
        slv = r_map.json().get("structural_levels")
        assert slv is not None
        assert slv["call_wall"] >= slv["put_wall"]

        # Secondary asset GLD -> XAU
        r_gld = client.get("/api/dashboard/state?ticker=GLD")
        assert r_gld.status_code == 200
        assert r_gld.json()["secondary_conversion"]["asset"] == "XAU"

        r_sp = client.get("/api/dashboard/sparklines?window=4h")
        assert r_sp.status_code == 200
        assert set(r_sp.json()["series"].keys()) == {"DXY", "US02", "US10", "USDJPY", "VIX"}

        r_fol = client.get("/api/dashboard/folego?ticker=NDX")
        assert r_fol.status_code == 200
        rows_fol = r_fol.json()["rows"]
        assert [row["timeframe"] for row in rows_fol] == ["5m", "15m", "1h", "4h"]
        assert all(row["candles"] >= 1 for row in rows_fol)
        assert len(j["breadth"].get("sector_series") or []) >= 1
        assert "spot_sources" in j["stream"]

        r_wf = client.get("/api/dashboard/whatif?ticker=NDX")
        assert r_wf.status_code == 200
        assert len(r_wf.json()["matrix"]) == 5

        r_tv = client.get("/api/dashboard/export-tv?ticker=NDX&unit=NQ")
        assert r_tv.status_code == 200
        assert r_tv.json()["export_string"].startswith("NQ_MAP=")

        r_fr = client.post("/api/dashboard/snapshot/freeze", json={"ticker": "NDX", "unit": "NQ"})
        assert r_fr.status_code == 200
        assert r_fr.json()["ok"] is True

        r_hist = client.get("/api/dashboard/history?date=2026-12-24&ticker=NDX")
        assert r_hist.status_code == 200
        assert "snapshots" in r_hist.json()


def test_aggregate_candles_aligns_by_time_bucket():
    from gexlab.api.routes_dashboard import _aggregate_candles
    # Bars separated by an overnight gap must never merge into the same 1h bucket,
    # and the open forming bucket (hour B) is dropped so only closed candles remain.
    bars = [
        {"time": 1700002800, "o": 100.0, "h": 102.0, "l": 99.0, "c": 101.0},  # hour A
        {"time": 1700002860, "o": 101.0, "h": 103.0, "l": 100.0, "c": 102.0}, # hour A
        {"time": 1700060400, "o": 110.0, "h": 112.0, "l": 109.0, "c": 111.0}, # hour B (forming)
        {"time": 1700060460, "o": 111.0, "h": 113.0, "l": 110.0, "c": 112.0}, # open bar
    ]
    agg = _aggregate_candles(bars, 60)
    assert len(agg) == 1
    assert agg[0]["o"] == 100.0 and agg[0]["c"] == 102.0


def test_dashboard_state_data_quality_and_nullable_vix(monkeypatch):
    from fastapi.testclient import TestClient
    from gexlab import config
    from gexlab.api import app
    from gexlab.sources.schwab_stream import WORKER

    monkeypatch.setenv("GEXLAB_DEMO", "1")
    with WORKER.state._lock:
        WORKER.state._init_demo_universe()
    client = TestClient(app, base_url="http://127.0.0.1:8240")

    r = client.get("/api/dashboard/state?ticker=QQQ&unit=QQQ&positions=oi_vol")
    assert r.status_code == 200
    body = r.json()
    dq = body["data_quality"]
    assert dq["status"] == "ok"
    assert dq["total_contracts"] > 0
    assert 0 < dq["valid_contracts"] <= dq["total_contracts"]
    assert dq["valid_pct"] == round((dq["valid_contracts"] / dq["total_contracts"]) * 100.0, 1)
    assert dq["warnings"] == []
    assert body["kpis"]["vix_last"] is not None

    with WORKER.state._lock:
        saved_vix = list(WORKER.state.macro_history.get("VIX", []))
        WORKER.state.macro_history["VIX"] = []
    try:
        r2 = client.get("/api/dashboard/state?ticker=QQQ&unit=QQQ&positions=oi")
        assert r2.status_code == 200
        b2 = r2.json()
        assert b2["kpis"]["vix_last"] is None
        assert b2["data_quality"]["status"] == "degraded"
        assert "VIX indisponível" in b2["data_quality"]["warnings"]
    finally:
        with WORKER.state._lock:
            WORKER.state.macro_history["VIX"] = saved_vix


def test_dashboard_whatif_coherence_positions_and_valid_filter(monkeypatch):
    from datetime import datetime, timezone
    import numpy as np
    from fastapi.testclient import TestClient
    from gexlab import config, service
    from gexlab.api import app
    from gexlab.core.greeks import compute_exposures
    from gexlab.engine.calendar import time_to_expiry
    from gexlab.sources.schwab_stream import WORKER

    monkeypatch.setenv("GEXLAB_DEMO", "1")
    with WORKER.state._lock:
        WORKER.state._init_demo_universe()
        recs = [
            rec
            for rec in WORKER.state.chains["QQQ"].values()
            if getattr(rec, "valid", True) and rec.iv > 0 and rec.dte <= 14
        ]
        spot = float(WORKER.state.spots["QQQ"])
        assert any(rec.volume > 0 for rec in recs)

    client = TestClient(app, base_url="http://127.0.0.1:8240")

    r_oi = client.get("/api/dashboard/whatif?ticker=QQQ&positions=oi")
    r_ov = client.get("/api/dashboard/whatif?ticker=QQQ&positions=oi_vol")
    assert r_oi.status_code == 200 and r_ov.status_code == 200
    d_oi = r_oi.json()
    d_ov = r_ov.json()

    assert d_oi["positions"] == "oi"
    assert d_ov["positions"] == "oi_vol"
    si = d_oi["spot_shocks_pct"].index(0.0)
    ii = d_oi["iv_shocks_pts"].index(0.0)
    gex_oi_center = d_oi["matrix"][si][ii]["net_gex"]
    gex_ov_center = d_ov["matrix"][si][ii]["net_gex"]
    assert gex_oi_center != gex_ov_center

    now_utc = datetime.now(timezone.utc)
    cal = service.get_calendar(now_utc)
    K = np.array([rec.strike for rec in recs], dtype=float)
    T = np.array(
        [
            t if (t := time_to_expiry(now_utc, rec.expiry, rec.settlement, cal)) > 0 else max(rec.dte / 365.0, 0.25 / 365.0)
            for rec in recs
        ],
        dtype=float,
    )
    sig = np.array([rec.iv for rec in recs], dtype=float)
    oi = np.array([rec.oi for rec in recs], dtype=float)
    vol = np.array([rec.volume for rec in recs], dtype=float)
    ic = np.array([rec.is_call for rec in recs], dtype=bool)

    exp_oi = compute_exposures(spot, K, T, sig, oi, ic, r=0.0, q=0.0, volume=vol, alpha_vol=0.0)
    exp_ov = compute_exposures(spot, K, T, sig, oi, ic, r=0.0, q=0.0, volume=vol, alpha_vol=0.5)
    assert abs(gex_oi_center - exp_oi.total_net_gex) / max(abs(exp_oi.total_net_gex), 1.0) < 1e-4
    assert abs(gex_ov_center - exp_ov.total_net_gex) / max(abs(exp_ov.total_net_gex), 1.0) < 1e-4

    # Marking a contract with large OI invalid must exclude it from What-If
    top_rec = max(recs, key=lambda rec: rec.oi)
    top_rec.valid = False
    try:
        r_oi_after = client.get("/api/dashboard/whatif?ticker=QQQ&positions=oi").json()
        assert r_oi_after["matrix"][si][ii]["net_gex"] != gex_oi_center
    finally:
        top_rec.valid = True


def test_fetch_yahoo_rotation_history(monkeypatch):
    from datetime import datetime, timezone
    from gexlab.sources import free_realtime

    t0 = int(datetime(2026, 12, 23, 14, 30, tzinfo=timezone.utc).timestamp())
    fake_bars = {
        "NVDA": {"prev_close": 100.0, "bars": [{"time": t0 + 300 * i, "c": 100.0 + 0.5 * i} for i in range(6)]},
        "AAPL": {"prev_close": 200.0, "bars": [{"time": t0 + 300 * i, "c": 200.0 + 0.2 * i} for i in range(6)]},
        "^NDX": {"prev_close": 20000.0, "bars": [{"time": t0 + 300 * i, "c": 20000.0 + 20.0 * i} for i in range(6)]},
    }
    monkeypatch.setattr(
        free_realtime,
        "fetch_yahoo_history",
        lambda sym, interval="5m", range_str="2d": fake_bars.get(sym, {"bars": []}),
    )

    pts = free_realtime.fetch_yahoo_rotation_history(
        semis_weights={"NVDA": 10.0},
        megacaps=["NVDA", "AAPL"],
    )
    assert len(pts) == 6
    # Last bar (i=5): NVDA +2.5%, AAPL +0.5%, avg mega +1.5%, NDX +0.5% -> semis_vs_nq=+2.0, mega_vs_nq=+1.0
    assert pts[-1]["semis_vs_nq"] == 2.0
    assert pts[-1]["megacaps_vs_nq"] == 1.0


