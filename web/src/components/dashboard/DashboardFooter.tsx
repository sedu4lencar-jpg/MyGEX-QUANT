import type { DashboardState } from "../../api/dashboardTypes";

interface Props {
  state: DashboardState;
}

const fmtCompact = (v: number) => {
  const abs = Math.abs(v);
  if (abs >= 1e9) return `${(v / 1e9).toFixed(1)}B`;
  if (abs >= 1e6) return `${(v / 1e6).toFixed(1)}M`;
  if (abs >= 1e3) return `${(v / 1e3).toFixed(0)}K`;
  return v.toFixed(0);
};

export default function DashboardFooter({ state }: Props) {
  const bars = state.gex_by_strike;
  const maxAbs = Math.max(...bars.map((b) => Math.abs(b.net_gex)), 1);

  return (
    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, height: "100%" }}>
      {/* 1. GEX por strike */}
      <div className="op-card">
        <div className="op-card-header">
          <span className="op-drag-handle">
            <span className="op-drag-dots">⋮⋮</span> GEX por strike{" "}
            <span className="op-muted" style={{ fontWeight: 400, textTransform: "none" }}>
              ±5% do preço
            </span>
          </span>
          <span style={{ fontSize: 10 }} className="op-muted">
            <span className="op-pos">● +GEX</span> · <span className="op-neg">● -GEX</span>
          </span>
        </div>
        <div style={{ flex: 1, overflowY: "auto" }}>
          {bars.map((b) => {
            const pct = Math.min(100, (Math.abs(b.net_gex) / maxAbs) * 100);
            const pos = b.net_gex >= 0;
            return (
              <div
                key={b.strike}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 6,
                  fontSize: 10,
                  fontFamily: "JetBrains Mono",
                  marginBottom: 2,
                }}
              >
                <span style={{ width: 52, textAlign: "right" }}>{b.strike.toFixed(0)}</span>
                <div style={{ flex: 1, height: 7, background: "#161d2b", borderRadius: 2 }}>
                  <div
                    style={{
                      width: `${pct}%`,
                      height: "100%",
                      background: pos ? "#22c55e" : "#ef4444",
                      borderRadius: 2,
                    }}
                  />
                </div>
                <span style={{ width: 56, textAlign: "right" }} className={pos ? "op-pos" : "op-neg"}>
                  {fmtCompact(b.net_gex)}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* 2. Direção macro */}
      <div className="op-card">
        <div className="op-card-header">
          <span className="op-drag-handle">
            <span className="op-drag-dots">⋮⋮</span> Direção macro{" "}
            <span className="op-muted" style={{ fontWeight: 400, textTransform: "none" }}>
              DXY e juros americanos
            </span>
          </span>
          <span className="op-badge ok">AO VIVO</span>
        </div>
        <div style={{ flex: 1, overflowY: "auto" }}>
          <table className="op-table">
            <thead>
              <tr>
                <th>Ativo</th>
                <th>Último</th>
                <th>1M</th>
                <th>5M</th>
                <th>15M</th>
                <th>D1</th>
              </tr>
            </thead>
            <tbody>
              {state.macro_direction.map((m) => (
                <tr key={m.asset}>
                  <td>{m.asset}</td>
                  <td>{m.last.toFixed(2)}</td>
                  <td className={m.m1_pct >= 0 ? "op-pos" : "op-neg"}>{m.m1_pct.toFixed(2)}%</td>
                  <td className={m.m5_pct >= 0 ? "op-pos" : "op-neg"}>{m.m5_pct.toFixed(2)}%</td>
                  <td className={m.m15_pct >= 0 ? "op-pos" : "op-neg"}>{m.m15_pct.toFixed(2)}%</td>
                  <td className={m.d1_pct >= 0 ? "op-pos" : "op-neg"}>{m.d1_pct.toFixed(2)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
