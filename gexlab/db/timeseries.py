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
            con.commit()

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
