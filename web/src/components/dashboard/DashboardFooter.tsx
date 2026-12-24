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
  const spot = state.kpis.spot;
  const flip = state.levels.gamma_flip;
  const sessions = state.sessions ?? [];
  const readings = state.macro_readings ?? [];

  const svgW = 540;
  const svgH = 148;
  const midY = svgH / 2;
  const barW = bars.length ? Math.max(3, (svgW - 16) / bars.length - 1.5) : 6;
  const findNearestIdx = (px: number | null) => {
    if (px == null || !bars.length) return -1;
    let best = 0;
    let bestD = Infinity;
    bars.forEach((b, i) => {
      const d = Math.abs(b.strike - px);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    });
    return best;
  };
  const spotIdx = findNearestIdx(spot);
  const flipIdx = findNearestIdx(flip);
  const xOfIdx = (i: number) => 8 + (i + 0.5) * ((svgW - 16) / Math.max(bars.length, 1));

  return (
    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
      {/* Left column: Vertical GEX by strike + Sessões */}
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <div className="op-card">
          <div className="op-card-header">
            <span className="op-drag-handle">
              <span className="op-drag-dots">⋮⋮</span> GEX por strike{" "}
              <span className="op-muted" style={{ fontWeight: 400, textTransform: "none" }}>
                ±5% do preço
              </span>
            </span>
            <span style={{ fontSize: 10 }} className="op-muted">
              <span style={{ color: "#3b82f6" }}>■ +GEX</span> · <span style={{ color: "#f59e0b" }}>■ -GEX</span>
            </span>
          </div>
          <svg viewBox={`0 0 ${svgW} ${svgH}`} style={{ width: "100%", height: 148 }}>
            <line x1="8" y1={midY} x2={svgW - 8} y2={midY} stroke="#1f2937" strokeWidth="1" />
            {bars.map((b, i) => {
              const x = 8 + i * ((svgW - 16) / Math.max(bars.length, 1));
              const h = Math.max(2, (Math.abs(b.net_gex) / maxAbs) * (midY - 18));
              const pos = b.net_gex >= 0;
              return (
                <rect
                  key={b.strike}
                  x={x}
                  y={pos ? midY - h : midY}
                  width={barW}
                  height={h}
                  fill={pos ? "#3b82f6" : "#f59e0b"}
                  rx="1"
                >
                  <title>{`${b.strike.toFixed(0)}: ${fmtCompact(b.net_gex)}`}</title>
                </rect>
              );
            })}
            {flipIdx >= 0 && (
              <g>
                <line x1={xOfIdx(flipIdx)} y1="12" x2={xOfIdx(flipIdx)} y2={svgH - 14} stroke="#eab308" strokeDasharray="3,3" strokeWidth="1" />
                <text x={xOfIdx(flipIdx) - 3} y="12" textAnchor="end" fill="#eab308" fontSize="8.5" fontFamily="JetBrains Mono">flip</text>
              </g>
            )}
            {spotIdx >= 0 && (
              <g>
                <line x1={xOfIdx(spotIdx)} y1="12" x2={xOfIdx(spotIdx)} y2={svgH - 14} stroke="#e2e8f0" strokeWidth="1.2" />
                <text x={xOfIdx(spotIdx) + 3} y="12" textAnchor="start" fill="#e2e8f0" fontSize="8.5" fontFamily="JetBrains Mono">preço</text>
              </g>
            )}
            {bars.length > 0 && (
              <>
                <text x="10" y={svgH - 2} fill="#64748b" fontSize="8.5" fontFamily="JetBrains Mono">{bars[0].strike.toFixed(0)}</text>
                <text x={svgW / 2} y={svgH - 2} textAnchor="middle" fill="#64748b" fontSize="8.5" fontFamily="JetBrains Mono">{bars[Math.floor(bars.length / 2)].strike.toFixed(0)}</text>
                <text x={svgW - 10} y={svgH - 2} textAnchor="end" fill="#64748b" fontSize="8.5" fontFamily="JetBrains Mono">{bars[bars.length - 1].strike.toFixed(0)}</text>
              </>
            )}
          </svg>
        </div>

        <div className="op-card">
          <div className="op-card-header">
            <span className="op-drag-handle">
              <span className="op-drag-dots">⋮⋮</span> Sessões{" "}
              <span className="op-muted" style={{ fontWeight: 400, textTransform: "none" }}>
                range por range · horário de Brasília
              </span>
            </span>
          </div>
          <table className="op-table">
            <thead>
              <tr>
                <th>Sessão</th>
                <th>Horário</th>
                <th>Máx</th>
                <th>Mín</th>
                <th>Range</th>
                <th>Preço</th>
              </tr>
            </thead>
            <tbody>
              {sessions.map((s) => (
                <tr key={s.name}>
                  <td>{s.name}</td>
                  <td className="op-muted">{s.hours}</td>
                  <td>{s.high ? s.high.toFixed(2) : "—"}</td>
                  <td>{s.low ? s.low.toFixed(2) : "—"}</td>
                  <td>{s.range ? s.range.toFixed(2) : "—"}</td>
                  <td style={{ color: s.status === "dentro" ? "#38bdf8" : s.status === "acima" ? "#22c55e" : "#ef4444" }}>{s.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Right column: Direção macro + Leitura 1M/5M/15M */}
      <div className="op-card" style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", gap: 10 }}>
        <div>
          <div className="op-card-header">
            <span className="op-drag-handle">
              <span className="op-drag-dots">⋮⋮</span> Direção macro{" "}
              <span className="op-muted" style={{ fontWeight: 400, textTransform: "none" }}>
                DXY e juros americanos
              </span>
            </span>
            <span className="op-badge ok">AO VIVO</span>
          </div>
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

        {readings.length > 0 && (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 8 }}>
            {readings.map((r) => (
              <div key={r.horizon} style={{ background: "#0a0f19", border: "1px solid #182131", borderRadius: 6, padding: 8 }}>
                <div className="op-muted" style={{ fontSize: 9, fontWeight: 700 }}>LEITURA {r.horizon}</div>
                <div style={{ fontSize: 12, fontWeight: 700, marginTop: 2, color: r.regime === "Risk-on" ? "#22c55e" : r.regime === "Risk-off" ? "#ef4444" : "#e2e8f0" }}>
                  {r.regime}
                </div>
                <div className="op-muted" style={{ fontSize: 9.5, marginTop: 2 }}>{r.summary}</div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
