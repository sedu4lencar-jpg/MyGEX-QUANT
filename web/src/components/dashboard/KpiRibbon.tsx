import type { DashboardState } from "../../api/dashboardTypes";

interface Props {
  state: DashboardState;
  unit: string;
  unitOptions: string[];
  onSelectUnit: (u: string) => void;
}

const fmtNum = (v: number | null | undefined, d = 2) =>
  v == null ? "—" : v.toLocaleString("pt-BR", { minimumFractionDigits: d, maximumFractionDigits: d });

export default function KpiRibbon({ state, unit, unitOptions, onSelectUnit }: Props) {
  const { kpis, day_map } = state;
  const isPosGamma = kpis.regime === "+GAMMA";
  const roroCls =
    kpis.roro.regime === "Risk-on" ? "op-pos" : kpis.roro.regime === "Risk-off" ? "op-neg" : "op-warn";
  const leadCls = kpis.tech_leadership_pp >= 0 ? "op-pos" : "op-neg";
  const leadDesc =
    kpis.tech_leadership_pp >= 0.25
      ? "tech liderando o movimento"
      : kpis.tech_leadership_pp <= -0.25
      ? "tech atrasada vs SPX"
      : "sem liderança clara · ↗ tech recuperando";
  const decimals = kpis.spot >= 1000 ? 1 : 2;

  return (
    <div className="op-kpi-ribbon">
      <div className="op-kpi-card">
        <div className="op-kpi-label">
          <span>
            {state.ticker === "NDX" ? "NASDAQ 100" : state.ticker}{" "}
            <span className="op-badge ok" style={{ marginLeft: 4 }}>
              {state.stream.ws_connected
                ? "AO VIVO"
                : state.stream.mode === "rest_realtime"
                ? "SCHWAB REST"
                : state.stream.mode.toUpperCase()}
            </span>
          </span>
          {unitOptions.length > 1 ? (
            <span style={{ display: "inline-flex", gap: 3, flexWrap: "wrap" }}>
              {unitOptions.map((u) => (
                <button
                  key={u}
                  type="button"
                  className={`op-pill ${unit === u ? "active" : ""}`}
                  style={{ padding: "1px 6px", fontSize: 10 }}
                  onClick={() => onSelectUnit(u)}
                >
                  {u}
                </button>
              ))}
            </span>
          ) : (
            <span className="op-pill active">{unit}</span>
          )}
        </div>
        <div className="op-kpi-value">
          {fmtNum(kpis.spot, decimals)}{" "}
          <span style={{ fontSize: 11 }} className={day_map.from_open_pct >= 0 ? "op-pos" : "op-neg"}>
            {day_map.from_open_pct >= 0 ? `+${day_map.from_open_pct.toFixed(2)}%` : `${day_map.from_open_pct.toFixed(2)}%`}
          </span>
        </div>
        <div className="op-kpi-sub">
          VWAP {fmtNum(kpis.vwap, decimals)} ·{" "}
          <span className={kpis.spot >= kpis.vwap ? "op-pos" : "op-neg"}>
            {kpis.spot >= kpis.vwap ? "+" : ""}
            {fmtNum(kpis.spot - kpis.vwap, decimals)} pts
          </span>
          {(unit === "MNQ" || unit === "NQ") && state.stream.spot_sources?.NQ && (
            <> · NQ: {state.stream.spot_sources.NQ}</>
          )}
          {(unit === "MES" || unit === "ES") && state.stream.spot_sources?.ES && (
            <> · ES: {state.stream.spot_sources.ES}</>
          )}
        </div>
      </div>

      <div className="op-kpi-card">
        <div className="op-kpi-label">
          <span>Regime de Gamma</span>
          <span className={`op-badge ${isPosGamma ? "ok" : "on"}`}>{kpis.regime}</span>
        </div>
        <div className={`op-kpi-value ${isPosGamma ? "op-pos" : "op-neg"}`} style={{ fontSize: 15 }}>
          {kpis.regime}
        </div>
        <div className="op-kpi-sub">
          {isPosGamma
            ? "amortecedor · tende a segurar e fazer range"
            : "acelerador · tende a ampliar movimentos"}
        </div>
      </div>

      <div className="op-kpi-card">
        <div className="op-kpi-label">
          <span>Distância ao Flip</span>
        </div>
        <div className={`op-kpi-value ${(kpis.flip_dist_live ?? 0) >= 0 ? "op-pos" : "op-neg"}`}>
          {kpis.flip_dist_live != null
            ? `${kpis.flip_dist_live >= 0 ? "+" : ""}${fmtNum(kpis.flip_dist_live, 1)} pts`
            : "—"}
        </div>
        <div className="op-kpi-sub">
          zero gamma {fmtNum(kpis.flip_live, decimals)} · {(kpis.flip_dist_live ?? 0) >= 0 ? "acima" : "abaixo"}
          {state.levels.flip_zone_low != null && state.levels.flip_zone_high != null && state.levels.flip_zone_high > state.levels.flip_zone_low && (
            <> · zone {fmtNum(state.levels.flip_zone_low, decimals)}–{fmtNum(state.levels.flip_zone_high, decimals)}</>
          )}
          {state.levels.flip_14d != null && (
            <> · 14d {fmtNum(state.levels.flip_14d, decimals)}</>
          )}
        </div>
      </div>

      <div className="op-kpi-card">
        <div className="op-kpi-label">
          <span>Viés Macro</span>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 2, fontSize: 11, fontFamily: "JetBrains Mono" }}>
          {(
            [
              ["1m", kpis.macro_bias.m1],
              ["5m", kpis.macro_bias.m5],
              ["15m", kpis.macro_bias.m15],
            ] as const
          ).map(([lbl, reg]) => (
            <div key={lbl}>
              <span className="op-muted">{lbl}:</span>{" "}
              <span className={reg === "Risk-on" ? "op-pos" : reg === "Risk-off" ? "op-neg" : "op-warn"}>
                {reg === "Neutro" ? "Macro misto" : reg}
              </span>
            </div>
          ))}
        </div>
      </div>

      <div className="op-kpi-card">
        <div className="op-kpi-label">
          <span>Risk-on / Risk-off</span>
          <span className={`op-badge ${kpis.roro.regime === "Risk-on" ? "ok" : kpis.roro.regime === "Risk-off" ? "on" : "warn"}`}>
            {kpis.roro.regime}
          </span>
        </div>
        <div className={`op-kpi-value ${roroCls}`}>
          {kpis.roro.score >= 0 ? `+${kpis.roro.score}` : kpis.roro.score}{" "}
          <span style={{ fontSize: 12 }} className="op-muted">{kpis.roro.regime}</span>
        </div>
        <div className="op-kpi-sub" title={kpis.roro.absorption_ratio != null ? `β EWMA · AR ${Math.round(kpis.roro.absorption_ratio * 100)}% (PCA acoplamento)` : undefined}>
          {kpis.roro.score_15m != null && kpis.roro.score_d1 != null
            ? `15m ${kpis.roro.score_15m >= 0 ? `+${kpis.roro.score_15m}` : kpis.roro.score_15m} · D1 ${kpis.roro.score_d1 >= 0 ? `+${kpis.roro.score_d1}` : kpis.roro.score_d1}${kpis.roro.direction ? ` · ${kpis.roro.direction}` : ""}`
            : kpis.roro.regime === "Risk-on"
            ? "apetite a risco"
            : kpis.roro.regime === "Risk-off"
            ? "aversão a risco"
            : "neutro"}
        </div>
      </div>

      <div className="op-kpi-card">
        <div className="op-kpi-label">
          <span>Liderança Tech</span>
          <span className="op-muted">NDX − SPX</span>
        </div>
        <div className={`op-kpi-value ${leadCls}`}>
          {kpis.tech_leadership_pp >= 0
            ? `+${kpis.tech_leadership_pp.toFixed(2)}`
            : kpis.tech_leadership_pp.toFixed(2)}{" "}
          p.p.
        </div>
        <div className="op-kpi-sub">
          {kpis.tech_leadership_15m_pp != null && kpis.tech_leadership_5m_pp != null
            ? `15m ${kpis.tech_leadership_15m_pp >= 0 ? "+" : ""}${kpis.tech_leadership_15m_pp.toFixed(2)} · 5m ${kpis.tech_leadership_5m_pp >= 0 ? "+" : ""}${kpis.tech_leadership_5m_pp.toFixed(2)} · VIX ${kpis.vix_last != null ? kpis.vix_last.toFixed(2) : "—"}${kpis.vix_day_pct != null ? ` (${kpis.vix_day_pct >= 0 ? "+" : ""}${kpis.vix_day_pct.toFixed(1)}%)` : ""}`
            : leadDesc}
        </div>
      </div>
    </div>
  );
}
