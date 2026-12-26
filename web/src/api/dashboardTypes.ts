export interface DashboardState {
  timestamp: string;
  ticker: string;
  unit: string;
  basis: number;
  unit_transforms?: Record<string, { scale: number; offset: number; tick_step: number }>;
  stream: {
    mode: "ws_live" | "rest_realtime" | "rest_fallback" | "free_realtime" | "demo";
    ws_connected: boolean;
    subscribed_options: number;
    subscribed_equities: number;
    last_ws_msg_ts: string | null;
    last_rest_poll_ts: string | null;
    error: string | null;
    spot_sources?: Record<string, string>;
  };
  data_quality?: {
    status: "ok" | "degraded";
    valid_contracts: number;
    total_contracts: number;
    valid_pct: number;
    chain_age_s: number | null;
    macro_age_s: number | null;
    warnings: string[];
  };
  kpis: {
    spot: number;
    vwap: number;
    regime: "+GAMMA" | "-GAMMA";
    net_gex: number;
    net_vex: number;
    net_cex: number;
    flip_live: number | null;
    flip_pub: number | null;
    flip_dist_live: number | null;
    flip_dist_pub: number | null;
    macro_bias: { m1: string; m5: string; m15: string };
    roro: {
      score: number;
      score_15m?: number;
      score_d1?: number;
      direction?: string;
      min_score: number;
      max_score: number;
      regime: string;
      model?: string;
      absorption_ratio?: number;
      turbulence?: number;
      contributions: Array<{
        asset: string;
        label: string;
        sign: number;
        z_15m: number;
        z_d1: number;
        pct_15m?: number;
        pct_d1?: number;
        contribution: number;
        beta?: number;
        corr?: number;
        weight?: number;
      }>;
    };
    tech_leadership_pp: number;
    tech_leadership_15m_pp?: number;
    tech_leadership_5m_pp?: number;
    ndx_pct?: number;
    spx_pct?: number;
    vix_last?: number | null;
    vix_day_pct?: number | null;
  };
  levels: {
    cw_14d: number | null;
    cw_0dte: number | null;
    g_plus: number | null;
    gamma_flip: number | null;
    flip_zone_low?: number | null;
    flip_zone_high?: number | null;
    flip_14d?: number | null;
    max_pain: number | null;
    g_minus: number | null;
    pw_0dte: number | null;
    pw_14d: number | null;
    cw_14d_gex?: number | null;
    cw_0dte_gex?: number | null;
    pw_0dte_gex?: number | null;
    pw_14d_gex?: number | null;
    cw_geral?: number | null;
    pw_geral?: number | null;
    cw_vol?: number | null;
    pw_vol?: number | null;
    qqq_spot: number;
    ndx_spot?: number;
    spy_spot?: number;
    spx_spot?: number;
    ratio_nq_chain: number;
  };
  mex_execution?: {
    brt_time: string;
    disable_0dte: boolean;
    window_blocked: boolean;
    news_blocked: boolean;
    active_news: string | null;
    blocked_reasons: string[];
    macro_profile: string;
    macro_confirmed: boolean;
    exit_on_macro_flip: boolean;
    active_wall_state: string;
    em_source: string;
  };
  day_map: {
    open: number;
    prev_close: number;
    from_open_pts: number;
    from_open_pct: number;
    em_08: number;
    sigma_day: number;
    em_covered_pct: number;
    straddle_remaining: number;
    overnight_high: number;
    overnight_low: number;
    flip_pub: number | null;
    flip_live: number | null;
    flip_sigma: number;
  };
  zones: {
    ACIMA: KeyZoneItem[];
    NO_PRECO: KeyZoneItem[];
    ABAIXO: KeyZoneItem[];
  };
  comparison: Array<{
    key: string;
    label: string;
    published: number | null;
    live: number | null;
    delta: number | null;
  }>;
  published_label: string;
  breadth: {
    sectors: Array<{
      sector: string;
      weight_pct: number;
      day_pct: number;
      m15_pct: number;
      pts_nq: number;
    }>;
    total_pts_nq: number;
    coverage_weight_pct: number;
    weighted_avg_pct?: number;
    heatmap: Array<{
      ticker: string;
      sector: string;
      weight: number;
      change_pct: number;
    }>;
    megacaps: {
      up: number;
      down: number;
      items: Array<{ ticker: string; change_pct: number; m15_pct?: number }>;
    };
    semis_filter?: {
      status: string;
      day_pct: number;
      m15_pct: number;
    };
    semis_vs_nq?: {
      m15_pp: number;
      d1_pp: number;
      series: Array<{ ts: string; value: number }>;
    };
    megacaps_vs_nq?: {
      m15_pp: number;
      d1_pp: number;
      series: Array<{ ts: string; value: number }>;
    };
    equities_15m_real?: boolean;
    sector_series?: Array<{ ts: string; sectors: Record<string, number> }>;
  };
  macro_direction: Array<{
    asset: string;
    proxy: string;
    inverted: boolean;
    last: number;
    m1_pct: number;
    m5_pct: number;
    m15_pct: number;
    d1_pct: number;
    beta_spx?: number;
    corr_spx?: number;
    is_negative_beta?: boolean;
  }>;
  synthetic_macro?: {
    benchmark: string;
    negative_beta_assets: string[];
    synthetic_composite_z: number;
    covariance: {
      assets: string[];
      min_var_weights: Record<string, number>;
    };
  };
  gex_by_strike: Array<{
    strike: number;
    call_gex: number;
    put_gex: number;
    net_gex: number;
    net_dex?: number;
    dhp?: number;
    net_cex?: number;
    net_vex?: number;
    delta_vol: number;
  }>;
  sessions?: Array<{
    name: string;
    hours: string;
    high: number;
    low: number;
    range: number;
    status: string;
  }>;
  macro_readings?: Array<{
    horizon: string;
    regime: string;
    summary: string;
  }>;
  gex_by_expiry_matrix?: {
    dtes: number[];
    rows: Array<{
      strike: number;
      vol_0dte: number;
      cells: Record<string, number>;
      total: number;
    }>;
  };
  beyond_gex?: {
    kpis: {
      iv_atm_pct: number;
      skew_25d: number;
      term_ratio: number;
      pcr_oi: number;
      pcr_vol: number;
      net_dex: number;
      net_vex: number;
      net_cex: number;
    };
    surface_by_expiry: Array<{
      expiry: string;
      dte: number;
      iv_atm_pct: number;
      skew_25d: number;
      em_pts: number;
      pcr_oi: number;
      pcr_vol: number;
    }>;
    exposures_by_price: Array<{
      strike: number;
      gex: number;
      vanna: number;
      charm: number;
    }>;
    flow_of_day: Array<{
      contract: string;
      strike: number;
      dte: number;
      volume: number;
      oi: number;
      vol_oi: number;
      premium: number;
      iv_pct: number;
    }>;
  };
  candles_m1: Array<{
    time: number;
    open: number;
    high: number;
    low: number;
    close: number;
  }>;
  candles_m1_delta?: Array<{
    time: number;
    open: number;
    high: number;
    low: number;
    close: number;
  }>;
  iv_band?: {
    iv_atm_30d_pct: number;
    iv_atm_0dte_pct: number;
    iv_source: string;
    prev_close: number;
    open: number;
    iv_history: Array<{ ts: string; iv_30d_pct: number }>;
  };
  secondary_conversion: {
    asset: string;
    label: string;
    ratio: number;
    equiv_price: number;
  } | null;
}

