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
        assert len(j["breadth"]["sectors"]) == 5
        assert len(j["breadth"]["heatmap"]) == 29

        # Secondary asset GLD -> XAU
        r_gld = client.get("/api/dashboard/state?ticker=GLD")
        assert r_gld.status_code == 200
        assert r_gld.json()["secondary_conversion"]["asset"] == "XAU"

        r_sp = client.get("/api/dashboard/sparklines?window=4h")
        assert r_sp.status_code == 200
        assert set(r_sp.json()["series"].keys()) == {"DXY", "US02", "US10", "USDJPY", "VIX"}

        r_fol = client.get("/api/dashboard/folego?ticker=NDX")
        assert r_fol.status_code == 200
        assert [row["timeframe"] for row in r_fol.json()["rows"]] == ["5m", "15m", "1h", "4h"]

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
