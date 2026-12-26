"""Vectorized Black-Scholes-Merton Greeks, Dealer Exposure (GEX/DEX/VEX/CEX),
Gamma Flip (Brent root-finding), Max Pain, What-If Matrix, Expected Move, and
Lee-Ready Trade Flow Inference.

Academic & Technical References:
- Black, F., & Scholes, M. (1973). The Pricing of Options and Corporate Liabilities.
  Journal of Political Economy, 81(3), 637-654.
- Merton, R. C. (1973). Theory of Rational Option Pricing.
  Bell Journal of Economics, 4(1), 141-183.
- Hull, J. C. (2018). Options, Futures, and Other Derivatives (10th ed.). Pearson.
- Taleb, N. N. (1997). Dynamic Hedging: Managing Vanilla and Exotic Options. Wiley.
- Gatheral, J. (2006). The Volatility Surface: A Practitioner's Guide. Wiley.
- Barbon, A., & Buraschi, A. (2021). Gamma Fragility. SSRN Working Paper.
- Lee, C. M. C., & Ready, M. J. (1991). Inferring Trade Direction from Intraday Data.
  Journal of Finance, 46(2), 733-746.
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Iterable, Sequence

import numpy as np
from scipy.optimize import brentq
from scipy.stats import norm

T_MIN_YEARS = 1e-6
SQRT_252 = float(np.sqrt(252.0))


@dataclass(frozen=True)
class GreeksVector:
    """Vectorized BSM first- and second-order Greeks."""

    d1: np.ndarray
    d2: np.ndarray
    delta: np.ndarray
    gamma: np.ndarray
    vanna: np.ndarray
    charm_annual: np.ndarray
    charm_daily: np.ndarray


def compute_greeks_vectorized(
    S: float | np.ndarray,
    K: np.ndarray,
    T: np.ndarray,
    r: float | np.ndarray,
    q: float | np.ndarray,
    sigma: np.ndarray,
    is_call: np.ndarray,
) -> GreeksVector:
    """Compute vectorized BSM Greeks with continuous dividend yield q.

    Parameters
    ----------
    S : underlying spot price (scalar or array broadcastable to K)
    K : strike prices
    T : time to expiration in years; clamped at T_MIN_YEARS = 1e-6
    r : risk-free rate (decimal)
    q : continuous dividend yield (decimal)
    sigma : implied volatility (decimal, clamped >= 1e-4)
    is_call : boolean array (True for call, False for put)
    """
    S_arr = np.asarray(S, dtype=float)
    K_arr = np.asarray(K, dtype=float)
    T_eff = np.maximum(np.asarray(T, dtype=float), T_MIN_YEARS)
    r_arr = np.asarray(r, dtype=float)
    q_arr = np.asarray(q, dtype=float)
    sig_eff = np.maximum(np.asarray(sigma, dtype=float), 1e-4)
    call_mask = np.asarray(is_call, dtype=bool)

    sqrt_t = np.sqrt(T_eff)
    sig_sqrt_t = sig_eff * sqrt_t

    d1 = (np.log(S_arr / K_arr) + (r_arr - q_arr + 0.5 * sig_eff * sig_eff) * T_eff) / sig_sqrt_t
    d2 = d1 - sig_sqrt_t

    pdf_d1 = norm.pdf(d1)
    cdf_d1 = norm.cdf(d1)
    cdf_neg_d1 = norm.cdf(-d1)
    exp_qt = np.exp(-q_arr * T_eff)

    gamma = exp_qt * pdf_d1 / (S_arr * sig_sqrt_t)
    delta = np.where(call_mask, exp_qt * cdf_d1, exp_qt * (cdf_d1 - 1.0))
    vanna = -exp_qt * pdf_d1 * (d2 / sig_eff)

    common_charm = exp_qt * pdf_d1 * (2.0 * (r_arr - q_arr) * T_eff - d2 * sig_sqrt_t) / (2.0 * T_eff * sig_sqrt_t)
    charm_call = q_arr * exp_qt * cdf_d1 - common_charm
    charm_put = -q_arr * exp_qt * cdf_neg_d1 - common_charm
    charm_annual = np.where(call_mask, charm_call, charm_put)
    charm_daily = charm_annual / 365.0

    return GreeksVector(
        d1=d1,
        d2=d2,
        delta=delta,
        gamma=gamma,
        vanna=vanna,
        charm_annual=charm_annual,
        charm_daily=charm_daily,
    )


@dataclass(frozen=True)
class ExposureTable:
    """Per-strike and aggregate dealer exposure summary."""

    strikes: np.ndarray
    call_gex: np.ndarray
    put_gex: np.ndarray
    net_gex: np.ndarray
    net_dex: np.ndarray
    net_vex: np.ndarray
    net_cex: np.ndarray
    call_oi: np.ndarray
    put_oi: np.ndarray
    total_net_gex: float
    total_gross_gex: float
    total_net_dex: float
    total_net_vex: float
    total_net_cex: float
    call_wall: float | None
    put_wall: float | None
    g_plus: float | None
    g_minus: float | None
    pin_call_gex: np.ndarray | None = None
    pin_put_gex: np.ndarray | None = None


def compute_exposures(
    S: float,
    K: np.ndarray,
    T: np.ndarray,
    sigma: np.ndarray,
    oi: np.ndarray,
    is_call: np.ndarray,
    *,
    r: float = 0.0418,
    q: float = 0.0,
    multiplier: float = 100.0,
    volume: np.ndarray | None = None,
    alpha_vol: float = 0.0,
    dealer_signs: np.ndarray | None = None,
    wall_spot: float | None = None,
) -> ExposureTable:
    """Compute vectorized GEX, DEX, VEX, CEX per strike and key levels.

    Dealer sign convention (classic): +1 for calls (dealers long calls),
    -1 for puts (dealers short puts). Override via `dealer_signs` if needed.
    """
    K_arr = np.asarray(K, dtype=float)
    if K_arr.size == 0:
        empty = np.array([], dtype=float)
        return ExposureTable(
            empty, empty, empty, empty, empty, empty, empty, empty, empty,
            0.0, 0.0, 0.0, 0.0, 0.0, None, None, None, None,
        )

    call_mask = np.asarray(is_call, dtype=bool)
    oi_arr = np.maximum(np.asarray(oi, dtype=float), 0.0)
    if volume is not None and alpha_vol > 0.0:
        oi_eff = oi_arr + alpha_vol * np.maximum(np.asarray(volume, dtype=float), 0.0)
    else:
        oi_eff = oi_arr

    if dealer_signs is None:
        signs = np.where(call_mask, 1.0, -1.0)
    else:
        signs = np.asarray(dealer_signs, dtype=float)

    g = compute_greeks_vectorized(S, K_arr, T, r, q, sigma, call_mask)

    gex_c = signs * oi_eff * multiplier * g.gamma * (S * S) * 0.01
    dex_c = signs * oi_eff * multiplier * g.delta * S
    vex_c = signs * oi_eff * multiplier * g.vanna * S * 0.01
    cex_c = signs * oi_eff * multiplier * g.charm_daily * S

    uniq_k, inv = np.unique(K_arr, return_inverse=True)
    n_k = uniq_k.size

    call_gex = np.zeros(n_k, dtype=float)
    put_gex = np.zeros(n_k, dtype=float)
    net_dex = np.zeros(n_k, dtype=float)
    net_vex = np.zeros(n_k, dtype=float)
    net_cex = np.zeros(n_k, dtype=float)
    call_oi = np.zeros(n_k, dtype=float)
    put_oi = np.zeros(n_k, dtype=float)

    np.add.at(call_gex, inv[call_mask], gex_c[call_mask])
    np.add.at(put_gex, inv[~call_mask], gex_c[~call_mask])
    np.add.at(net_dex, inv, dex_c)
    np.add.at(net_vex, inv, vex_c)
    np.add.at(net_cex, inv, cex_c)
    np.add.at(call_oi, inv[call_mask], oi_eff[call_mask])
    np.add.at(put_oi, inv[~call_mask], oi_eff[~call_mask])

    net_gex = call_gex + put_gex

    # Structural strike-pinning capacity evaluated at S = K with T_wall >= 1/252:
    # Call Wall & Put Wall stay anchored to genuine OI/gamma concentrations (QuanticoCap / SpotGamma)
    # rather than sliding from strike to strike as live spot fluctuates.
    T_wall = np.maximum(np.asarray(T, dtype=float), 1.0 / 252.0)
    g_pin = compute_greeks_vectorized(K_arr, K_arr, T_wall, r, q, sigma, call_mask)
    pin_gex_c = signs * oi_eff * multiplier * g_pin.gamma * (K_arr * K_arr) * 0.01
    pin_call_gex = np.zeros(n_k, dtype=float)
    pin_put_gex = np.zeros(n_k, dtype=float)
    np.add.at(pin_call_gex, inv[call_mask], pin_gex_c[call_mask])
    np.add.at(pin_put_gex, inv[~call_mask], pin_gex_c[~call_mask])

    S_wall = float(wall_spot) if wall_spot is not None else float(S)
    in_band = (uniq_k >= S_wall * 0.85) & (uniq_k <= S_wall * 1.15) if S_wall > 0 else np.ones(n_k, dtype=bool)
    if not np.any(in_band):
        in_band = np.ones(n_k, dtype=bool)

    step = float(np.median(np.diff(uniq_k))) if uniq_k.size > 1 else 1.0
    atm_pad = max(0.25 * step, S_wall * 0.0003) if S_wall > 0 else 0.0

    call_strict = in_band & (uniq_k >= S_wall + atm_pad) if S_wall > 0 else in_band
    call_above = in_band & (uniq_k >= S_wall) if S_wall > 0 else in_band
    call_wall: float | None = None
    call_cand_strict = np.where(call_strict, pin_call_gex, -np.inf)
    call_cand_above = np.where(call_above, pin_call_gex, -np.inf)
    call_cand_band = np.where(in_band, pin_call_gex, -np.inf)
    if np.any(call_cand_strict > 0):
        call_wall = float(uniq_k[int(np.argmax(call_cand_strict))])
    elif np.any(call_cand_above > 0):
        call_wall = float(uniq_k[int(np.argmax(call_cand_above))])
    elif np.any(call_cand_band > 0):
        call_wall = float(uniq_k[int(np.argmax(call_cand_band))])
    elif np.any(call_gex > 0):
        call_wall = float(uniq_k[int(np.argmax(call_gex))])

    put_strict = in_band & (uniq_k <= S_wall - atm_pad) if S_wall > 0 else in_band
    put_below = in_band & (uniq_k <= S_wall) if S_wall > 0 else in_band
    put_wall: float | None = None
    put_cand_strict = np.where(put_strict, pin_put_gex, np.inf)
    put_cand_below = np.where(put_below, pin_put_gex, np.inf)
    put_cand_band = np.where(in_band, pin_put_gex, np.inf)
    if np.any(put_cand_strict < 0):
        put_wall = float(uniq_k[int(np.argmin(put_cand_strict))])
    elif np.any(put_cand_below < 0):
        put_wall = float(uniq_k[int(np.argmin(put_cand_below))])
    elif np.any(put_cand_band < 0):
        put_wall = float(uniq_k[int(np.argmin(put_cand_band))])
    elif np.any(put_gex < 0):
        put_wall = float(uniq_k[int(np.argmin(put_gex))])
    elif np.any(put_gex > 0):
        put_wall = float(uniq_k[int(np.argmax(put_gex))])

    g_plus: float | None = float(uniq_k[int(np.argmax(net_gex))]) if np.any(net_gex > 0) else None
    g_minus: float | None = float(uniq_k[int(np.argmin(net_gex))]) if np.any(net_gex < 0) else None

    return ExposureTable(
        strikes=uniq_k,
        call_gex=call_gex,
        put_gex=put_gex,
        net_gex=net_gex,
        net_dex=net_dex,
        net_vex=net_vex,
        net_cex=net_cex,
        call_oi=call_oi,
        put_oi=put_oi,
        total_net_gex=float(np.sum(net_gex)),
        total_gross_gex=float(np.sum(np.abs(call_gex)) + np.sum(np.abs(put_gex))),
        total_net_dex=float(np.sum(net_dex)),
        total_net_vex=float(np.sum(net_vex)),
        total_net_cex=float(np.sum(net_cex)),
        call_wall=call_wall,
        put_wall=put_wall,
        g_plus=g_plus,
        g_minus=g_minus,
        pin_call_gex=pin_call_gex,
        pin_put_gex=pin_put_gex,
    )


def find_gamma_flips(
    S0: float,
    K: np.ndarray,
    T: np.ndarray,
    sigma: np.ndarray,
    oi: np.ndarray,
    is_call: np.ndarray,
    *,
    r: float = 0.0418,
    q: float = 0.0,
    multiplier: float = 100.0,
    volume: np.ndarray | None = None,
    alpha_vol: float = 0.0,
    dealer_signs: np.ndarray | None = None,
    band: float = 0.10,
    grid_points: int = 200,
) -> list[float]:
    """Find all roots S* of NetGEX(S) = 0 within [S0*(1-band), S0*(1+band)]
    using a grid scan followed by Brent's method (`scipy.optimize.brentq`).
    """
    K_arr = np.asarray(K, dtype=float)
    if K_arr.size == 0 or S0 <= 0:
        return []

    T_eff = np.maximum(np.asarray(T, dtype=float), T_MIN_YEARS)
    sig_eff = np.maximum(np.asarray(sigma, dtype=float), 1e-4)
    oi_arr = np.maximum(np.asarray(oi, dtype=float), 0.0)
    if volume is not None and alpha_vol > 0.0:
        oi_eff = oi_arr + alpha_vol * np.maximum(np.asarray(volume, dtype=float), 0.0)
    else:
        oi_eff = oi_arr
    call_mask = np.asarray(is_call, dtype=bool)
    signs = np.where(call_mask, 1.0, -1.0) if dealer_signs is None else np.asarray(dealer_signs, dtype=float)
    weights = signs * oi_eff * multiplier

    def net_gex_scalar(s: float) -> float:
        g = compute_greeks_vectorized(s, K_arr, T_eff, r, q, sig_eff, call_mask)
        return float(np.sum(weights * g.gamma) * s * s * 0.01)

    def _scan(b: float) -> list[float]:
        grid = np.linspace(S0 * (1.0 - b), S0 * (1.0 + b), grid_points)
        vals = np.array([net_gex_scalar(float(s)) for s in grid], dtype=float)
        found: list[float] = []
        for i in range(len(grid) - 1):
            va, vb = vals[i], vals[i + 1]
            if va == 0.0:
                found.append(float(grid[i]))
            elif (va > 0.0) != (vb > 0.0):
                try:
                    root = float(brentq(net_gex_scalar, float(grid[i]), float(grid[i + 1]), xtol=1e-4))
                    found.append(root)
                except ValueError:
                    pass
        if vals[-1] == 0.0:
            found.append(float(grid[-1]))
        return found

    roots = _scan(band)
    if not roots and band < 0.15:
        roots = _scan(0.15)
    return roots


def nearest_gamma_flip(roots: Sequence[float], spot: float) -> float | None:
    """Return the Gamma Flip root closest to spot."""
    if not roots:
        return None
    return float(min(roots, key=lambda x: (abs(x - spot), x)))


def compute_flip_zone(
    S0: float,
    K: np.ndarray,
    T: np.ndarray,
    sigma: np.ndarray,
    oi: np.ndarray,
    is_call: np.ndarray,
    *,
    r: float = 0.0418,
    q: float = 0.0,
    multiplier: float = 100.0,
    volume: np.ndarray | None = None,
    alpha_vol: float = 0.0,
    dealer_signs: np.ndarray | None = None,
    band: float = 0.10,
    grid_points: int = 200,
    neutral_frac: float = 0.05,
) -> dict:
    """Compute primary Gamma Flip root, all crossing roots, and continuous Flip Zone
    [zone_low, zone_high] where |NetGEX(S)| <= neutral_frac * GrossGEX(S) around the
    primary crossing (merging nearby roots within 2% of spot).
    """
    K_arr = np.asarray(K, dtype=float)
    if K_arr.size == 0 or S0 <= 0:
        return {"flip": None, "roots": [], "zone_low": None, "zone_high": None}

    T_eff = np.maximum(np.asarray(T, dtype=float), T_MIN_YEARS)
    sig_eff = np.maximum(np.asarray(sigma, dtype=float), 1e-4)
    oi_arr = np.maximum(np.asarray(oi, dtype=float), 0.0)
    if volume is not None and alpha_vol > 0.0:
        oi_eff = oi_arr + alpha_vol * np.maximum(np.asarray(volume, dtype=float), 0.0)
    else:
        oi_eff = oi_arr
    call_mask = np.asarray(is_call, dtype=bool)
    signs = np.where(call_mask, 1.0, -1.0) if dealer_signs is None else np.asarray(dealer_signs, dtype=float)
    signed_w = signs * oi_eff * multiplier
    gross_w = oi_eff * multiplier

    def _net_gross_grid(b: float):
        grid = np.linspace(S0 * (1.0 - b), S0 * (1.0 + b), grid_points)
        g = compute_greeks_vectorized(grid[:, None], K_arr[None, :], T_eff[None, :], r, q, sig_eff[None, :], call_mask[None, :])
        scale = (grid ** 2) * 0.01
        net_vals = (g.gamma @ signed_w) * scale
        gross_vals = (g.gamma @ gross_w) * scale
        return grid, net_vals, gross_vals

    def _net_scalar(s: float) -> float:
        g = compute_greeks_vectorized(s, K_arr, T_eff, r, q, sig_eff, call_mask)
        return float(np.sum(signed_w * g.gamma) * s * s * 0.01)

    b_used = band
    grid, net_vals, gross_vals = _net_gross_grid(b_used)

    def _find_roots(gr: np.ndarray, nv: np.ndarray) -> list[float]:
        found: list[float] = []
        for i in range(len(gr) - 1):
            va, vb = float(nv[i]), float(nv[i + 1])
            if va == 0.0:
                found.append(float(gr[i]))
            elif (va > 0.0) != (vb > 0.0):
                try:
                    found.append(float(brentq(_net_scalar, float(gr[i]), float(gr[i + 1]), xtol=1e-4)))
                except ValueError:
                    pass
        if nv.size and float(nv[-1]) == 0.0:
            found.append(float(gr[-1]))
        return found

    roots = _find_roots(grid, net_vals)
    if not roots and band < 0.15:
        b_used = 0.15
        grid, net_vals, gross_vals = _net_gross_grid(b_used)
        roots = _find_roots(grid, net_vals)

    primary = nearest_gamma_flip(roots, S0)
    if primary is None:
        return {"flip": None, "roots": [], "zone_low": None, "zone_high": None}

    ratio = np.abs(net_vals) / np.maximum(gross_vals, 1e-9)
    idx0 = int(np.argmin(np.abs(grid - primary)))
    left_i = idx0
    while left_i > 0 and ratio[left_i - 1] <= neutral_frac:
        left_i -= 1
    right_i = idx0
    while right_i < len(grid) - 1 and ratio[right_i + 1] <= neutral_frac:
        right_i += 1

    z_lo = float(grid[left_i])
    if left_i > 0 and ratio[left_i - 1] > neutral_frac >= ratio[left_i]:
        denom = float(ratio[left_i - 1] - ratio[left_i])
        if denom > 1e-12:
            t = float((neutral_frac - ratio[left_i]) / denom)
            z_lo = float(grid[left_i] - t * (grid[left_i] - grid[left_i - 1]))

    z_hi = float(grid[right_i])
    if right_i < len(grid) - 1 and ratio[right_i + 1] > neutral_frac >= ratio[right_i]:
        denom = float(ratio[right_i + 1] - ratio[right_i])
        if denom > 1e-12:
            t = float((neutral_frac - ratio[right_i]) / denom)
            z_hi = float(grid[right_i] + t * (grid[right_i + 1] - grid[right_i]))

    near_roots = [rt for rt in roots if abs(rt - primary) <= 0.02 * S0]
    if near_roots:
        z_lo = min(z_lo, min(near_roots))
        z_hi = max(z_hi, max(near_roots))
    z_lo = min(z_lo, primary)
    z_hi = max(z_hi, primary)

    return {
        "flip": primary,
        "roots": roots,
        "zone_low": float(round(z_lo, 4)),
        "zone_high": float(round(z_hi, 4)),
    }


def compute_max_pain(
    K: np.ndarray,
    oi: np.ndarray,
    is_call: np.ndarray,
) -> float | None:
    """Compute Max Pain strike K* minimizing total option intrinsic payout at expiry:
    K* = argmin_{P in K} [ sum_{K<P} OI_call,K (P-K) + sum_{K>P} OI_put,K (K-P) ].
    """
    K_arr = np.asarray(K, dtype=float)
    if K_arr.size == 0:
        return None
    oi_arr = np.maximum(np.asarray(oi, dtype=float), 0.0)
    call_mask = np.asarray(is_call, dtype=bool)

    uniq_k, inv = np.unique(K_arr, return_inverse=True)
    call_oi = np.zeros(uniq_k.size, dtype=float)
    put_oi = np.zeros(uniq_k.size, dtype=float)
    np.add.at(call_oi, inv[call_mask], oi_arr[call_mask])
    np.add.at(put_oi, inv[~call_mask], oi_arr[~call_mask])

    # P[:, None] - uniq_k[None, :]
    diff = uniq_k[:, None] - uniq_k[None, :]
    call_payout = np.maximum(diff, 0.0) @ call_oi
    put_payout = np.maximum(-diff, 0.0) @ put_oi
    total_payout = call_payout + put_payout

    return float(uniq_k[int(np.argmin(total_payout))])


def compute_whatif_matrix(
    S0: float,
    K: np.ndarray,
    T: np.ndarray,
    sigma: np.ndarray,
    oi: np.ndarray,
    is_call: np.ndarray,
    *,
    r: float = 0.0418,
    q: float = 0.0,
    multiplier: float = 100.0,
    volume: np.ndarray | None = None,
    alpha_vol: float = 0.0,
    spot_shocks: Sequence[float] = (-0.02, -0.01, 0.0, 0.01, 0.02),
    iv_shocks: Sequence[float] = (-0.02, 0.0, 0.02),
) -> dict:
    """Recalculate NetGEX(S', sigma') and NetDEX(S', sigma') across a grid of
    price shocks and IV shocks.
    """
    K_arr = np.asarray(K, dtype=float)
    T_arr = np.asarray(T, dtype=float)
    sig_arr = np.asarray(sigma, dtype=float)
    oi_arr = np.asarray(oi, dtype=float)
    vol_arr = np.asarray(volume, dtype=float) if volume is not None else None
    call_mask = np.asarray(is_call, dtype=bool)

    rows = []
    for ds in spot_shocks:
        s_prime = S0 * (1.0 + ds)
        cols = []
        for dv in iv_shocks:
            sig_prime = np.maximum(sig_arr + dv, 0.01)
            exp_tbl = compute_exposures(
                s_prime, K_arr, T_arr, sig_prime, oi_arr, call_mask,
                r=r, q=q, multiplier=multiplier,
                volume=vol_arr, alpha_vol=alpha_vol,
            )
            cols.append({
                "spot_shock_pct": round(ds * 100.0, 2),
                "iv_shock_pts": round(dv * 100.0, 2),
                "spot": round(s_prime, 2),
                "net_gex": round(exp_tbl.total_net_gex, 2),
                "net_dex": round(exp_tbl.total_net_dex, 2),
            })
        rows.append(cols)

    return {
        "spot_shocks_pct": [round(ds * 100.0, 2) for ds in spot_shocks],
        "iv_shocks_pts": [round(dv * 100.0, 2) for dv in iv_shocks],
        "matrix": rows,
    }


def compute_expected_move(
    spot: float,
    call_atm_price: float,
    put_atm_price: float,
    iv_atm: float,
    session_high: float | None = None,
    session_low: float | None = None,
    *,
    has_valid_straddle: bool = True,
) -> dict:
    """Compute 0DTE Straddle Expected Move (0.8 sigma) or IV-ATM fallback when quotes are missing,
    daily 1-sigma in points, and percentage of EM already covered in the current session.
    """
    sigma_day = float(spot) * (float(iv_atm) / SQRT_252) if spot > 0 and iv_atm > 0 else 0.0
    raw_straddle = max(float(call_atm_price) + float(put_atm_price), 0.0)
    if has_valid_straddle and raw_straddle > 0.0:
        straddle = raw_straddle
        em_08 = 0.80 * straddle
        em_source = "straddle"
    else:
        straddle = round(0.79788456 * sigma_day, 4) if sigma_day > 0 else raw_straddle
        em_08 = 0.80 * sigma_day if sigma_day > 0 else 0.80 * raw_straddle
        em_source = "iv_atm"
    if session_high is not None and session_low is not None and em_08 > 0:
        em_covered_pct = ((session_high - session_low) / (2.0 * em_08)) * 100.0
    else:
        em_covered_pct = 0.0
    return {
        "straddle": round(straddle, 2),
        "em_08": round(em_08, 2),
        "sigma_day": round(sigma_day, 2),
        "em_covered_pct": round(em_covered_pct, 2),
        "em_source": em_source,
    }


def sigma_distance(level: float, spot: float, sigma_day: float) -> float:
    """z(L) = (L - S) / sigma_day."""
    if sigma_day <= 0:
        return 0.0
    return (float(level) - float(spot)) / float(sigma_day)


def convert_chain_to_index(level_etf: float, index_price: float, etf_price: float) -> float:
    """Convert an ETF-denominated level (e.g. QQQ) to index/futures points via R = P_index / P_etf."""
    if etf_price <= 0:
        return float(level_etf)
    ratio = float(index_price) / float(etf_price)
    return float(level_etf) * ratio


def lee_ready_sign(trade_price: float, bid: float, ask: float, prev_trade_price: float | None = None) -> int:
    """Adapted Lee-Ready (1991) trade direction inference:
    +1 if p_t > mid, -1 if p_t < mid, tick test sgn(p_t - p_{t-1}) if p_t == mid.
    """
    mid = 0.5 * (bid + ask)
    if trade_price > mid + 1e-12:
        return 1
    if trade_price < mid - 1e-12:
        return -1
    if prev_trade_price is not None:
        if trade_price > prev_trade_price + 1e-12:
            return 1
        if trade_price < prev_trade_price - 1e-12:
            return -1
    return 0


def accumulate_delta_volume(ticks: Iterable[tuple[int, float, float, float]]) -> float:
    """Accumulate signed DeltaVolume = sum(sign_t * dV_t) from a sequence of
    (volume_cumulative, trade_price, bid, ask) updates.
    """
    delta_vol = 0.0
    prev_v: int | None = None
    prev_p: float | None = None
    for v_t, p_t, b_t, a_t in ticks:
        if prev_v is not None:
            dv = v_t - prev_v
            if dv > 0:
                sgn = lee_ready_sign(p_t, b_t, a_t, prev_p)
                delta_vol += sgn * dv
        prev_v = v_t
        prev_p = p_t
    return float(delta_vol)
