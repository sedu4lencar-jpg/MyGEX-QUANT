"""1D Single-Linkage Key Zone Clustering.

Groups nearby option-derived levels (0DTE/14D Walls, Gamma Flip, Max Pain, G+/G-,
Expected Move bands) and session references (Open, Prior Close, Overnight High/Low)
when adjacent levels are within 0.15 * sigma_day.
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Iterable, Mapping

DEFAULT_ZONE_WEIGHTS: dict[str, float] = {
    "CW 14d": 2.5,
    "PW 14d": 2.5,
    "CW Geral": 2.4,
    "PW Geral": 2.4,
    "Gamma Flip": 2.5,
    "CW 0DTE": 2.0,
    "PW 0DTE": 2.0,
    "CW Vol": 1.9,
    "PW Vol": 1.9,
    "G+": 1.8,
    "G-": 1.8,
    "EM +0.8σ": 1.5,
    "EM -0.8σ": 1.5,
    "EM +1.0σ": 1.5,
    "EM -1.0σ": 1.5,
    "Max Pain": 1.0,
    "Abertura": 1.0,
    "Fechamento D-1": 1.0,
    "Máx. Overnight": 1.0,
    "Mín. Overnight": 1.0,
}


@dataclass(frozen=True)
class CandidateLevel:
    name: str
    price: float
    weight: float


@dataclass(frozen=True)
class KeyZone:
    min_price: float
    max_price: float
    center: float
    score: float
    factors: list[str]
    distance_pts: float
    distance_sigma: float
    status: str       # "testando" | "intacta" | "rompida"
    bucket: str       # "ACIMA" | "NO_PRECO" | "ABAIXO"
    wall_state: str = "intacta"  # "intacta" | "testando" | "rejeicao" | "rompimento" | "aceitacao"

    def to_dict(self) -> dict:
        return {
            "min_price": self.min_price,
            "max_price": self.max_price,
            "center": self.center,
            "score": self.score,
            "factors": list(self.factors),
            "distance_pts": self.distance_pts,
            "distance_sigma": self.distance_sigma,
            "status": self.status,
            "wall_state": self.wall_state,
            "bucket": self.bucket,
        }


def weight_for(name: str, weights: Mapping[str, float] | None = None) -> float:
    wmap = weights or DEFAULT_ZONE_WEIGHTS
    if name in wmap:
        return float(wmap[name])
    upper = name.upper()
    if "14D" in upper:
        return 2.5
    if "GERAL" in upper:
        return 2.4
    if "FLIP" in upper:
        return 2.5
    if "0DTE" in upper:
        return 2.0
    if "VOL" in upper:
        return 1.9
    if upper in ("G+", "G-"):
        return 1.8
    if "EM" in upper:
        return 1.5
    return 1.0


def evaluate_wall_state(
    min_p: float,
    max_p: float,
    spot: float,
    tol: float,
    closed_bars: Iterable[Mapping] | None = None,
    touched: bool = False,
) -> str:
    """Evaluate 3-state MEX wall behavior on closed bars: rejeicao, rompimento, aceitacao."""
    if min_p <= spot <= max_p or abs(spot - 0.5 * (min_p + max_p)) <= tol:
        return "testando"
    bars = list(closed_bars) if closed_bars is not None else []
    recent = bars[-6:]
    if len(recent) >= 2:
        c1 = float(recent[-1].get("c", recent[-1].get("close", spot)))
        c2 = float(recent[-2].get("c", recent[-2].get("close", spot)))
        hi_any = max(float(b.get("h", b.get("high", c1))) for b in recent)
        lo_any = min(float(b.get("l", b.get("low", c1))) for b in recent)
        if spot > max_p:
            # Price is above the wall: check 2-bar acceptance vs 1-bar breakout
            if c1 > max_p + tol and c2 > max_p + tol:
                return "aceitacao"
            return "rompimento"
        if spot < min_p:
            # Price is below the wall: check if we wicked/tested up into the wall and rejected down,
            # or broke down below a floor wall
            if hi_any >= min_p - tol and c1 < min_p:
                return "rejeicao"
            if c1 < min_p - tol and c2 < min_p - tol and lo_any < min_p - tol:
                return "aceitacao"
    if touched:
        return "rejeicao"
    return "intacta"


def cluster_key_zones(
    levels: Mapping[str, float | None] | Iterable[tuple[str, float | None]],
    spot: float,
    sigma_day: float,
    *,
    session_low: float | None = None,
    session_high: float | None = None,
    closed_bars: Iterable[Mapping] | None = None,
    weights: Mapping[str, float] | None = None,
    link_sigma_frac: float = 0.15,
    test_sigma_frac: float = 0.05,
) -> dict[str, list[dict]]:
    """Cluster candidate levels using 1D single-linkage and classify each zone."""
    items = levels.items() if isinstance(levels, Mapping) else levels
    candidates: list[CandidateLevel] = []
    for name, px in items:
        if px is None:
            continue
        val = float(px)
        if val <= 0:
            continue
        candidates.append(CandidateLevel(name=str(name), price=val, weight=weight_for(str(name), weights)))

    result: dict[str, list[dict]] = {"ACIMA": [], "NO_PRECO": [], "ABAIXO": []}
    if not candidates:
        return result

    candidates.sort(key=lambda c: c.price)
    eff_sigma = max(float(sigma_day), 1e-6)
    threshold = link_sigma_frac * eff_sigma
    test_tol = test_sigma_frac * eff_sigma
    bars_list = list(closed_bars) if closed_bars is not None else []

    clusters: list[list[CandidateLevel]] = [[candidates[0]]]
    for cand in candidates[1:]:
        if cand.price - clusters[-1][-1].price <= threshold:
            clusters[-1].append(cand)
        else:
            clusters.append([cand])

    for cl in clusters:
        min_p = round(min(c.price for c in cl), 2)
        max_p = round(max(c.price for c in cl), 2)
        center = round(0.5 * (min_p + max_p), 2)
        score = round(sum(c.weight for c in cl), 2)
        factors = [c.name for c in cl]
        dist_pts = round(center - spot, 2)
        dist_sig = round((center - spot) / eff_sigma, 2)

        is_testing = (min_p <= spot <= max_p) or (abs(spot - center) <= test_tol)
        touched = False
        if session_low is not None and session_high is not None:
            touched = not (max_p < session_low or min_p > session_high)
        if is_testing:
            status = "testando"
            bucket = "NO_PRECO"
        else:
            status = "rompida" if touched else "intacta"
            bucket = "ACIMA" if center > spot else "ABAIXO"

        w_state = evaluate_wall_state(
            min_p, max_p, spot, test_tol, closed_bars=bars_list, touched=touched,
        )

        zone = KeyZone(
            min_price=min_p,
            max_price=max_p,
            center=center,
            score=score,
            factors=factors,
            distance_pts=dist_pts,
            distance_sigma=dist_sig,
            status=status,
            bucket=bucket,
            wall_state=w_state,
        )
        result[bucket].append(zone.to_dict())

    result["ACIMA"].sort(key=lambda z: z["center"])
    result["ABAIXO"].sort(key=lambda z: z["center"], reverse=True)
    return result
