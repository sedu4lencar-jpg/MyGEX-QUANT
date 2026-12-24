import { useState } from "react";
import type { DashboardState } from "../../api/dashboardTypes";
import { api } from "../../api/client";

interface Props {
  state: DashboardState;
}

export default function LevelRuler({ state }: Props) {
  const [copied, setCopied] = useState(false);
  const { levels, kpis } = state;

  const items = [
    { label: "CW 14d", price: levels.cw_14d, color: "#16a34a" },
    { label: "CW 0DTE", price: levels.cw_0dte, color: "#22c55e" },
    { label: "G+", price: levels.g_plus, color: "#38bdf8" },
    { label: "Gamma Flip", price: levels.gamma_flip, color: "#f59e0b" },
    { label: "SPOT", price: kpis.spot, color: "#3b82f6", isSpot: true },
    { label: "Max Pain", price: levels.max_pain, color: "#a855f7" },
    { label: "G-", price: levels.g_minus, color: "#f97316" },
    { label: "PW 0DTE", price: levels.pw_0dte, color: "#ef4444" },
    { label: "PW 14d", price: levels.pw_14d, color: "#dc2626" },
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
        <span className="op-drag-handle">⋮⋮ Régua de Níveis</span>
        <button type="button" className={`op-btn ${copied ? "active" : "primary"}`} onClick={handleCopyTv}>
          {copied ? "Copiado!" : "Copiar p/ TradingView"}
        </button>
      </div>

      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, marginBottom: 8 }} className="op-muted">
        <span>QQQ: {levels.qqq_spot.toFixed(2)} · NDX: {kpis.spot.toFixed(2)}</span>
        <span>NAS100/CADEIA: {levels.ratio_nq_chain.toFixed(2)}x</span>
      </div>

      <div style={{ flex: 1, overflowY: "auto" }}>
        {items.map((it) => (
          <div
            key={it.label}
            className={`op-ruler-item ${it.isSpot ? "spot" : ""}`}
            style={{ borderLeftColor: it.color }}
          >
            <span>{it.label}</span>
            <span>{it.price?.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
