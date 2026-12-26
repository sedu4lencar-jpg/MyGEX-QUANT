"""Nasdaq 100 Sector Breadth, Tech Leadership, Covariance/Beta Analytics,
Synthetic Composite Indices, and Risk-On / Risk-Off Scoring.

All statistical estimators (sample covariance, Pearson correlation, OLS beta,
negative-beta hedge sensitivity, R-squared, and minimum-variance synthetic index
weights) are computed from scratch with Bessel's correction (ddof=1).

Academic References:
- Markowitz, H. (1952). Portfolio Selection. Journal of Finance, 7(1), 77-91.
- Sharpe, W. F. (1964). Capital Asset Prices: A Theory of Market Equilibrium
  under Conditions of Risk. Journal of Finance, 19(3), 425-442.
"""
from __future__ import annotations

import json
from pathlib import Path
from typing import Mapping, Sequence

import numpy as np

from gexlab import config

WEIGHTS_PATH = Path(config.ROOT) / "gexlab" / "data" / "ndx_weights.json"


def load_ndx_config(path: Path | None = None) -> dict:
    p = path or WEIGHTS_PATH
    return json.loads(p.read_text(encoding="utf-8"))


# ------------------------------------------------------------------
# Rigorous Statistical Estimators (from scratch, Bessel ddof=1)
# ------------------------------------------------------------------

def log_returns(prices: Sequence[float]) -> np.ndarray:
    """Compute log-returns r_t = ln(P_t / P_{t-1}) from a price series."""
    arr = np.asarray(prices, dtype=float)
    if arr.size < 2:
        return np.array([], dtype=float)
    safe = np.maximum(arr, 1e-12)
    return np.diff(np.log(safe))


def sample_covariance(x: Sequence[float], y: Sequence[float]) -> float:
    """Unbiased sample covariance Cov(X, Y) = sum((x - xbar)*(y - ybar)) / (N - 1)."""
    xa = np.asarray(x, dtype=float)
    ya = np.asarray(y, dtype=float)
    n = min(xa.size, ya.size)
    if n < 2:
        return 0.0
    xa = xa[-n:]
    ya = ya[-n:]
    dx = xa - float(np.mean(xa))
    dy = ya - float(np.mean(ya))
    return float(np.sum(dx * dy) / (n - 1))


def sample_variance(x: Sequence[float]) -> float:
    """Unbiased sample variance Var(X) = sum((x - xbar)^2) / (N - 1)."""
    return sample_covariance(x, x)


def ols_beta_stats(asset_returns: Sequence[float], market_returns: Sequence[float]) -> dict:
    """Compute OLS Beta = Cov(r_i, r_m) / Var(r_m), alpha, correlation rho, and R^2.

    Explicitly flags negative-beta assets (beta < 0) used as macro/tail hedges.
    """
    ra = np.asarray(asset_returns, dtype=float)
    rm = np.asarray(market_returns, dtype=float)
    n = min(ra.size, rm.size)
    if n < 3:
        return {
            "beta": 0.0,
            "alpha": 0.0,
            "corr": 0.0,
            "r_squared": 0.0,
            "cov": 0.0,
            "var_m": 0.0,
            "is_negative_beta": False,
        }
    ra = ra[-n:]
    rm = rm[-n:]
    cov_am = sample_covariance(ra, rm)
    var_m = sample_variance(rm)
    var_a = sample_variance(ra)

    beta = cov_am / var_m if var_m > 1e-18 else 0.0
    alpha = float(np.mean(ra)) - beta * float(np.mean(rm))
    denom = float(np.sqrt(max(var_a * var_m, 0.0)))
    corr = float(np.clip(cov_am / denom, -1.0, 1.0)) if denom > 1e-18 else 0.0
    r_sq = corr * corr

    return {
        "beta": round(float(beta), 4),
        "alpha": round(float(alpha), 6),
        "corr": round(float(corr), 4),
        "r_squared": round(float(r_sq), 4),
        "cov": float(cov_am),
        "var_m": float(var_m),
        "is_negative_beta": bool(beta < -0.05),
    }


