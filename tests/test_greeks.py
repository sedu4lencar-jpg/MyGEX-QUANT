import numpy as np
import pytest

from gexlab.core.greeks import (
    accumulate_delta_volume,
    compute_expected_move,
    compute_exposures,
    compute_flip_zone,
    compute_greeks_vectorized,
    compute_max_pain,
    compute_whatif_matrix,
    convert_chain_to_index,
    find_gamma_flips,
    lee_ready_sign,
    nearest_gamma_flip,
    sigma_distance,
)
from gexlab.engine import bsm


def test_vectorized_greeks_match_scalar_bsm_with_q():
    S = 21200.0
    K = np.array([21000.0, 21200.0, 21400.0, 21000.0, 21200.0, 21400.0])
    T = np.full(6, 7.0 / 365.0)
    r = 0.0418
    q = 0.008
    sigma = np.full(6, 0.22)
    is_call = np.array([True, True, True, False, False, False])

    g = compute_greeks_vectorized(S, K, T, r, q, sigma, is_call)
    for idx in range(6):
        opt = "call" if is_call[idx] else "put"
        assert g.delta[idx] == pytest.approx(bsm.delta(S, K[idx], T[idx], r, sigma[idx], opt, q), rel=1e-7)
        assert g.gamma[idx] == pytest.approx(bsm.gamma(S, K[idx], T[idx], r, sigma[idx], q), rel=1e-7)

    # Finite-difference check for Vanna = dDelta / dSigma
    eps = 1e-4
    g_up = compute_greeks_vectorized(S, K, T, r, q, sigma + eps, is_call)
    g_dn = compute_greeks_vectorized(S, K, T, r, q, sigma - eps, is_call)
    fd_vanna = (g_up.delta - g_dn.delta) / (2.0 * eps)
    np.testing.assert_allclose(g.vanna, fd_vanna, rtol=1e-4, atol=1e-5)

    # Finite-difference check for Charm = -dDelta / dT
    dt = 1e-6
    g_tup = compute_greeks_vectorized(S, K, T + dt, r, q, sigma, is_call)
    g_tdn = compute_greeks_vectorized(S, K, T - dt, r, q, sigma, is_call)
    fd_charm = -(g_tup.delta - g_tdn.delta) / (2.0 * dt)
    np.testing.assert_allclose(g.charm_annual, fd_charm, rtol=1e-3, atol=1e-3)


@pytest.mark.parametrize("dte_days", [0.25 / 365.0, 14.0 / 365.0])
def test_call_wall_and_put_wall_labels_never_swap(dte_days: float):
    """Rótulos blindados: Call Wall never swaps sign or position with Put Wall in 0DTE or 14d."""
    S = 21200.0
    strikes = np.array([20950.0, 21050.0, 21200.0, 21300.0, 21350.0])
    # Calls heavy at 21350, Puts heavy at 21050
    K = np.concatenate([strikes, strikes])
    is_call = np.array([True] * 5 + [False] * 5)
    call_oi = np.array([50.0, 100.0, 200.0, 600.0, 15000.0])
    put_oi = np.array([500.0, 15000.0, 200.0, 100.0, 50.0])
    oi = np.concatenate([call_oi, put_oi])
    T = np.full(10, dte_days)
    sigma = np.full(10, 0.20)

    exp = compute_exposures(S, K, T, sigma, oi, is_call)
    assert exp.call_wall == 21350.0
    assert exp.put_wall == 21050.0
    assert np.all(exp.call_gex >= 0.0)
    assert np.all(exp.put_gex <= 0.0)
    assert exp.g_plus == 21350.0
    assert exp.g_minus == 21050.0


def test_walls_remain_stable_across_intraday_spot_moves():
    """Call Wall stays >= spot (resistance) and Put Wall <= spot (support) without chasing ticks."""
    strikes = np.array([677.0, 678.0, 679.0, 680.0, 681.0, 683.0])
    K = np.concatenate([strikes, strikes])
    is_call = np.array([True] * 6 + [False] * 6)
    call_oi = np.array([500.0, 800.0, 1200.0, 9000.0, 25000.0, 4000.0])
    put_oi = np.array([28000.0, 6000.0, 3000.0, 7000.0, 900.0, 200.0])
    oi = np.concatenate([call_oi, put_oi])
    T = np.full(12, 0.25 / 365.0)
    sigma = np.full(12, 0.20)

    # Inside the [677, 681] corridor, both walls remain locked at 677 and 681 regardless of tick noise
    for spot_tick in (677.26, 678.80, 679.50, 680.50):
        exp = compute_exposures(spot_tick, K, T, sigma, oi, is_call)
        assert exp.call_wall == 681.0
        assert exp.put_wall == 677.0

    # When spot is 681.01 (1 cent past 681), 681 does NOT immediately hijack Put Wall (< 0.25*step pad)
    exp_near = compute_exposures(681.01, K, T, sigma, oi, is_call)
    assert exp_near.call_wall == 683.0
    assert exp_near.put_wall == 677.0

    # When spot breaks cleanly above 681 (e.g. 682.34), Call Wall steps up to 683
    exp_brk = compute_exposures(682.34, K, T, sigma, oi, is_call)
    assert exp_brk.call_wall == 683.0
    assert exp_brk.put_wall <= 682.34 <= exp_brk.call_wall


