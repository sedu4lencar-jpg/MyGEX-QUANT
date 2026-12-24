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

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._published: dict[str, dict] = {}
        self._live: dict[str, dict] = {}
        self._last_auto_tag: dict[str, str] = {}

    def update_live(self, ticker: str, payload: dict, now: datetime | None = None) -> None:
        t = ticker.upper()
        now = now or datetime.now(BRT)
        now_brt = now.astimezone(BRT) if now.tzinfo else now.replace(tzinfo=BRT)
        day_str = now_brt.date().isoformat()

        with self._lock:
            self._live[t] = copy.deepcopy(payload)
            # Auto-freeze at 08:40 BRT (preview) and 11:25 BRT (official)
            tag = None
            if now_brt.time() >= OFFICIAL_FREEZE_BRT:
                tag = f"{day_str}:11:25"
                label = "OFICIAL (11:25)"
            elif now_brt.time() >= PREVIEW_FREEZE_BRT:
                tag = f"{day_str}:08:40"
                label = "PRÉVIA (08:40)"
            else:
                label = "PRÉVIA"

            if tag and self._last_auto_tag.get(t) != tag:
                frozen = copy.deepcopy(payload)
                frozen["frozen_at"] = now_brt.isoformat()
                frozen["frozen_label"] = label
                self._published[t] = frozen
                self._last_auto_tag[t] = tag
            elif t not in self._published:
                # Seed initial published snapshot so comparison table is always populated
                frozen = copy.deepcopy(payload)
                frozen["frozen_at"] = now_brt.isoformat()
                frozen["frozen_label"] = "OFICIAL (11:25)" if now_brt.time() >= OFFICIAL_FREEZE_BRT else "PRÉVIA (08:40)"
                self._published[t] = frozen

    def freeze(self, ticker: str, payload: dict | None = None, label: str = "MANUAL", now: datetime | None = None) -> dict:
        t = ticker.upper()
        now = now or datetime.now(BRT)
        now_brt = now.astimezone(BRT) if now.tzinfo else now.replace(tzinfo=BRT)
        with self._lock:
            src = payload if payload is not None else self._live.get(t)
            if src is None:
                return {}
            frozen = copy.deepcopy(src)
            frozen["frozen_at"] = now_brt.isoformat()
            frozen["frozen_label"] = label
            self._published[t] = frozen
            return copy.deepcopy(frozen)

    def get_published(self, ticker: str) -> dict | None:
        with self._lock:
            p = self._published.get(ticker.upper())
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
