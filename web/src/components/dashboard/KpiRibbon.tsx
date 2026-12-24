import type { DashboardState } from "../../api/dashboardTypes";

interface Props {
  state: DashboardState;
  unit: "NDX" | "NQ";
  onToggleUnit: () => void;
}

const fmtNum = (v: number | null | undefined, d = 2) =>
  v == null ? "—" : v.toLocaleString("pt-BR", { minimumFractionDigits: d, maximumFractionDigits: d });

const fmtCompact = (v: number) => {
  const abs = Math.abs(v);
  if (abs >= 1e9) return `${(v / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${(v / 1e6).toFixed(2)}M`;
  if (abs >= 1e3) return `${(v / 1e3).toFixed(1)}K`;
  return v.toFixed(0);
};

export default function KpiRibbon({ state, unit, onToggleUnit }: Props) {
  const { kpis } = state;
  const isPosGamma = kpis.regime === "+GAMMA";
  const roroCls =
    kpis.roro.regime === "Risk-on" ? "op-pos" : kpis.roro.regime === "Risk-off" ? "op-neg" : "op-warn";
  const leadCls = kpis.tech_leadership_pp >= 0 ? "op-pos" : "op-neg";

  return (
    <div className="op-kpi-ribbon">
      <div className="op-kpi-card">
        <div className="op-kpi-label">
          <span>Preço / VWAP</span>
          <button type="button" className="op-pill active" onClick={onToggleUnit}>
            {state.ticker === "NDX" ? unit : state.ticker}
          </button>
        </div>
        <div className="op-kpi-value">{fmtNum(kpis.spot, 2)}</div>
        <div className="op-kpi-sub">
          VWAP {fmtNum(kpis.vwap, 2)} ·{" "}
          <span className={kpis.spot >= kpis.vwap ? "op-pos" : "op-neg"}>
            {kpis.spot >= kpis.vwap ? "▲" : "▼"} {fmtNum(kpis.spot - kpis.vwap, 2)}
          </span>
        </div>
      </div>

      <div className="op-kpi-card">
        <div className="op-kpi-label">
          <span>Regime Gamma</span>
          <span className={`op-badge ${isPosGamma ? "ok" : "on"}`}>{kpis.regime}</span>
        </div>
        <div className={`op-kpi-value ${isPosGamma ? "op-pos" : "op-neg"}`}>
          ${fmtCompact(kpis.net_gex)}
        </div>
        <div className="op-kpi-sub">
          VEX ${fmtCompact(kpis.net_vex)} · CEX ${fmtCompact(kpis.net_cex)}
        </div>
      </div>

      <div className="op-kpi-card">
        <div className="op-kpi-label">
          <span>Distância ao Flip</span>
          <span className="op-muted">ao vivo vs pub.</span>
        </div>
        <div className={`op-kpi-value ${(kpis.flip_dist_live ?? 0) >= 0 ? "op-pos" : "op-neg"}`}>
          {kpis.flip_dist_live != null ? `${kpis.flip_dist_live >= 0 ? "+" : ""}${fmtNum(kpis.flip_dist_live, 1)} pts` : "—"}
        </div>
        <div className="op-kpi-sub">
          Pub.: {kpis.flip_dist_pub != null ? `${kpis.flip_dist_pub >= 0 ? "+" : ""}${fmtNum(kpis.flip_dist_pub, 1)} pts` : "—"}
        </div>
      </div>

      <div className="op-kpi-card">
        <div className="op-kpi-label">
          <span>Viés Macro</span>
          <span className="op-muted">1m / 5m / 15m</span>
        </div>
        <div className={`op-kpi-value ${roroCls}`}>{kpis.macro_bias.m15}</div>
        <div className="op-kpi-sub">
          1m: {kpis.macro_bias.m1} · 5m: {kpis.macro_bias.m5}
        </div>
      </div>

      <div className="op-kpi-card">
        <div className="op-kpi-label">
          <span>Risk-on / Risk-off</span>
          <span className={`op-badge ${kpis.roro.score >= 2 ? "ok" : kpis.roro.score <= -2 ? "on" : "warn"}`}>
            {kpis.roro.regime}
          </span>
        </div>
        <div className={`op-kpi-value ${roroCls}`}>
          {kpis.roro.score >= 0 ? `+${kpis.roro.score}` : kpis.roro.score} / 10
        </div>
        <div className="op-kpi-sub">
          Compósito β: {state.synthetic_macro?.synthetic_composite_z ?? 0}σ
        </div>
      </div>

      <div className="op-kpi-card">
        <div className="op-kpi-label">
          <span>Liderança Tech</span>
          <span className="op-muted">NDX − SPX</span>
        </div>
        <div className={`op-kpi-value ${leadCls}`}>
          {kpis.tech_leadership_pp >= 0 ? `+${kpis.tech_leadership_pp.toFixed(2)}` : kpis.tech_leadership_pp.toFixed(2)} p.p.
        </div>
        <div className="op-kpi-sub">
          {state.secondary_conversion
            ? `${state.secondary_conversion.label}: ${fmtNum(state.secondary_conversion.equiv_price, 2)}`
            : `Stream: ${state.stream.mode.toUpperCase()}`}
        </div>
      </div>
    </div>
  );
}