def test_gamma_flip_brent_and_max_pain():
    S0 = 21200.0
    K = np.array([20800.0, 21500.0, 20800.0, 21500.0])
    is_call = np.array([True, True, False, False])
    oi = np.array([100.0, 4000.0, 4000.0, 100.0])
    T = np.full(4, 3.0 / 365.0)
    sigma = np.full(4, 0.20)

    roots = find_gamma_flips(S0, K, T, sigma, oi, is_call, band=0.10, grid_points=200)
    assert len(roots) >= 1
    flip = nearest_gamma_flip(roots, S0)
    assert flip is not None
    assert 20800.0 < flip < 21500.0

    mp = compute_max_pain(K, oi, is_call)
    assert mp in (20800.0, 21500.0)


def test_whatif_em_and_lee_ready():
    S0 = 21000.0
    K = np.array([21000.0, 21000.0])
    T = np.array([1.0 / 365.0, 1.0 / 365.0])
    sigma = np.array([0.22, 0.22])
    oi = np.array([1000.0, 1000.0])
    is_call = np.array([True, False])

    wf = compute_whatif_matrix(S0, K, T, sigma, oi, is_call)
    assert len(wf["matrix"]) == 5
    assert len(wf["matrix"][0]) == 3

    em = compute_expected_move(21000.0, 120.0, 110.0, 0.20, session_high=21100.0, session_low=20916.0)
    assert em["straddle"] == 230.0
    assert em["em_08"] == 184.0
    assert em["sigma_day"] > 0
    assert em["em_covered_pct"] == pytest.approx(50.0, rel=1e-2)
    assert sigma_distance(21000.0 + em["sigma_day"], 21000.0, em["sigma_day"]) == pytest.approx(1.0, rel=1e-4)
    assert convert_chain_to_index(500.0, 21000.0, 500.0) == pytest.approx(21000.0)

    assert lee_ready_sign(10.05, 10.00, 10.04) == 1
    assert lee_ready_sign(9.99, 10.00, 10.04) == -1
    assert lee_ready_sign(10.02, 10.00, 10.04, prev_trade_price=10.00) == 1

    dv = accumulate_delta_volume([
        (100, 10.00, 9.98, 10.02),
        (150, 10.03, 9.98, 10.02),  # +50 buy
        (180, 9.97, 9.98, 10.02),   # -30 sell
    ])
    assert dv == 20.0


def test_flip_zone_and_oi_vol_coherence():
    S0 = 600.0
    K = np.array([590.0, 610.0, 590.0, 610.0])
    is_call = np.array([True, True, False, False])
    oi = np.array([200.0, 3000.0, 1000.0, 100.0])
    vol = np.array([0.0, 500.0, 12000.0, 0.0])  # Heavy intraday put volume shifts Flip UP toward calls
    T = np.full(4, 2.0 / 365.0)
    sigma = np.full(4, 0.20)

    fz_oi = compute_flip_zone(S0, K, T, sigma, oi, is_call, r=0.0, q=0.0, band=0.10, grid_points=200)
    fz_vol = compute_flip_zone(S0, K, T, sigma, oi, is_call, r=0.0, q=0.0, volume=vol, alpha_vol=0.5, band=0.10, grid_points=200)

    assert fz_oi["flip"] is not None and fz_vol["flip"] is not None
    assert fz_vol["flip"] > fz_oi["flip"]
    assert fz_vol["zone_low"] < fz_vol["flip"] < fz_vol["zone_high"]

    # Net GEX at spot must agree in sign with (S0 - flip) under the same volume weighting
    exp_vol = compute_exposures(S0, K, T, sigma, oi, is_call, r=0.0, q=0.0, volume=vol, alpha_vol=0.5)
    assert (exp_vol.total_net_gex > 0) == (S0 > fz_vol["flip"])