export interface KeyZoneItem {
  min_price: number;
  max_price: number;
  center: number;
  score: number;
  factors: string[];
  distance_pts: number;
  distance_sigma: number;
  status: "testando" | "intacta" | "rompida";
  wall_state?: "intacta" | "testando" | "rejeicao" | "rompimento" | "aceitacao";
  bucket: "ACIMA" | "NO_PRECO" | "ABAIXO";
}

export interface SparklineSeries {
  window: "1h" | "4h" | "24h";
  series: Record<
    string,
    {
      label: string;
      proxy: string;
      invert: boolean;
      points: Array<{ ts: string; value: number }>;
      last: number | null;
      change_pct: number;
    }
  >;
}

export interface FolegoResponse {
  ticker: string;
  rows: Array<{
    timeframe: string;
    candles: number;
    status: "com fôlego" | "perdendo fôlego" | "cansado";
    phrase: string;
    rsi: number;
    badges: Record<"DIV" | "RSI" | "MACD" | "ADX" | "ER" | "ESTIC", boolean>;
    active_count: number;
    new_extreme_6c_pct: number;
  }>;
}

export interface WhatIfResponse {
  ticker: string;
  spot: number;
  spot_shocks_pct: number[];
  iv_shocks_pts: number[];
  matrix: Array<
    Array<{
      spot_shock_pct: number;
      iv_shock_pts: number;
      spot: number;
      net_gex: number;
      net_dex: number;
    }>
  >;
}
