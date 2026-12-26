import type { DashboardState, KeyZoneItem } from "../api/dashboardTypes";

function roundStep(val: number, tickStep: number): number {
  if (tickStep >= 0.25) {
    return Math.round(Math.round(val * 4.0) / 4.0 * 100) / 100;
  }
  return Math.round(val * 100) / 100;
}

export function convertDashboardState(state: DashboardState, targetUnit: string): DashboardState {
  const dstKey = (targetUnit || state.unit).toUpperCase();
  const srcKey = (state.unit || state.ticker).toUpperCase();
  if (!dstKey || dstKey === srcKey) {
    return state;
  }
  const transforms = state.unit_transforms;
  if (!transforms || !transforms[dstKey]) {
    return state;
  }
  const src = transforms[srcKey] ?? { scale: 1.0, offset: 0.0, tick_step: 0.01 };
  const dst = transforms[dstKey];
  const srcScale = src.scale || 1.0;

  const px = (v: number | null): number | null => {
    if (v == null || Number.isNaN(v)) return v;
    const native = (v - src.offset) / srcScale;
    return roundStep(native * dst.scale + dst.offset, dst.tick_step);
  };

  const dp = (v: number | null): number | null => {
    if (v == null || Number.isNaN(v)) return v;
    return Math.round(((v / srcScale) * dst.scale) * 100) / 100;
  };

  const spotNew = px(state.kpis.spot) ?? state.kpis.spot;
  const spotNative = (state.kpis.spot - src.offset) / srcScale;

  const mapZones = (list: KeyZoneItem[]): KeyZoneItem[] =>
    list.map((z) => ({
      ...z,
      min_price: px(z.min_price) ?? z.min_price,
      max_price: px(z.max_price) ?? z.max_price,
      distance_pts: dp(z.distance_pts) ?? z.distance_pts,
    }));

  return {
    ...state,
    unit: dstKey,
    basis: Math.round((spotNew - spotNative) * 100) / 100,
    kpis: {
      ...state.kpis,
      spot: spotNew,
      vwap: px(state.kpis.vwap) ?? state.kpis.vwap,
      flip_live: px(state.kpis.flip_live),
      flip_pub: px(state.kpis.flip_pub),
      flip_dist_live: dp(state.kpis.flip_dist_live),
      flip_dist_pub: dp(state.kpis.flip_dist_pub),
    },
    levels: {
      ...state.levels,
      cw_14d: px(state.levels.cw_14d),
      cw_0dte: px(state.levels.cw_0dte),
      g_plus: px(state.levels.g_plus),
      gamma_flip: px(state.levels.gamma_flip),
      flip_zone_low: state.levels.flip_zone_low != null ? px(state.levels.flip_zone_low) : state.levels.flip_zone_low,
      flip_zone_high: state.levels.flip_zone_high != null ? px(state.levels.flip_zone_high) : state.levels.flip_zone_high,
      flip_14d: state.levels.flip_14d != null ? px(state.levels.flip_14d) : state.levels.flip_14d,
      max_pain: px(state.levels.max_pain),
      g_minus: px(state.levels.g_minus),
      pw_0dte: px(state.levels.pw_0dte),
      pw_14d: px(state.levels.pw_14d),
      cw_geral: state.levels.cw_geral != null ? px(state.levels.cw_geral) : state.levels.cw_geral,
      pw_geral: state.levels.pw_geral != null ? px(state.levels.pw_geral) : state.levels.pw_geral,
      cw_vol: state.levels.cw_vol != null ? px(state.levels.cw_vol) : state.levels.cw_vol,
      pw_vol: state.levels.pw_vol != null ? px(state.levels.pw_vol) : state.levels.pw_vol,
    },
    day_map: {
      ...state.day_map,
      open: px(state.day_map.open) ?? state.day_map.open,
      prev_close: px(state.day_map.prev_close) ?? state.day_map.prev_close,
      from_open_pts: dp(state.day_map.from_open_pts) ?? state.day_map.from_open_pts,
      em_08: dp(state.day_map.em_08) ?? state.day_map.em_08,
      sigma_day: Math.max(dp(state.day_map.sigma_day) ?? state.day_map.sigma_day, 0.05),
      straddle_remaining: dp(state.day_map.straddle_remaining) ?? state.day_map.straddle_remaining,
      overnight_high: px(state.day_map.overnight_high) ?? state.day_map.overnight_high,
      overnight_low: px(state.day_map.overnight_low) ?? state.day_map.overnight_low,
      flip_pub: px(state.day_map.flip_pub),
      flip_live: px(state.day_map.flip_live),
    },
    zones: {
      ACIMA: mapZones(state.zones.ACIMA),
      NO_PRECO: mapZones(state.zones.NO_PRECO),
      ABAIXO: mapZones(state.zones.ABAIXO),
    },
    comparison: state.comparison.map((row) => {
      if (row.key === "net_gex") return row;
      const pTr = px(row.published);
      const lTr = px(row.live);
      const dTr = pTr != null && lTr != null ? Math.round((lTr - pTr) * 100) / 100 : null;
      return { ...row, published: pTr, live: lTr, delta: dTr };
    }),
    gex_by_strike: state.gex_by_strike.map((g) => ({
      ...g,
      strike: px(g.strike) ?? g.strike,
    })),
    candles_m1: state.candles_m1
      ? state.candles_m1.map((b) => ({
          ...b,
          open: px(b.open) ?? b.open,
          high: px(b.high) ?? b.high,
          low: px(b.low) ?? b.low,
          close: px(b.close) ?? b.close,
        }))
      : state.candles_m1,
    iv_band: state.iv_band
      ? {
          ...state.iv_band,
          prev_close: px(state.iv_band.prev_close) ?? state.iv_band.prev_close,
          open: px(state.iv_band.open) ?? state.iv_band.open,
        }
      : state.iv_band,
    sessions: state.sessions?.map((s) => ({
      ...s,
      high: s.high > 0 ? (px(s.high) ?? s.high) : s.high,
      low: s.low > 0 ? (px(s.low) ?? s.low) : s.low,
      range: s.range > 0 ? (dp(s.range) ?? s.range) : s.range,
    })),
    gex_by_expiry_matrix: state.gex_by_expiry_matrix
      ? {
          ...state.gex_by_expiry_matrix,
          rows: state.gex_by_expiry_matrix.rows.map((r) => ({
            ...r,
            strike: px(r.strike) ?? r.strike,
          })),
        }
      : state.gex_by_expiry_matrix,
    beyond_gex: state.beyond_gex
      ? {
          ...state.beyond_gex,
          exposures_by_price: state.beyond_gex.exposures_by_price.map((ep) => ({
            ...ep,
            strike: px(ep.strike) ?? ep.strike,
          })),
        }
      : state.beyond_gex,
  };
}