def covariance_matrix_and_minvar(return_series: Mapping[str, Sequence[float]]) -> dict:
    """Build the N x N sample covariance matrix Sigma and compute Markowitz
    Global Minimum Variance (GMV) synthetic index weights:
        w* = Sigma^{-1} 1 / (1^T Sigma^{-1} 1)
    using Tikhonov ridge regularization if Sigma is near-singular.
    """
    keys = list(return_series.keys())
    if not keys:
        return {"assets": [], "cov_matrix": [], "corr_matrix": [], "min_var_weights": {}}
    min_len = min(len(return_series[k]) for k in keys)
    if min_len < 3:
        eq_w = round(1.0 / len(keys), 4)
        return {
            "assets": keys,
            "cov_matrix": [],
            "corr_matrix": [],
            "min_var_weights": {k: eq_w for k in keys},
        }

    mat = np.vstack([np.asarray(return_series[k][-min_len:], dtype=float) for k in keys])  # (N, T)
    centered = mat - np.mean(mat, axis=1, keepdims=True)
    cov = (centered @ centered.T) / float(min_len - 1)

    stds = np.sqrt(np.maximum(np.diag(cov), 1e-18))
    corr = cov / np.outer(stds, stds)
    corr = np.clip(corr, -1.0, 1.0)

    n = len(keys)
    ridge = np.eye(n) * max(float(np.mean(np.diag(cov))) * 1e-4, 1e-10)
    inv_cov = np.linalg.pinv(cov + ridge)
    ones = np.ones(n, dtype=float)
    raw_w = inv_cov @ ones
    denom = float(ones @ raw_w)
    w = raw_w / denom if abs(denom) > 1e-12 else ones / n

    return {
        "assets": keys,
        "cov_matrix": [[round(float(x), 8) for x in row] for row in cov],
        "corr_matrix": [[round(float(x), 4) for x in row] for row in corr],
        "min_var_weights": {k: round(float(wi), 4) for k, wi in zip(keys, w)},
    }


def compute_synthetic_macro_analytics(
    macro_price_series: Mapping[str, Sequence[float]],
    benchmark_key: str = "SPX",
) -> dict:
    """Compute synthetic macro index analytics from raw price series:
    - Log-returns for each macro factor (SPX, VIX, DXY, US02, US10, USDJPY)
    - OLS Beta, Negative-Beta detection, Correlation, and R^2 vs benchmark
    - Covariance/Correlation matrix and GMV synthetic hedge weights
    - Synthetic Risk-Factor Composite Index (beta-weighted standardized return)
    """
    rets: dict[str, np.ndarray] = {}
    for k, px in macro_price_series.items():
        r = log_returns(px)
        if r.size >= 3:
            rets[k] = r

    bench_r = rets.get(benchmark_key, np.array([], dtype=float))
    betas: dict[str, dict] = {}
    for k, r in rets.items():
        betas[k] = ols_beta_stats(r, bench_r) if bench_r.size >= 3 else ols_beta_stats(r, r)

    cov_info = covariance_matrix_and_minvar(rets)

    # Synthetic Beta-Adjusted Macro Composite Index (positive = risk-on pressure)
    composite_val = 0.0
    for k, st in betas.items():
        if k == benchmark_key:
            continue
        r = rets[k]
        std_k = float(np.std(r, ddof=1)) if r.size > 1 else 0.0
        z_last = float(r[-1] / std_k) if std_k > 1e-12 else 0.0
        sign = 1.0 if st["beta"] >= 0 else -1.0
        composite_val += sign * abs(st["corr"]) * z_last

    return {
        "benchmark": benchmark_key,
        "betas": betas,
        "negative_beta_assets": [k for k, v in betas.items() if v["is_negative_beta"]],
        "synthetic_composite_z": round(float(composite_val), 3),
        "covariance": cov_info,
    }


# ------------------------------------------------------------------
# Sector Breadth, Tech Leadership & Risk-On / Risk-Off
# ------------------------------------------------------------------

