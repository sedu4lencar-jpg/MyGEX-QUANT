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
