from datetime import datetime, timezone

from fastapi.testclient import TestClient

from gexlab.analytics.breadth import compute_roro_score
from gexlab.api import app
from gexlab.core.greeks import compute_expected_move
from gexlab.core.snapshot import SnapshotManager
from gexlab.core.zones import cluster_key_zones
from gexlab.engine.calendar import mex_time_rules


def test_roro_gold_vs_nasdaq_profiles_and_derivative():
    m15 = {
        "SPX": [6000.0, 6010.0],
        "VIX": [16.0, 15.2],
        "USDJPY": [154.0, 154.4],
        "US10": [4.40, 4.30],
        "US02": [4.25, 4.18],
        "DXY": [106.0, 105.4],
    }
    d1 = {k: [v[0] * 0.995, v[0], v[1]] for k, v in m15.items()}

    nasdaq = compute_roro_score(m15, d1, profile="nasdaq", prev_score=-10)
    assert nasdaq["profile"] == "nasdaq"
    assert [c["asset"] for c in nasdaq["contributions"]] == ["SPX", "VIX", "USDJPY", "US10", "DXY"]
    assert nasdaq["score_delta"] == nasdaq["score"] - (-10)

    m15_gold = {
        "US10": [4.40, 4.30],
        "US02": [4.25, 4.18],
        "DXY": [106.0, 105.4],
        "USDJPY": [154.0, 153.2],
        "VIX": [16.0, 17.2],
    }
    d1_gold = {
        "US10": [4.45, 4.40, 4.30],
        "US02": [4.30, 4.25, 4.18],
        "DXY": [106.4, 106.0, 105.4],
        "USDJPY": [154.6, 154.0, 153.2],
        "VIX": [15.5, 16.0, 17.2],
    }
    gold = compute_roro_score(m15_gold, d1_gold, profile="gold", prev_score=5)
    assert gold["profile"] == "gold"
    assert all(c["asset"] != "SPX" for c in gold["contributions"])
    assert gold["score"] > 0


def test_expected_move_iv_atm_fallback_when_no_valid_straddle():
    em = compute_expected_move(spot=500.0, call_atm_price=5.0, put_atm_price=5.0, iv_atm=0.16, has_valid_straddle=False)
    assert em["em_source"] == "iv_atm"
    assert em["sigma_day"] > 0
    assert abs(em["em_08"] - round(0.8 * em["straddle"], 2)) <= 0.02


def test_mex_time_rules_0dte_cutoff_windows_and_news():
    # 18:30 BRT = 21:30 UTC -> disable_0dte=True
    dt_after_18 = datetime(2026, 12, 23, 21, 30, tzinfo=timezone.utc)
    r1 = mex_time_rules(dt_after_18)
    assert r1["disable_0dte"] is True

    # 11:30 BRT = 14:30 UTC -> NY open blocked + news blocked
    dt_1130 = datetime(2026, 12, 23, 14, 30, tzinfo=timezone.utc)
    r2 = mex_time_rules(
        dt_1130,
        economic_events=[{"ts_utc": "2026-12-23T14:32:00Z", "impact": "high", "title": "CPI"}],
    )
    assert r2["disable_0dte"] is False
    assert r2["window_blocked"] is True
    assert r2["news_blocked"] is True
    assert r2["active_news"] == "CPI"


def test_zones_4_layer_confluence_and_3_wall_states():
    levels = {
        "CW 0DTE": 680.0,
        "CW 14d": 680.0,
        "CW Geral": 680.0,
        "CW Vol": 680.0,
        "PW 0DTE": 670.0,
    }
    # Rejection: wicked up to 680.2, closed back below 680
    bars_rej = [{"h": 680.2, "l": 677.0, "c": 678.5}, {"h": 679.2, "l": 677.5, "c": 678.0}]
    z_rej = cluster_key_zones(levels, spot=678.0, sigma_day=2.0, closed_bars=bars_rej)
    assert len(z_rej["ACIMA"][0]["factors"]) == 4
    assert z_rej["ACIMA"][0]["wall_state"] == "rejeicao"

    # Acceptance: 2 consecutive closed bars above 680 + tol
    bars_acc = [{"h": 681.5, "l": 679.8, "c": 681.2}, {"h": 682.0, "l": 680.8, "c": 681.8}]
    z_acc = cluster_key_zones(levels, spot=681.8, sigma_day=2.0, closed_bars=bars_acc)
    assert z_acc["ABAIXO"][0]["wall_state"] == "aceitacao"


def test_snapshot_allow_freeze_guard():
    mgr = SnapshotManager(persist=False)
    t_freeze = datetime(2026, 12, 23, 14, 30, tzinfo=timezone.utc)  # 11:30 BRT
    mgr.update_live("QQQ", {"cw_0dte": 680.0}, now=t_freeze, allow_freeze=False)
    assert mgr.get_published("QQQ") is None
    mgr.update_live("QQQ", {"cw_0dte": 681.0}, now=t_freeze, allow_freeze=True)
    assert mgr.get_published("QQQ")["cw_0dte"] == 681.0


def test_dashboard_mex_execution_and_4_wall_layers(monkeypatch):
    monkeypatch.setenv("GEXLAB_DEMO", "1")
    with TestClient(app, base_url="http://127.0.0.1:8240") as client:
        r = client.get("/api/dashboard/state?ticker=QQQ&unit=QQQ")
        assert r.status_code == 200
        j = r.json()
        assert "cw_geral" in j["levels"] and "pw_geral" in j["levels"]
        assert "cw_vol" in j["levels"] and "pw_vol" in j["levels"]
        mx = j["mex_execution"]
        assert mx["macro_profile"] == "nasdaq"
        assert mx["active_wall_state"] in ("intacta", "testando", "rejeicao", "rompimento", "aceitacao")