def compute_sector_breadth(
    returns_day: Mapping[str, float],
    returns_15m: Mapping[str, float],
    nq_price: float,
    cfg: dict | None = None,
) -> dict:
    """Compute weighted sector returns (day and 15m) and PTS_NQ contribution:
    r_sector = sum(w_j * r_j) / sum(w_j)
    PTS_NQ_sector = P_NQ * r_sector * W_sector
    """
    cfg = cfg or load_ndx_config()
    sectors_cfg: dict[str, dict[str, float]] = cfg["sectors"]

    sectors_out = []
    total_pts = 0.0
    total_weight_pct = sum(sum(tickers.values()) for tickers in sectors_cfg.values())

    for sector_name, ticker_weights in sectors_cfg.items():
        w_sum = sum(ticker_weights.values())
        if w_sum <= 0:
            continue
        r_day = sum(w * float(returns_day.get(t, 0.0)) for t, w in ticker_weights.items()) / w_sum
        r_15m = sum(w * float(returns_15m.get(t, 0.0)) for t, w in ticker_weights.items()) / w_sum
        w_sector_frac = w_sum / 100.0
        pts_nq = float(nq_price) * r_day * w_sector_frac
        total_pts += pts_nq
        sectors_out.append({
            "sector": sector_name,
            "weight_pct": round(w_sum, 2),
            "day_pct": round(r_day * 100.0, 2),
            "m15_pct": round(r_15m * 100.0, 2),
            "pts_nq": round(pts_nq, 2),
        })

    heatmap_items = []
    for sector_name, ticker_weights in sectors_cfg.items():
        for ticker, w in ticker_weights.items():
            heatmap_items.append({
                "ticker": ticker,
                "sector": sector_name,
                "weight": w,
                "change_pct": round(float(returns_day.get(ticker, 0.0)) * 100.0, 2),
            })

    megacaps_list = cfg.get("megacaps", [])
    megacaps = []
    up_count = 0
    down_count = 0
    for t in megacaps_list:
        chg = round(float(returns_day.get(t, 0.0)) * 100.0, 2)
        m15 = round(float(returns_15m.get(t, 0.0)) * 100.0, 2)
        if chg >= 0:
            up_count += 1
        else:
            down_count += 1
        megacaps.append({"ticker": t, "change_pct": chg, "m15_pct": m15})

    weighted_num = sum(
        w * float(returns_day.get(t, 0.0))
        for ticker_weights in sectors_cfg.values()
        for t, w in ticker_weights.items()
    )
    weighted_avg_pct = round((weighted_num / total_weight_pct) * 100.0, 2) if total_weight_pct > 0 else 0.0

    return {
        "sectors": sectors_out,
        "total_pts_nq": round(total_pts, 2),
        "coverage_weight_pct": round(total_weight_pct, 2),
        "weighted_avg_pct": weighted_avg_pct,
        "heatmap": heatmap_items,
        "megacaps": {
            "up": up_count,
            "down": down_count,
            "items": megacaps,
        },
    }


def compute_tech_leadership(ndx_return: float, spx_return: float) -> float:
    """Tech Leadership spread in percentage points: (r_NDX - r_SPX) * 100."""
    return round((float(ndx_return) - float(spx_return)) * 100.0, 2)


def _ewma_weights(n: int, lam: float = 0.94) -> np.ndarray:
    if n <= 0:
        return np.array([], dtype=float)
    w = np.power(lam, np.arange(n - 1, -1, -1, dtype=float))
    s = float(np.sum(w))
    return (w / s) if s > 0 else np.full(n, 1.0 / n, dtype=float)


def _ewma_beta_stats(
    asset_returns: np.ndarray,
    bench_returns: np.ndarray,
    lam: float = 0.94,
) -> tuple[float, float, float]:
    """Return (sigma_ewma, beta_vs_bench, corr_vs_bench) for a return vector."""
    n = min(asset_returns.size, bench_returns.size)
    if n < 2:
        r = asset_returns
        rms = float(np.sqrt(np.mean(r * r))) if r.size > 0 else 0.0
        return max(rms, 1e-5), 0.0, 0.0

    ra = asset_returns[-n:]
    rm = bench_returns[-n:]
    w = _ewma_weights(n, lam=lam)
    mu_a = float(np.sum(w * ra))
    mu_m = float(np.sum(w * rm))
    da = ra - mu_a
    dm = rm - mu_m

    var_a = float(np.sum(w * da * da))
    var_m = float(np.sum(w * dm * dm))
    cov_am = float(np.sum(w * da * dm))

    rms_a = float(np.sqrt(float(np.sum(w * ra * ra))))
    sig_a = max(float(np.sqrt(max(var_a, 0.0))), 0.5 * rms_a, 1e-5)

    beta = (cov_am / var_m) if var_m > 1e-16 else 0.0
    denom = float(np.sqrt(max(var_a * var_m, 0.0)))
    corr = float(np.clip(cov_am / denom, -1.0, 1.0)) if denom > 1e-16 else 0.0
    return sig_a, float(beta), corr


