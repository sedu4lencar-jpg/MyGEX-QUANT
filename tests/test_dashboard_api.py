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
        assert all(row["candles"] >= 30 for row in rows_fol)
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
    # Bars separated by an overnight gap must never merge into the same 1h bucket
    bars = [
        {"time": 1700002800, "o": 100.0, "h": 102.0, "l": 99.0, "c": 101.0},  # hour A
        {"time": 1700002860, "o": 101.0, "h": 103.0, "l": 100.0, "c": 102.0}, # hour A
        {"time": 1700060400, "o": 110.0, "h": 112.0, "l": 109.0, "c": 111.0}, # hour B (16h later)
        {"time": 1700060460, "o": 111.0, "h": 113.0, "l": 110.0, "c": 112.0}, # open bar
    ]
    agg = _aggregate_candles(bars, 60)
    assert len(agg) == 2
    assert agg[0]["o"] == 100.0 and agg[0]["c"] == 102.0
    assert agg[1]["o"] == 110.0 and agg[1]["c"] == 111.0
