"""SQLite time-series persistence (data/history.db) for 1-minute GEX/macro snapshots
and macro_events (CPI/NFP/PPI).
"""
from __future__ import annotations

import sqlite3
import threading
from datetime import datetime, timezone
from pathlib import Path

from gexlab import config

DEFAULT_DB_PATH = Path(config.ROOT) / "data" / "history.db"


class HistoryDB:
    """Thread-safe SQLite store for 1-minute snapshots and macro events."""

    def __init__(self, db_path: Path | str | None = None) -> None:
        self.path = Path(db_path) if db_path is not None else DEFAULT_DB_PATH
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.Lock()
        self._init_schema()

    def _connect(self) -> sqlite3.Connection:
        con = sqlite3.connect(str(self.path), timeout=10.0)
        con.row_factory = sqlite3.Row
        return con

    def _init_schema(self) -> None:
        with self._lock, self._connect() as con:
            con.execute(
                """
                CREATE TABLE IF NOT EXISTS snapshots_1m (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    timestamp TEXT NOT NULL,
                    session_date TEXT NOT NULL,
                    ticker TEXT NOT NULL,
                    spot REAL NOT NULL,
                    iv_atm REAL,
                    net_gex REAL,
                    net_vex REAL,
                    net_cex REAL,
                    gamma_flip REAL,
                    cw_0dte REAL,
                    pw_0dte REAL,
                    roro_score INTEGER
                )
                """
            )
            con.execute(
                "CREATE INDEX IF NOT EXISTS idx_snapshots_date_ticker ON snapshots_1m (session_date, ticker, timestamp)"
            )
            con.execute(
                """
                CREATE TABLE IF NOT EXISTS macro_events (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    event_date TEXT NOT NULL,
                    event_type TEXT NOT NULL,
                    consensus REAL,
                    actual REAL,
                    ret_5m REAL,
                    ret_30m REAL,
                    ret_1d REAL
                )
                """
            )
            con.execute(
                """
                CREATE TABLE IF NOT EXISTS published_snapshots (
                    session_date TEXT NOT NULL,
                    ticker TEXT NOT NULL,
                    label TEXT NOT NULL,
                    payload_json TEXT NOT NULL,
                    updated_at TEXT NOT NULL,
                    PRIMARY KEY (session_date, ticker)
                )
                """
            )
            con.execute(
                """
                CREATE TABLE IF NOT EXISTS iv_history_30d (
                    ticker TEXT NOT NULL,
                    ts TEXT NOT NULL,
                    iv_30d_pct REAL NOT NULL,
                    source TEXT NOT NULL DEFAULT 'schwab',
                    PRIMARY KEY (ticker, ts)
                )
                """
            )
            con.commit()

    def save_published_snapshot(self, session_date: str, ticker: str, label: str, payload: dict) -> None:
        import json
        now_iso = datetime.now(timezone.utc).isoformat()
        with self._lock, self._connect() as con:
            con.execute(
                """
                INSERT INTO published_snapshots (session_date, ticker, label, payload_json, updated_at)
                VALUES (?, ?, ?, ?, ?)
                ON CONFLICT(session_date, ticker) DO UPDATE SET
                    label = excluded.label,
                    payload_json = excluded.payload_json,
                    updated_at = excluded.updated_at
                """,
                (session_date, ticker.upper(), label, json.dumps(payload), now_iso),
            )
            con.commit()

    def load_published_snapshot(self, session_date: str, ticker: str) -> dict | None:
        import json
        with self._lock, self._connect() as con:
            row = con.execute(
                "SELECT payload_json FROM published_snapshots WHERE session_date = ? AND ticker = ?",
                (session_date, ticker.upper()),
            ).fetchone()
        if not row:
            return None
        try:
            return json.loads(row["payload_json"])
        except Exception:
            return None

    def upsert_iv_point(self, ticker: str, ts: str, iv_30d_pct: float, source: str = "schwab") -> None:
        with self._lock, self._connect() as con:
            con.execute(
                """
                INSERT INTO iv_history_30d (ticker, ts, iv_30d_pct, source)
                VALUES (?, ?, ?, ?)
                ON CONFLICT(ticker, ts) DO UPDATE SET
                    iv_30d_pct = excluded.iv_30d_pct,
                    source = excluded.source
                """,
                (ticker.upper(), str(ts), round(float(iv_30d_pct), 2), source),
            )
            con.commit()

    def get_iv_history(self, ticker: str, limit: int = 120) -> list[dict]:
        with self._lock, self._connect() as con:
            rows = con.execute(
                """
                SELECT ts, iv_30d_pct, source FROM iv_history_30d
                WHERE ticker = ?
                ORDER BY ts DESC
                LIMIT ?
                """,
                (ticker.upper(), int(limit)),
            ).fetchall()
        return [{"ts": r["ts"], "iv_30d_pct": float(r["iv_30d_pct"]), "source": r["source"]} for r in reversed(rows)]

    def insert_snapshot(
        self,
        *,
        timestamp: str | datetime,
        ticker: str,
        spot: float,
        iv_atm: float | None = None,
        net_gex: float | None = None,
        net_vex: float | None = None,
        net_cex: float | None = None,
        gamma_flip: float | None = None,
        cw_0dte: float | None = None,
        pw_0dte: float | None = None,
        roro_score: int | None = None,
    ) -> None:
        ts_str = timestamp.isoformat() if isinstance(timestamp, datetime) else str(timestamp)
        session_date = ts_str[:10]
        with self._lock, self._connect() as con:
            con.execute(
                """
                INSERT INTO snapshots_1m (
                    timestamp, session_date, ticker, spot, iv_atm,
                    net_gex, net_vex, net_cex, gamma_flip, cw_0dte, pw_0dte, roro_score
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    ts_str, session_date, ticker.upper(), float(spot),
                    iv_atm, net_gex, net_vex, net_cex, gamma_flip, cw_0dte, pw_0dte, roro_score,
                ),
            )
            con.commit()

    def get_history(self, session_date: str, ticker: str | None = None) -> list[dict]:
        with self._lock, self._connect() as con:
            if ticker:
                rows = con.execute(
                    "SELECT * FROM snapshots_1m WHERE session_date = ? AND ticker = ? ORDER BY timestamp ASC",
                    (session_date, ticker.upper()),
                ).fetchall()
            else:
                rows = con.execute(
                    "SELECT * FROM snapshots_1m WHERE session_date = ? ORDER BY timestamp ASC",
                    (session_date,),
                ).fetchall()
        return [dict(r) for r in rows]

    def insert_macro_event(
        self,
        *,
        event_date: str,
        event_type: str,
        consensus: float | None = None,
        actual: float | None = None,
        ret_5m: float | None = None,
        ret_30m: float | None = None,
        ret_1d: float | None = None,
    ) -> None:
        with self._lock, self._connect() as con:
            con.execute(
                """
                INSERT INTO macro_events (event_date, event_type, consensus, actual, ret_5m, ret_30m, ret_1d)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (event_date, event_type.upper(), consensus, actual, ret_5m, ret_30m, ret_1d),
            )
            con.commit()

    def get_macro_events(self, event_type: str | None = None) -> list[dict]:
        with self._lock, self._connect() as con:
            if event_type:
                rows = con.execute(
                    "SELECT * FROM macro_events WHERE event_type = ? ORDER BY event_date DESC",
                    (event_type.upper(),),
                ).fetchall()
            else:
                rows = con.execute("SELECT * FROM macro_events ORDER BY event_date DESC").fetchall()
        return [dict(r) for r in rows]


_DEFAULT_DB: HistoryDB | None = None


def get_history_db() -> HistoryDB:
    global _DEFAULT_DB
    if _DEFAULT_DB is None:
        _DEFAULT_DB = HistoryDB()
    return _DEFAULT_DB
