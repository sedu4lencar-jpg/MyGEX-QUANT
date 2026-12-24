import { useState } from "react";
import type { DashboardState, WhatIfResponse } from "../../api/dashboardTypes";

interface Props {
  state: DashboardState;
  whatIf: WhatIfResponse | null;
}

type StrikeMetric = "net_gex" | "net_dex" | "net_cex" | "delta_vol";

const fmtCompact = (v: number) => {
  const abs = Math.abs(v);
  if (abs >= 1e9) return `${(v / 1e9).toFixed(1)}B`;
  if (abs >= 1e6) return `${(v / 1e6).toFixed(1)}M`;
  if (abs >= 1e3) return `${(v / 1e3).toFixed(0)}K`;
  return v.toFixed(0);
};

export default function DashboardFooter({ state, whatIf }: Props) {
  const [metric, setMetric] = useState<StrikeMetric>("net_gex");
  const bars = state.gex_by_strike;
  const valOf = (b: DashboardState["gex_by_strike"][number]) => Number(b[metric] ?? 0);
  const maxAbs = Math.max(...bars.map((b) => Math.abs(valOf(b))), 1);

  return (
    <div className="op-card">
      <div className="op-card-header">
        <span className="op-drag-handle">
          <span className="op-drag-dots">⋮⋮</span> GEX por strike ±5% · What-If · Direção macro
        </span>
        <span className="op-badge ok">AO VIVO</span>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "1.1fr 1fr 1.1fr", gap: 12, flex: 1, overflow: "auto" }}>
        {/* 1. GEX / DHR / Time Pressure / Flow por strike +-5% */}
        <div style={{ background: "#0d121b", borderRadius: 6, padding: 8, overflowY: "auto" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
            <span style={{ fontSize: 10, fontWeight: 700, color: "#8b9bb4" }}>EXPOSIÇÃO POR STRIKE (±5%)</span>
            <div style={{ display: "flex", gap: 3 }}>
              {(
                [
                  ["net_gex", "GEX"],
                  ["net_dex", "DHR"],
                  ["net_cex", "TIME"],
                  ["delta_vol", "FLOW"],
                ] as const
              ).map(([k, lbl]) => (
                <button
                  key={k}
                  type="button"
                  className={`op-pill ${metric === k ? "active" : ""}`}
                  style={{ fontSize: 9, padding: "1px 6px" }}
                  onClick={() => setMetric(k)}
                >
                  {lbl}
                </button>
              ))}
            </div>
          </div>
          {bars.map((b) => {
            const v = valOf(b);
            const pct = Math.min(100, (Math.abs(v) / maxAbs) * 100);
            const pos = v >= 0;
            const highDhp = (b.dhp ?? 0) >= 0.7;
            const tip = `Strike ${b.strike.toFixed(0)} | GEX: ${fmtCompact(b.net_gex)} | DHR: ${fmtCompact(b.net_dex ?? 0)} (DHP ${(b.dhp ?? 0).toFixed(2)}) | Time Pressure: ${fmtCompact(b.net_cex ?? 0)} | Inst. Flow: ${b.delta_vol}`;
            return (
              <div
                key={b.strike}
                title={tip}
                style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 10, fontFamily: "JetBrains Mono", marginBottom: 2 }}
              >
                <span style={{ width: 52, textAlign: "right", color: highDhp ? "#fbbf24" : undefined }}>
                  {highDhp ? "● " : ""}
                  {b.strike.toFixed(0)}
                </span>
                <div style={{ flex: 1, height: 7, background: "#161d2b", borderRadius: 2 }}>
                  <div style={{ width: `${pct}%`, height: "100%", background: pos ? "#22c55e" : "#ef4444", borderRadius: 2 }} />
                </div>
                <span style={{ width: 56, textAlign: "right" }} className={pos ? "op-pos" : "op-neg"}>
                  {metric === "delta_vol" ? v.toFixed(0) : fmtCompact(v)}
                </span>
              </div>
            );
          })}
        </div>

        {/* 2. Matriz What-If */}
        <div style={{ background: "#0d121b", borderRadius: 6, padding: 8, overflowY: "auto" }}>
          <div style={{ fontSize: 10, fontWeight: 700, color: "#8b9bb4", marginBottom: 6 }}>WHAT-IF NET GEX (PREÇO × IV)</div>
          {whatIf ? (
            <table className="op-table">
              <thead>
                <tr>
                  <th>Δ Spot</th>
                  {whatIf.iv_shocks_pts.map((iv) => (
                    <th key={iv}>IV {iv >= 0 ? `+${iv}` : iv}pp</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {whatIf.matrix.map((row, rIdx) => (
                  <tr key={rIdx}>
                    <td>{row[0].spot_shock_pct >= 0 ? `+${row[0].spot_shock_pct}%` : `${row[0].spot_shock_pct}%`}</td>
                    {row.map((cell, cIdx) => (
                      <td key={cIdx} className={cell.net_gex >= 0 ? "op-pos" : "op-neg"}>
                        {fmtCompact(cell.net_gex)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <div className="op-muted" style={{ fontSize: 11 }}>Carregando What-If...</div>
          )}
        </div>

        {/* 3. Direção Macro */}
        <div style={{ background: "#0d121b", borderRadius: 6, padding: 8, overflowY: "auto" }}>
          <div style={{ fontSize: 10, fontWeight: 700, color: "#8b9bb4", marginBottom: 6 }}>DIREÇÃO MACRO</div>
          <table className="op-table">
            <thead>
              <tr>
                <th>Ativo</th>
                <th>Último</th>
                <th>1M</th>
                <th>5M</th>
                <th>15M</th>
                <th>D1</th>
                <th>β SPX</th>
              </tr>
            </thead>
            <tbody>
              {state.macro_direction.map((m) => (
                <tr key={m.asset}>
                  <td>
                    {m.asset} <span className="op-muted" style={{ fontSize: 9 }}>({m.proxy})</span>
                  </td>
                  <td>{m.last.toFixed(2)}</td>
                  <td className={m.m1_pct >= 0 ? "op-pos" : "op-neg"}>{m.m1_pct.toFixed(2)}%</td>
                  <td className={m.m5_pct >= 0 ? "op-pos" : "op-neg"}>{m.m5_pct.toFixed(2)}%</td>
                  <td className={m.m15_pct >= 0 ? "op-pos" : "op-neg"}>{m.m15_pct.toFixed(2)}%</td>
                  <td className={m.d1_pct >= 0 ? "op-pos" : "op-neg"}>{m.d1_pct.toFixed(2)}%</td>
                  <td className={m.is_negative_beta ? "op-warn" : "op-muted"}>
                    {(m.beta_spx ?? 0).toFixed(2)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
