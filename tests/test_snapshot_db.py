from datetime import datetime
from zoneinfo import ZoneInfo

from gexlab.core.snapshot import SnapshotManager
from gexlab.db.timeseries import HistoryDB

BRT = ZoneInfo("America/Sao_Paulo")


def test_snapshot_manager_freeze_and_compare():
    mgr = SnapshotManager()
    t1 = datetime(2026, 12, 24, 11, 26, tzinfo=BRT)
    mgr.update_live("NDX", {"cw_0dte": 21450.0, "pw_0dte": 21050.0, "gamma_flip": 21200.0}, now=t1)
    pub = mgr.get_published("NDX")
    assert pub is not None
    assert pub["frozen_label"] == "OFICIAL (11:25)"

    t2 = datetime(2026, 12, 24, 12, 0, tzinfo=BRT)
    mgr.update_live("NDX", {"cw_0dte": 21500.0, "pw_0dte": 21050.0, "gamma_flip": 21220.0}, now=t2)
    cmp_rows = mgr.compare("NDX")
    cw_row = next(r for r in cmp_rows if r["key"] == "cw_0dte")
    assert cw_row["published"] == 21450.0
    assert cw_row["live"] == 21500.0
    assert cw_row["delta"] == 50.0


def test_history_db_roundtrip(tmp_path):
    db = HistoryDB(tmp_path / "test_history.db")
    db.insert_snapshot(
        timestamp="2026-12-24T14:30:00+00:00",
        ticker="NDX",
        spot=21200.0,
        iv_atm=0.20,
        net_gex=1500000.0,
        gamma_flip=21150.0,
        cw_0dte=21450.0,
        pw_0dte=21000.0,
        roro_score=4,
    )
    rows = db.get_history("2026-12-24", "NDX")
    assert len(rows) == 1
    assert rows[0]["spot"] == 21200.0

    db.insert_macro_event(
        event_date="2026-12-18",
        event_type="CPI",
        consensus=2.7,
        actual=2.6,
        ret_5m=0.45,
        ret_30m=0.80,
        ret_1d=1.10,
    )
    ev = db.get_macro_events("CPI")
    assert len(ev) == 1
    assert ev[0]["actual"] == 2.6

    db.save_published_snapshot("2026-12-24", "qqq", "OFICIAL (11:25)", {"cw_0dte": 615.0, "frozen_label": "OFICIAL (11:25)"})
    loaded = db.load_published_snapshot("2026-12-24", "QQQ")
    assert loaded is not None and loaded["cw_0dte"] == 615.0

    db.upsert_iv_point("QQQ", "2026-12-23", 18.4, source="yahoo_vol_idx")
    db.upsert_iv_point("QQQ", "2026-12-24 11:30", 17.9, source="schwab_30d_interp")
    iv_hist = db.get_iv_history("QQQ", limit=10)
    assert len(iv_hist) == 2
    assert iv_hist[0]["iv_30d_pct"] == 18.4
    assert iv_hist[1]["iv_30d_pct"] == 17.9
