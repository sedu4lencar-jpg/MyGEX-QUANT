"""Published (08:40 / 11:25 BRT) vs Live Snapshot management and comparison."""
from __future__ import annotations

import copy
import threading
from datetime import datetime, time
from zoneinfo import ZoneInfo

BRT = ZoneInfo("America/Sao_Paulo")
PREVIEW_FREEZE_BRT = time(8, 40)
OFFICIAL_FREEZE_BRT = time(11, 25)


class SnapshotManager:
    """Thread-safe manager for published_snapshot (frozen at 08:40 / 11:25 BRT)
    and live_snapshot (updated every 1-5s).
    """

    def __init__(self, persist: bool = True) -> None:
        self._lock = threading.Lock()
        self._published: dict[str, dict] = {}
        self._live: dict[str, dict] = {}
        self._last_auto_tag: dict[str, str] = {}
        self._persist = persist

    def update_live(
        self,
        ticker: str,
        payload: dict,
        now: datetime | None = None,
        allow_freeze: bool = True,
    ) -> None:
        t = ticker.upper()
        use_db = self._persist and now is None and not __import__("os").getenv("GEXLAB_DEMO", "0") == "1"
        now_dt = now or datetime.now(BRT)
        now_brt = now_dt.astimezone(BRT) if now_dt.tzinfo else now_dt.replace(tzinfo=BRT)
        day_str = now_brt.date().isoformat()

        if use_db and t not in self._published:
            try:
                from gexlab.db.timeseries import get_history_db
                saved = get_history_db().load_published_snapshot(day_str, t)
                if isinstance(saved, dict) and saved:
                    with self._lock:
                        self._published.setdefault(t, saved)
            except Exception:
                pass

        saved_to_db: dict | None = None
        with self._lock:
            self._live[t] = copy.deepcopy(payload)
            if not allow_freeze:
                return
            # Auto-freeze at 08:40 BRT (preview) and 11:25 BRT (official)
            tag = None
            if now_brt.time() >= OFFICIAL_FREEZE_BRT:
                tag = f"{day_str}:11:25"
                if use_db and t not in self._published and (now_brt.hour > 11 or (now_brt.hour == 11 and now_brt.minute >= 35)):
                    label = f"ABERTURA ({now_brt.strftime('%H:%M')})"
                else:
                    label = "OFICIAL (11:25)"
            elif now_brt.time() >= PREVIEW_FREEZE_BRT:
                tag = f"{day_str}:08:40"
                label = "PRÉVIA (08:40)"
            else:
                label = "PRÉVIA"

            if tag and self._last_auto_tag.get(t) != tag:
                if use_db and t in self._published and str(self._published[t].get("frozen_at", ""))[:10] == day_str and self._published[t].get("frozen_label") == "OFICIAL (11:25)":
                    self._last_auto_tag[t] = tag
                else:
                    frozen = copy.deepcopy(payload)
                    frozen["frozen_at"] = now_brt.isoformat()
                    frozen["frozen_label"] = label
                    self._published[t] = frozen
                    self._last_auto_tag[t] = tag
                    saved_to_db = copy.deepcopy(frozen)
            elif t not in self._published:
                frozen = copy.deepcopy(payload)
                frozen["frozen_at"] = now_brt.isoformat()
                if use_db and now_brt.time() >= OFFICIAL_FREEZE_BRT and (now_brt.hour > 11 or (now_brt.hour == 11 and now_brt.minute >= 35)):
                    frozen["frozen_label"] = f"ABERTURA ({now_brt.strftime('%H:%M')})"
                else:
                    frozen["frozen_label"] = "OFICIAL (11:25)" if now_brt.time() >= OFFICIAL_FREEZE_BRT else "PRÉVIA (08:40)"
                self._published[t] = frozen
                saved_to_db = copy.deepcopy(frozen)

        if use_db and saved_to_db is not None:
            try:
                from gexlab.db.timeseries import get_history_db
                get_history_db().save_published_snapshot(day_str, t, str(saved_to_db.get("frozen_label", "")), saved_to_db)
            except Exception:
                pass

    def freeze(self, ticker: str, payload: dict | None = None, label: str = "MANUAL", now: datetime | None = None) -> dict:
        t = ticker.upper()
        use_db = self._persist and now is None and not __import__("os").getenv("GEXLAB_DEMO", "0") == "1"
        now_dt = now or datetime.now(BRT)
        now_brt = now_dt.astimezone(BRT) if now_dt.tzinfo else now_dt.replace(tzinfo=BRT)
        day_str = now_brt.date().isoformat()
        with self._lock:
            src = payload if payload is not None else self._live.get(t)
            if src is None:
                return {}
            frozen = copy.deepcopy(src)
            frozen["frozen_at"] = now_brt.isoformat()
            frozen["frozen_label"] = label
            self._published[t] = frozen
            out = copy.deepcopy(frozen)
        if use_db:
            try:
                from gexlab.db.timeseries import get_history_db
                get_history_db().save_published_snapshot(day_str, t, label, out)
            except Exception:
                pass
        return out

    def get_published(self, ticker: str) -> dict | None:
        t = ticker.upper()
        if self._persist and t not in self._published and not __import__("os").getenv("GEXLAB_DEMO", "0") == "1":
            try:
                from gexlab.db.timeseries import get_history_db
                day_str = datetime.now(BRT).date().isoformat()
                saved = get_history_db().load_published_snapshot(day_str, t)
                if isinstance(saved, dict) and saved:
                    with self._lock:
                        self._published.setdefault(t, saved)
            except Exception:
                pass
        with self._lock:
            p = self._published.get(t)
            return copy.deepcopy(p) if p is not None else None

    def get_live(self, ticker: str) -> dict | None:
        with self._lock:
            lv = self._live.get(ticker.upper())
            return copy.deepcopy(lv) if lv is not None else None

    def compare(self, ticker: str) -> list[dict]:
        """Build OFICIAL (11:25) x AO VIVO comparison rows."""
        t = ticker.upper()
        with self._lock:
            pub = self._published.get(t) or {}
            live = self._live.get(t) or {}

        fields = [
            ("cw_14d", "Call Wall 14d"),
            ("cw_0dte", "Call Wall 0DTE"),
            ("g_plus", "G+ (Maior Positivo)"),
            ("gamma_flip", "Gamma Flip"),
            ("max_pain", "Max Pain"),
            ("g_minus", "G- (Maior Negativo)"),
            ("pw_0dte", "Put Wall 0DTE"),
            ("pw_14d", "Put Wall 14d"),
            ("net_gex", "Net GEX ($)"),
        ]
        rows = []
        for key, label in fields:
            v_pub = pub.get(key)
            v_live = live.get(key)
            delta = None
            if isinstance(v_pub, (int, float)) and isinstance(v_live, (int, float)):
                delta = round(float(v_live) - float(v_pub), 2)
            rows.append({
                "key": key,
                "label": label,
                "published": v_pub,
                "live": v_live,
                "delta": delta,
            })
        return rows


SNAPSHOTS = SnapshotManager()
