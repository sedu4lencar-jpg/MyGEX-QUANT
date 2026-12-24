import type { DashboardState } from "../../api/dashboardTypes";

interface Props {
  state: DashboardState;
}

export default function RiskSectorsMegacaps({ state }: Props) {
  const { roro } = state.kpis;
  const { sectors, total_pts_nq, megacaps } = state.breadth;
  // Map score [-10, 10] to angle [-90, 90]
  const angle = Math.max(-90, Math.min(90, (roro.score / 10) * 90));
  const negBeta = state.synthetic_macro?.negative_beta_assets ?? [];

  return (
    <div className="op-card">
      <div className="op-card-header">
        <span className="op-drag-handle">⋮⋮ Risk-On/Off · Setores · Megacaps</span>
        <span className="op-muted">Cobertura NDX: {state.breadth.coverage_weight_pct.toFixed(1)}%</span>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "1.1fr 1.2fr 0.9fr", gap: 12, flex: 1, overflow: "hidden" }}>
        {/* Col 1: Semicircular Gauge + Contribution Matrix */}
        <div style={{ background: "#0d121b", borderRadius: 6, padding: 8, display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
            <svg viewBox="0 0 160 92" style={{ width: 150, height: 82 }}>
              <path d="M 15 80 A 65 65 0 0 1 145 80" fill="none" stroke="#1f293a" strokeWidth="12" strokeLinecap="round" />
              <path d="M 15 80 A 65 65 0 0 1 55 21" fill="none" stroke="#ef4444" strokeWidth="10" strokeLinecap="round" />
              <path d="M 105 21 A 65 65 0 0 1 145 80" fill="none" stroke="#22c55e" strokeWidth="10" strokeLinecap="round" />
              <g transform={`translate(80, 80) rotate(${angle})`}>
                <line x1="0" y1="0" x2="0" y2="-52" stroke="#f8fafc" strokeWidth="2.5" strokeLinecap="round" />
                <circle cx="0" cy="0" r="4.5" fill="#3b82f6" />
              </g>
              <text x="80" y="74" textAnchor="middle" fill="#e6edf3" fontSize="13" fontWeight="700" fontFamily="JetBrains Mono">
                {roro.score >= 0 ? `+${roro.score}` : roro.score} ({roro.regime})
              </text>
            </svg>
          </div>
          <div style={{ fontSize: 10, display: "grid", gridTemplateColumns: "repeat(5, 1fr)", gap: 4, textAlign: "center" }}>
            {roro.contributions.map((c) => (
              <div key={c.asset} style={{ background: "#121722", padding: "3px 2px", borderRadius: 4 }}>
                <div className="op-muted">{c.asset}</div>
                <div className={c.contribution >= 0 ? "op-pos" : "op-neg"} style={{ fontWeight: 700 }}>
                  {c.contribution >= 0 ? `+${c.contribution}` : c.contribution}
                </div>
              </div>
            ))}
          </div>
          {negBeta.length > 0 && (
            <div style={{ fontSize: 10, marginTop: 4 }} className="op-muted">
              Hedge β&lt;0: <span className="op-warn">{negBeta.join(", ")}</span>
            </div>
          )}
        </div>

        {/* Col 2: Setores do Nasdaq */}
        <div style={{ background: "#0d121b", borderRadius: 6, padding: 8, overflowY: "auto" }}>
          <table className="op-table">
            <thead>
              <tr>
                <th>Setor</th>
                <th>DIA</th>
                <th>15M</th>
                <th>PTS NQ</th>
              </tr>
            </thead>
            <tbody>
              {sectors.map((s) => (
                <tr key={s.sector}>
                  <td>{s.sector}</td>
                  <td className={s.day_pct >= 0 ? "op-pos" : "op-neg"}>
                    {s.day_pct >= 0 ? `+${s.day_pct.toFixed(2)}%` : `${s.day_pct.toFixed(2)}%`}
                  </td>
                  <td className={s.m15_pct >= 0 ? "op-pos" : "op-neg"}>
                    {s.m15_pct >= 0 ? `+${s.m15_pct.toFixed(2)}%` : `${s.m15_pct.toFixed(2)}%`}
                  </td>
                  <td className={s.pts_nq >= 0 ? "op-pos" : "op-neg"}>
                    {s.pts_nq >= 0 ? `+${s.pts_nq.toFixed(1)}` : s.pts_nq.toFixed(1)}
                  </td>
                </tr>
              ))}
              <tr style={{ fontWeight: 700, borderTop: "1px solid #2b384e" }}>
                <td>TOTAL</td>
                <td colSpan={2} className="op-muted">Contribuição</td>
                <td className={total_pts_nq >= 0 ? "op-pos" : "op-neg"}>
                  {total_pts_nq >= 0 ? `+${total_pts_nq.toFixed(1)}` : total_pts_nq.toFixed(1)}
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* Col 3: Megacaps */}
        <div style={{ background: "#0d121b", borderRadius: 6, padding: 8, display: "flex", flexDirection: "column", gap: 6 }}>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, fontWeight: 700 }}>
            <span>Megacaps</span>
            <span>
              <span className="op-pos">{megacaps.up}↑</span> <span className="op-neg">{megacaps.down}↓</span>
            </span>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 5 }}>
            {megacaps.items.map((m) => (
              <div
                key={m.ticker}
                style={{
                  background: m.change_pct >= 0 ? "rgba(34,197,94,0.12)" : "rgba(239,68,68,0.12)",
                  border: `1px solid ${m.change_pct >= 0 ? "rgba(34,197,94,0.3)" : "rgba(239,68,68,0.3)"}`,
                  borderRadius: 5,
                  padding: "4px 6px",
                  display: "flex",
                  justifyContent: "space-between",
                  fontSize: 11,
                  fontFamily: "JetBrains Mono",
                }}
              >
                <span style={{ fontWeight: 700 }}>{m.ticker}</span>
                <span className={m.change_pct >= 0 ? "op-pos" : "op-neg"}>
                  {m.change_pct >= 0 ? `+${m.change_pct.toFixed(2)}%` : `${m.change_pct.toFixed(2)}%`}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