def _parse_ts_bucket_5m(ts_val: object) -> int | None:
    if isinstance(ts_val, (int, float)):
        return int(float(ts_val) // 300)
    try:
        from datetime import datetime
        s = str(ts_val).replace("Z", "+00:00")
        return int(datetime.fromisoformat(s).timestamp() // 300)
    except Exception:
        return None


def _aligned_5m_returns_from_history(
    cov_history_ts: Mapping[str, Sequence[Mapping]],
    keys: Sequence[str],
) -> tuple[dict[str, np.ndarray], dict[str, tuple[np.ndarray, np.ndarray]]]:
    """Snap timestamped macro points to 5m buckets and extract active-market aligned returns.

    Returns:
      - matrix_rets: common-bucket 5m log-return series across >=3 keys for PCA AR & Turbulence
      - pair_vs_spx: pairwise active 5m log-returns (r_asset, r_spx) filtering closed-market flatlines
    """
    bucket_maps: dict[str, dict[int, float]] = {}
    for k in keys:
        pts = cov_history_ts.get(k) or []
        bmap: dict[int, float] = {}
        for p in pts:
            val = float(p.get("value", 0.0) or 0.0)
            bkt = _parse_ts_bucket_5m(p.get("ts"))
            if bkt is not None and val > 0:
                bmap[bkt] = val
        if len(bmap) >= 6:
            bucket_maps[k] = bmap

    spx_map = bucket_maps.get("SPX", {})
    pair_vs_spx: dict[str, tuple[np.ndarray, np.ndarray]] = {}
    if spx_map:
        for k, bmap in bucket_maps.items():
            common = sorted(set(bmap.keys()) & set(spx_map.keys()))
            if len(common) < 6:
                continue
            ra_list: list[float] = []
            rm_list: list[float] = []
            for idx in range(1, len(common)):
                b0, b1 = common[idx - 1], common[idx]
                if b1 - b0 > 12:  # skip multi-hour session gaps (> 1h)
                    continue
                ra = float(np.log(bmap[b1] / bmap[b0]))
                rm = float(np.log(spx_map[b1] / spx_map[b0]))
                # Skip bars where non-SPX ETF/proxy was flat/closed while SPX moved actively
                if k != "SPX" and abs(ra) < 1e-8 and abs(rm) > 1e-5:
                    continue
                ra_list.append(ra)
                rm_list.append(rm)
            if len(ra_list) >= 4:
                pair_vs_spx[k] = (np.asarray(ra_list, dtype=float), np.asarray(rm_list, dtype=float))

    avail_keys = [k for k in keys if k in bucket_maps]
    matrix_rets: dict[str, np.ndarray] = {}
    if len(avail_keys) >= 3:
        common_all = sorted(set.intersection(*(set(bucket_maps[k].keys()) for k in avail_keys)))
        if len(common_all) >= 12:
            steps: dict[str, list[float]] = {k: [] for k in avail_keys}
            for idx in range(1, len(common_all)):
                b0, b1 = common_all[idx - 1], common_all[idx]
                if b1 - b0 > 12:
                    continue
                row_vals = {k: float(np.log(bucket_maps[k][b1] / bucket_maps[k][b0])) for k in avail_keys}
                # Require at least half of assets to have active tick movement
                if sum(1 for v in row_vals.values() if abs(v) > 1e-8) < max(2, len(avail_keys) // 2):
                    continue
                for k in avail_keys:
                    steps[k].append(row_vals[k])
            if all(len(steps[k]) >= 10 for k in avail_keys):
                matrix_rets = {k: np.asarray(steps[k], dtype=float) for k in avail_keys}

    return matrix_rets, pair_vs_spx


def compute_roro_score(
    macro_series_15m: Mapping[str, list[float]],
    macro_series_d1: Mapping[str, list[float]],
    horizon_step_ratio: float | None = None,
    lam: float = 0.94,
    cov_history_ts: Mapping[str, Sequence[Mapping]] | None = None,
    profile: str = "nasdaq",
    prev_score: int | None = None,
) -> dict:
    """Compute Risk-on / Risk-off score (-100..+100) using real cross-asset quant estimators:
      - Log-returns standardized by EWMA volatility (RiskMetrics lambda=0.94)
      - Empirical EWMA Beta & Pearson correlation vs benchmark (SPX for Nasdaq, DXY for Gold)
      - PCA Absorption Ratio (share of total variance explained by PC1) as regime-coupling filter
      - Mahalanobis Turbulence index for cross-asset covariance anomaly detection
      - Separate asset profiles ('nasdaq' vs 'gold') and temporal transition derivative
    """
    prof = (profile or "nasdaq").strip().lower()
    if prof == "gold":
        specs = [
            ("US10", "T-Note 10Y", -1),
            ("US02", "T-Note 2Y", -1),
            ("DXY", "DXY", -1),
            ("USDJPY", "USD/JPY", -1),
            ("VIX", "VIX", 1),
        ]
        bench_key = "DXY"
    else:
        prof = "nasdaq"
        specs = [
            ("SPX", "S&P 500", 1),
            ("VIX", "VIX", -1),
            ("USDJPY", "USD/JPY", 1),
            ("US10", "T-Note 10Y", -1),
            ("US02", "T-Note 2Y", -1),
            ("DXY", "DXY", -1),
        ]
        bench_key = "SPX"
    spec_keys = [k for k, _, _ in specs]

    d1_rets: dict[str, np.ndarray] = {}
    for key in spec_keys:
        pts = list(macro_series_d1.get(key, []))
        if len(pts) >= 2:
            d1_rets[key] = log_returns(pts)

    bench_rets = d1_rets.get(bench_key, np.array([], dtype=float))

    ts_matrix_rets: dict[str, np.ndarray] = {}
    ts_pair_vs_spx: dict[str, tuple[np.ndarray, np.ndarray]] = {}
    if cov_history_ts:
        ts_matrix_rets, ts_pair_vs_spx = _aligned_5m_returns_from_history(cov_history_ts, spec_keys)

    # Build EWMA covariance / correlation matrix across available assets for PCA Absorption Ratio & Turbulence
    cov_src = ts_matrix_rets if ts_matrix_rets else d1_rets
    aligned_keys = [k for k in spec_keys if k in cov_src and cov_src[k].size >= 6]
    absorption_ratio = 0.5
    turbulence = 1.0
    min_aligned = min((cov_src[k].size for k in aligned_keys), default=0)

    if len(aligned_keys) >= 3 and min_aligned >= 10:
        mat = np.vstack([cov_src[k][-min_aligned:] for k in aligned_keys])  # (N, T)
        w = _ewma_weights(min_aligned, lam=lam)
        mu = np.sum(mat * w[None, :], axis=1, keepdims=True)
        centered = mat - mu
        cov = (centered * w[None, :]) @ centered.T
        stds = np.sqrt(np.maximum(np.diag(cov), 1e-16))
        corr_mat = np.clip(cov / np.outer(stds, stds), -1.0, 1.0)
        eigs = np.linalg.eigvalsh(corr_mat)
        eig_sum = float(np.sum(np.maximum(eigs, 0.0)))
        if eig_sum > 1e-12:
            absorption_ratio = float(np.clip(np.max(eigs) / eig_sum, 0.0, 1.0))

        # Mahalanobis turbulence of latest return step: (1/N) * (r_t - mu)^T Sigma^-1 (r_t - mu)
        ridge = np.eye(len(aligned_keys)) * max(float(np.mean(np.diag(cov))) * 1e-3, 1e-10)
        inv_cov = np.linalg.pinv(cov + ridge)
        latest_dev = centered[:, -1]
        turbulence = float(max(0.0, (latest_dev.T @ inv_cov @ latest_dev) / len(aligned_keys)))

    ar_scale = float(np.clip((absorption_ratio - 0.22) / 0.33, 0.50, 1.10)) if min_aligned >= 15 else 1.0
    scale_pts = (36.0 / max(len(specs), 1)) * ar_scale

    contributions = []
    sum_15m = 0.0
    sum_d1 = 0.0
    for key, label, prior_sign in specs:
        p_short = list(macro_series_15m.get(key, []))
        p_d1 = list(macro_series_d1.get(key, []))
        r_a = d1_rets.get(key, np.array([], dtype=float))

        if prof == "nasdaq" and key in ts_pair_vs_spx:
            ra_cov, rm_cov = ts_pair_vs_spx[key]
            sig_a, beta, corr = _ewma_beta_stats(ra_cov, rm_cov, lam=lam)
            n_eff = ra_cov.size
            if key == bench_key:
                beta, corr = 1.0, 1.0
        elif key == bench_key:
            sig_a, _, _ = _ewma_beta_stats(r_a, r_a, lam=lam)
            beta, corr = 1.0, 1.0
            n_eff = r_a.size
        else:
            ref = bench_rets if bench_rets.size >= 2 else r_a
            sig_a, beta, corr = _ewma_beta_stats(r_a, ref, lam=lam)
            n_eff = min(r_a.size, bench_rets.size) if bench_rets.size >= 2 else r_a.size

        # Horizon-consistent standardized log-returns (eliminates 2-point +-0.707 artifact)
        if len(p_short) >= 2 and p_short[0] > 0 and p_short[-1] > 0:
            ret_short = float(np.log(max(p_short[-1], 1e-12) / max(p_short[0], 1e-12)))
            pct_short = (float(p_short[-1]) / float(p_short[0]) - 1.0) * 100.0
            k_eff = max(0.2, float(horizon_step_ratio)) if horizon_step_ratio is not None else max(1.0, float(len(p_short) - 1))
            z_short = float(np.clip(ret_short / (sig_a * np.sqrt(k_eff)), -5.0, 5.0))
        else:
            pct_short = 0.0
            z_short = 0.0

        if len(p_d1) >= 2 and p_d1[0] > 0 and p_d1[-1] > 0:
            ret_d1 = float(np.log(max(p_d1[-1], 1e-12) / max(p_d1[0], 1e-12)))
            pct_d1 = (float(p_d1[-1]) / float(p_d1[0]) - 1.0) * 100.0
            k_d1 = max(1.0, float(len(p_d1) - 1))
            z_d1 = float(np.clip(ret_d1 / (sig_a * np.sqrt(k_d1)), -5.0, 5.0))
        else:
            pct_d1 = 0.0
            z_d1 = 0.0

        if key == bench_key:
            eff_sign = prior_sign
            weight = 1.0
        elif key == "VIX":
            eff_sign = prior_sign
            weight = float(np.clip(abs(corr) / 0.35, 0.45, 1.35)) if n_eff >= 15 else 1.0
        elif prof == "nasdaq" and n_eff >= 30 and abs(corr) >= 0.30:
            eff_sign = 1 if beta >= 0 else -1
            weight = float(np.clip(abs(corr) / 0.35, 0.35, 1.35))
        elif n_eff >= 15:
            eff_sign = prior_sign
            weight = float(np.clip(abs(corr) / 0.35, 0.35, 1.25))
        else:
            eff_sign = prior_sign
            weight = 1.0

        sum_15m += eff_sign * weight * z_short * scale_pts
        sum_d1 += eff_sign * weight * z_d1 * scale_pts
        combined = eff_sign * weight * (0.6 * z_short + 0.4 * z_d1)
        contrib = int(np.clip(np.round(combined * scale_pts), -20, 20))
        contributions.append({
            "asset": key,
            "label": label,
            "sign": eff_sign,
            "z_15m": round(z_short, 2),
            "z_d1": round(z_d1, 2),
            "pct_15m": round(pct_short, 2),
            "pct_d1": round(pct_d1, 2),
            "contribution": contrib,
            "beta": round(beta, 3),
            "corr": round(corr, 3),
            "weight": round(weight, 2),
        })

    total = int(np.clip(sum(c["contribution"] for c in contributions), -100, 100))
    score_15m = int(np.clip(np.round(sum_15m), -100, 100))
    score_d1 = int(np.clip(np.round(sum_d1), -100, 100))

    if score_15m >= score_d1 + 4:
        direction = "virando pra on"
    elif score_15m <= score_d1 - 4:
        direction = "virando pra off"
    else:
        direction = "estável"

    def _reg(sc: int) -> str:
        if sc <= -15:
            return "Risk-off"
        if sc >= 15:
            return "Risk-on"
        return "Neutro"

    regime = _reg(total)
    score_delta = (total - int(prev_score)) if prev_score is not None else (score_15m - score_d1)
    velocity = round(score_delta / 15.0, 2) if prev_score is None else float(score_delta)
    prev_regime = _reg(int(prev_score)) if prev_score is not None else None
    regime_transition = f"{prev_regime} -> {regime}" if (prev_regime is not None and prev_regime != regime) else None

    return {
        "score": total,
        "score_15m": score_15m,
        "score_d1": score_d1,
        "score_delta": score_delta,
        "velocity": velocity,
        "direction": direction,
        "regime_transition": regime_transition,
        "profile": prof,
        "min_score": -100,
        "max_score": 100,
        "regime": regime,
        "model": "ewma_cov_beta",
        "absorption_ratio": round(absorption_ratio, 3),
        "turbulence": round(turbulence, 3),
        "contributions": contributions,
    }
