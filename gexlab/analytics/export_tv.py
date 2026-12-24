"""TradingView Pine Script compact level string exporter.

Format:
NQ_MAP=YYYY-MM-DD;CW14:...;CW0:...;MP0:...;PW0:...;PW14:...;FLIP:...;GP:...;PW:...
"""
from __future__ import annotations

from datetime import date


def _fmt(val: float | None) -> str:
    if val is None:
        return "NA"
    if abs(val - round(val)) < 1e-6:
        return str(int(round(val)))
    return f"{val:.2f}"


def build_tv_export_string(
    session_date: date | str,
    *,
    cw14: float | None,
    cw0: float | None,
    mp0: float | None,
    pw0: float | None,
    pw14: float | None,
    flip: float | None,
    gp: float | None,
    gm: float | None = None,
    pw: float | None = None,
) -> str:
    """Generate compact key-value string ready to paste into tools/tradingview_levels.pine."""
    d_str = session_date.isoformat() if isinstance(session_date, date) else str(session_date)
    pw_val = pw if pw is not None else (gm if gm is not None else pw0)
    parts = [
        f"NQ_MAP={d_str}",
        f"CW14:{_fmt(cw14)}",
        f"CW0:{_fmt(cw0)}",
        f"MP0:{_fmt(mp0)}",
        f"PW0:{_fmt(pw0)}",
        f"PW14:{_fmt(pw14)}",
        f"FLIP:{_fmt(flip)}",
        f"GP:{_fmt(gp)}",
        f"PW:{_fmt(pw_val)}",
    ]
    return ";".join(parts)
