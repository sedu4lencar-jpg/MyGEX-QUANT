import type { DashboardState } from "../../api/dashboardTypes";

interface Props {
  state: DashboardState;
}

const SECTOR_COLORS: Record<string, string> = {
  Semis: "#38bdf8",
  Tecnologia: "#3b82f6",
  "Comunicação": "#a855f7",
  "Cons. discricionário": "#f59e0b",
  "Cons. básico": "#14b8a6",
};

export default function RiskSectorsMegacaps({ state }: Props) {
  const { roro } = state.kpis;
  const { sectors, total_pts_nq, megacaps } = state.breadth;
  const angle = Math.max(-90, Math.min(90, (roro.score / 10) * 90));
  const totalM15Pts = sectors.reduce((acc, s) => acc + (s.m15_pct / 100) * state.kpis.spot * (s.weight_pct / 100), 0);

  return (
    <div className="op-card">
      <div className="op-card-header">
        <span className="op-drag-handle">
          <span className="op-drag-dots">⋮⋮</span> RISCO, SETORES E MEGACAPS
        </span>
        <span className="op-muted">Cobertura NDX: {state.breadth.coverage_weight_pct.toFixed(1)}%</span>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "1.1fr 1.2fr 1fr", gap: 8, flex: 1, overflow: "auto" }}>
        {/* Col 1: Gauge + 5-asset table side by side */}
        <div style={{ background: "#0a0f19", border: "1px solid #182131", borderRadius: 6, padding: 8, display: "flex", gap: 8, alignItems: "center", minWidth: 0 }}>
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", minWidth: 96 }}>
            <svg viewBox="0 0 140 84" style={{ width: 96, height: 60 }}>
              <path d="M 14 72 A 56 56 0 0 1 126 72" fill="none" stroke="#1e293b" strokeWidth="10" strokeLinecap="round" />
              <path d="M 14 72 A 56 56 0 0 1 50 20" fill="none" stroke="#ef4444" strokeWidth="8" strokeLinecap="round" />
              <path d="M 90 20 A 56 56 0 0 1 126 72" fill="none" stroke="#22c55e" strokeWidth="8" strokeLinecap="round" />
              <g transform={`translate(70, 72) rotate(${angle})`}>
                <line x1="0" y1="0" x2="0" y2="-44" stroke="#f8fafc" strokeWidth="2" strokeLinecap="round" />
                <circle cx="0" cy="0" r="3.5" fill="#3b82f6" />
              </g>
            </svg>
            <div style={{ fontSize: 11, fontWeight: 700, fontFamily: "JetBrains Mono" }}>
              {roro.score >= 0 ? `+${roro.score}` : roro.score} {roro.regime}
            </div>
          </div>

          <div style={{ overflowX: "auto", flex: 1, minWidth: 0 }}>
            <table className="op-table" style={{ fontSize: 10 }}>
              <thead>
                <tr>
                  <th>Ativo</th>
                  <th>15m</th>
                  <th>D1</th>
                  <th>Pts</th>
                </tr>
              </thead>
              <tbody>
                {roro.contributions.map((c) => (
                  <tr key={c.asset}>
                    <td style={{ whiteSpace: "nowrap" }}>{c.label}</td>
                    <td className={c.z_15m >= 0 ? "op-pos" : "op-neg"}>{c.z_15m.toFixed(2)}σ</td>
                    <td className={c.z_d1 >= 0 ? "op-pos" : "op-neg"}>{c.z_d1.toFixed(2)}σ</td>
                    <td className={c.contribution >= 0 ? "op-pos" : "op-neg"} style={{ fontWeight: 700 }}>
                      {c.contribution >= 0 ? `+${c.contribution}` : c.contribution}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Col 2: Setores do Nasdaq */}
        <div style={{ background: "#0a0f19", border: "1px solid #182131", borderRadius: 6, padding: 8, display: "flex", flexDirection: "column", justifyContent: "space-between", overflowX: "auto", minWidth: 0 }}>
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
                  <td style={{ whiteSpace: "nowrap" }}>
                    <span style={{ color: SECTOR_COLORS[s.sector] ?? "#94a3b8", marginRight: 5 }}>●</span>
                    {s.sector}
                  </td>
                  <td className={s.day_pct >= 0 ? "op-pos" : "op-neg"}>
                    {s.day_pct >= 0 ? `+${s.day_pct.toFixed(2)}%` : `${s.day_pct.toFixed(2)}%`}
                  </td>
                  <td className={s.m15_pct >= 0 ? "op-pos" : "op-neg"}>
                    {s.m15_pct >= 0 ? `+${s.m15_pct.toFixed(2)}%` : `${s.m15_pct.toFixed(2)}%`}
                  </td>
                  <td className={s.pts_nq >= 0 ? "op-pos" : "op-neg"}>
                    {s.pts_nq >= 0 ? `+${s.pts_nq.toFixed(0)}` : s.pts_nq.toFixed(0)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div style={{ fontSize: 10, paddingTop: 4, borderTop: "1px solid #182131", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6 }} className="op-muted">
            <span>
              soma = <strong className={total_pts_nq >= 0 ? "op-pos" : "op-neg"}>{total_pts_nq >= 0 ? `+${total_pts_nq.toFixed(0)}` : total_pts_nq.toFixed(0)}</strong>
              {" · "}M15 = <strong className={totalM15Pts >= 0 ? "op-pos" : "op-neg"}>{totalM15Pts >= 0 ? `+${totalM15Pts.toFixed(0)}` : totalM15Pts.toFixed(0)}</strong>
            </span>
            {state.breadth.semis_filter && (
              <span
                className={`op-badge ${
                  state.breadth.semis_filter.status === "Permissão Upside"
                    ? "ok"
                    : state.breadth.semis_filter.status === "Pressão Baixista"
                    ? "on"
                    : "warn"
                }`}
              >
                Semis: {state.breadth.semis_filter.status}
              </span>
            )}
          </div>
        </div>

        {/* Col 3: Megacaps */}
        <div style={{ background: "#0a0f19", border: "1px solid #182131", borderRadius: 6, padding: 8, display: "flex", flexDirection: "column", gap: 6, minWidth: 0 }}>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 10.5, fontWeight: 700 }}>
            <span>Megacaps</span>
            <span>
              <span className="op-pos">{megacaps.up}↑</span> <span className="op-neg">{megacaps.down}↓</span>
            </span>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "4px 12px" }}>
            {megacaps.items.map((m) => (
              <div
                key={m.ticker}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  gap: 6,
                  fontSize: 10.5,
                  fontFamily: "JetBrains Mono",
                  padding: "3px 0",
                  borderBottom: "1px solid #141c2b",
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
