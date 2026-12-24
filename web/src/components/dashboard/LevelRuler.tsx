import { useState } from "react";
import type { DashboardState } from "../../api/dashboardTypes";
import { api } from "../../api/client";

interface Props {
  state: DashboardState;
}

export default function LevelRuler({ state }: Props) {
  const [copied, setCopied] = useState(false);
  const { levels, kpis, day_map } = state;
  const sigDay = Math.max(day_map.sigma_day, 1);

  const items = [
    { label: "Call wall +14d", price: levels.cw_14d, color: "#16a34a" },
    { label: "Call wall 0DTE", price: levels.cw_0dte, color: "#22c55e" },
    { label: "G+", price: levels.g_plus, color: "#38bdf8" },
    { label: "Max pain 0DTE", price: levels.max_pain, color: "#a855f7" },
    { label: "Flip pub.", price: levels.gamma_flip, color: "#f59e0b" },
    { label: "SPOT", price: kpis.spot, color: "#3b82f6", isSpot: true },
    { label: "Put wall 0DTE", price: levels.pw_0dte, color: "#ef4444" },
    { label: "Put wall 14d", price: levels.pw_14d, color: "#dc2626" },
    { label: "G-", price: levels.g_minus, color: "#f97316" },
  ]
    .filter((x) => x.price != null)
    .sort((a, b) => (b.price ?? 0) - (a.price ?? 0));

  const handleCopyTv = async () => {
    try {
      const res = await api.dashboardExportTv(state.ticker, state.unit);
      await navigator.clipboard.writeText(res.export_string);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 3000);
    } catch {
      /* clipboard blocked */
    }
  };

  return (
    <div className="op-card">
      <div className="op-card-header">
        <span className="op-drag-handle">
          <span className="op-drag-dots">⋮⋮</span> Régua de níveis
        </span>
        <span className={`op-badge ${kpis.regime === "+GAMMA" ? "ok" : "on"}`}>{kpis.regime}</span>
      </div>

      <div style={{ flex: 1, overflowY: "auto", background: "#0a0f19", borderRadius: 6, padding: "6px 8px" }}>
        {items.map((it) => {
          const px = it.price ?? 0;
          const diff = px - kpis.spot;
          const z = diff / sigDay;
          if (it.isSpot) {
            return (
              <div
                key={it.label}
                style={{
                  display: "flex",
                  justifyContent: "center",
                  margin: "4px 0",
                }}
              >
                <span
                  style={{
                    background: "#e2e8f0",
                    color: "#0f172a",
                    fontFamily: "JetBrains Mono",
                    fontWeight: 700,
                    fontSize: 11,
                    padding: "2px 10px",
                    borderRadius: 4,
                  }}
                >
                  {px.toFixed(2)}
                </span>
              </div>
            );
          }
          return (
            <div key={it.label} className="op-ruler-row">
              <div style={{ textAlign: "right", color: it.color, fontWeight: 600 }}>{it.label}</div>
              <div className="op-ruler-axis">
                <div className="op-ruler-tick" style={{ background: it.color }} />
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 6 }}>
                <span>{px.toFixed(2)}</span>
                <span className="op-muted" style={{ fontSize: 9.5 }}>
                  {diff >= 0 ? `+${diff.toFixed(0)}` : diff.toFixed(0)} · {z >= 0 ? `+${z.toFixed(1)}σ` : `${z.toFixed(1)}σ`}
                </span>
              </div>
            </div>
          );
        })}
      </div>

      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 8, fontSize: 10 }}>
        <div>
          <div className="op-muted">REFERÊNCIA</div>
          <div style={{ fontFamily: "JetBrains Mono" }}>
            {state.ticker === "SPY" || state.ticker === "SPX"
              ? `SPY ${(levels.spy_spot ?? kpis.spot).toFixed(2)} · SPX ${(levels.spx_spot ?? kpis.spot).toFixed(2)}`
              : `QQQ ${levels.qqq_spot.toFixed(2)} · NDX ${(levels.ndx_spot ?? kpis.spot).toFixed(2)}`}
          </div>
        </div>
        <div>
          <div className="op-muted">{state.ticker === "SPY" || state.ticker === "SPX" ? "RAZÃO S&P500/CADEIA" : "RAZÃO NAS100/CADEIA"}</div>
          <div style={{ fontFamily: "JetBrains Mono" }}>{levels.ratio_nq_chain.toFixed(4)}</div>
        </div>
        <button type="button" className={`op-btn ${copied ? "active" : "primary"}`} onClick={handleCopyTv}>
          {copied ? "Copiado!" : "Copiar p/ TradingView"}
        </button>
      </div>
    </div>
  );
}
