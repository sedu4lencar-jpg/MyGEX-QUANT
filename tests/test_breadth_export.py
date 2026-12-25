from gexlab.analytics.breadth import (
    compute_roro_score,
    compute_sector_breadth,
    compute_tech_leadership,
    load_ndx_config,
)
from gexlab.analytics.export_tv import build_tv_export_string


def test_breadth_and_roro():
    cfg = load_ndx_config()
    total_stocks = sum(len(v) for v in cfg["sectors"].values())
    assert total_stocks == 29

    rets_day = {t: 0.01 for s in cfg["sectors"].values() for t in s}
    rets_15m = {t: 0.002 for s in cfg["sectors"].values() for t in s}
    res = compute_sector_breadth(rets_day, rets_15m, nq_price=21000.0, cfg=cfg)
    assert len(res["sectors"]) == 5
    assert len(res["heatmap"]) == 29
    assert res["megacaps"]["up"] == 8
    assert res["total_pts_nq"] > 0

    assert compute_tech_leadership(0.015, 0.008) == 0.7

    roro = compute_roro_score(
        {"SPX": [100, 101, 103], "VIX": [20, 19, 17], "USDJPY": [150, 151, 152], "US10": [4.3, 4.2, 4.1], "DXY": [105, 104, 103]},
        {"SPX": [98, 100, 103], "VIX": [22, 20, 17], "USDJPY": [149, 150, 152], "US10": [4.4, 4.2, 4.1], "DXY": [106, 104, 103]},
    )
    assert roro["regime"] == "Risk-on"
    assert roro["score"] > 0


def test_export_tv_format():
    s = build_tv_export_string(
        "2026-12-24",
        cw14=21600, cw0=21450, mp0=21250, pw0=21050, pw14=20900, flip=21200, gp=21450, pw=21050,
    )
    assert s == "NQ_MAP=2026-12-24;CW14:21600;CW0:21450;MP0:21250;PW0:21050;PW14:20900;FLIP:21200;GP:21450;PW:21050"


def test_covariance_and_negative_beta():
    import numpy as np
    from gexlab.analytics.breadth import (
        compute_synthetic_macro_analytics,
        ols_beta_stats,
        sample_covariance,
    )

    rm = np.array([0.01, -0.02, 0.015, -0.005, 0.02, -0.01])
    r_pos = 2.0 * rm
    r_neg = -1.5 * rm

    assert sample_covariance(r_pos, rm) > 0
    b_pos = ols_beta_stats(r_pos, rm)
    assert abs(b_pos["beta"] - 2.0) < 1e-4
    assert b_pos["is_negative_beta"] is False
    assert abs(b_pos["r_squared"] - 1.0) < 1e-4

    b_neg = ols_beta_stats(r_neg, rm)
    assert abs(b_neg["beta"] + 1.5) < 1e-4
    assert b_neg["is_negative_beta"] is True

    syn = compute_synthetic_macro_analytics({
        "SPX": [100.0, 101.0, 99.0, 100.5, 100.0, 102.0],
        "VIX": [20.0, 19.0, 21.0, 19.5, 20.0, 18.0],
    }, benchmark_key="SPX")
    assert "VIX" in syn["negative_beta_assets"]
    assert abs(sum(syn["covariance"]["min_var_weights"].values()) - 1.0) < 1e-3


def test_roro_ewma_beta_and_absorption_ratio():
    import numpy as np

    rng = np.random.default_rng(7)
    # 40-step macro factor where SPX rises, VIX & DXY fall (negative beta), and US10 empirically co-moves positively with SPX
    n = 40
    f = rng.normal(0.001, 0.004, size=n)
    f[-3:] = 0.009  # strong risk-on finish

    def build_series(start: float, beta: float, noise_sd: float = 0.0004) -> list[float]:
        px = [start]
        for k in range(n):
            r = beta * f[k] + float(rng.normal(0.0, noise_sd))
            px.append(round(px[-1] * float(np.exp(r)), 4))
        return px

    d1_map = {
        "SPX": build_series(5900.0, 1.0, 0.0001),
        "VIX": build_series(18.0, -3.5, 0.002),
        "USDJPY": build_series(154.0, 0.8, 0.0004),
        "US10": build_series(4.40, 1.2, 0.0004),  # empirically positive beta vs SPX here
        "DXY": build_series(105.0, -0.7, 0.0004),
    }
    short_map = {k: v[-4:] for k, v in d1_map.items()}
    res = compute_roro_score(short_map, d1_map, horizon_step_ratio=3.0)

    assert res["model"] == "ewma_cov_beta"
    assert res["absorption_ratio"] > 0.65
    assert res["regime"] == "Risk-on"
    us10_row = next(c for c in res["contributions"] if c["asset"] == "US10")
    vix_row = next(c for c in res["contributions"] if c["asset"] == "VIX")
    assert us10_row["sign"] == 1
    assert us10_row["beta"] > 0.5
    assert vix_row["sign"] == -1
    assert vix_row["beta"] < -1.0

    # Tiny 2-point wiggle vs larger EWMA volatility must stay ~0σ (no +-0.707 artifact)
    tiny_short = {k: [v[-1], round(v[-1] * 1.00001, 6)] for k, v in d1_map.items()}
    res_tiny = compute_roro_score(tiny_short, d1_map, horizon_step_ratio=0.2)
    spx_tiny = next(c for c in res_tiny["contributions"] if c["asset"] == "SPX")
    assert abs(spx_tiny["z_15m"]) < 0.1


def test_roro_active_timestamp_alignment():
    from datetime import datetime, timedelta, timezone
    import numpy as np

    t0 = datetime(2026, 12, 20, 14, 30, tzinfo=timezone.utc)
    # First 25 bars active negative correlation between DXY and SPX; last 10 bars DXY frozen flat while SPX moves
    spx_pts, dxy_pts, vix_pts = [], [], []
    spx, dxy, vix = 5900.0, 106.0, 17.0
    rng = np.random.default_rng(11)
    for i in range(35):
        ts = (t0 + timedelta(minutes=5 * i)).isoformat()
        r = float(rng.normal(0.0, 0.003))
        spx *= float(np.exp(r))
        vix *= float(np.exp(-2.5 * r))
        if i < 25:
            dxy *= float(np.exp(-0.8 * r))
        spx_pts.append({"ts": ts, "value": round(spx, 4)})
        vix_pts.append({"ts": ts, "value": round(vix, 4)})
        dxy_pts.append({"ts": ts, "value": round(dxy, 4)})

    cov_ts = {"SPX": spx_pts, "VIX": vix_pts, "DXY": dxy_pts}
    d1_vals = {k: [p["value"] for p in pts] for k, pts in cov_ts.items()}
    short_vals = {k: v[-3:] for k, v in d1_vals.items()}
    res = compute_roro_score(short_vals, d1_vals, horizon_step_ratio=2.0, cov_history_ts=cov_ts)
    dxy_row = next(c for c in res["contributions"] if c["asset"] == "DXY")
    assert dxy_row["corr"] < -0.90
    assert dxy_row["beta"] < -0.50


