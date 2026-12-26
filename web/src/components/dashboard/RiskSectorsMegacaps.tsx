import { useState } from "react";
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
  const [focusSector, setFocusSector] = useState<string | null>(null);
  const [yScaleFactor, setYScaleFactor] = useState<number>(1);
  const { roro } = state.kpis;
  const { sectors, total_pts_nq, megacaps } = state.breadth;
  const angle = Math.max(-90, Math.min(90, (roro.score / 10) * 90));
  const totalM15Pts = sectors.reduce((acc, s) => acc + (s.m15_pct / 100) * state.kpis.spot * (s.weight_pct / 100), 0);
  const activeSector = sectors.find((s) => s.sector === focusSector) ?? null;

  return (
    <div className="op-card">
      <div className="op-card-header">
        <span className="op-drag-handle">
          <span className="op-drag-dots">⋮⋮</span> RISCO, SETORES E MEGACAPS{" "}
          <span className="op-muted" style={{ fontWeight: 400, textTransform: "none", fontSize: 10 }}>
            · valores e sinais médios das ações e índices que puxam no tape · % desde o fechamento anterior · só no pregão regular
          </span>
        </span>
        <div className="op-toolbar-group">
          <button type="button" className="op-pill" title="Zoom in escala setorial" onClick={() => setYScaleFactor((f) => Math.max(0.25, f * 0.7))}>+</button>
          <button type="button" className="op-pill" title="Zoom out escala setorial" onClick={() => setYScaleFactor((f) => Math.min(3, f * 1.4))}>−</button>
          {yScaleFactor !== 1 && (
            <button type="button" className="op-pill" title="Resetar" onClick={() => setYScaleFactor(1)}>↺</button>
          )}
        </div>
      </div>
      <div className="op-risk-grid">
        {/* Col 1: Gauge + 5-asset table side by side */}
        <div className="op-risk-gauge-row">
          <div
            style={{ display: "flex", flexDirection: "column", alignItems: "center", minWidth: 96 }}
            title={roro.absorption_ratio != null ? `β EWMA vs SPX · Absorption Ratio: ${Math.round(roro.absorption_ratio * 100)}%` : undefined}
          >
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

          <div style={{ overflow: "auto", flex: 1, minWidth: 0 }}>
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
                  <tr
                    key={c.asset}
                    title={
                      c.beta != null && c.corr != null
                        ? `${c.label} · β EWMA vs SPX: ${c.beta.toFixed(2)} · ρ: ${c.corr.toFixed(2)} · peso: ${(c.weight ?? 1).toFixed(2)}`
                        : c.label
                    }
                  >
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

        {/* Col 2: Setores do Nasdaq (interactive chart + table) */}
        <div style={{ background: "#0a0f19", border: "1px solid #182131", borderRadius: 6, padding: 8, display: "flex", flexDirection: "column", justifyContent: "space-between", overflow: "auto", minWidth: 0 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", fontSize: 10.5, fontWeight: 700, marginBottom: 4, gap: 6 }}>
            <span>
              Setores do Nasdaq{" "}
              <span className="op-muted" style={{ fontWeight: 400, fontSize: 9 }}>
                · pesos fixos (~76% NDX) · % desde o fechamento
                {state.breadth.equities_15m_real === false ? " · 15m aquecendo" : ""}
              </span>
            </span>
            <span className="op-muted" style={{ fontSize: 9, fontFamily: "JetBrains Mono", whiteSpace: "nowrap" }}>
              {activeSector ? `${activeSector.sector}: ${activeSector.day_pct >= 0 ? "+" : ""}${activeSector.day_pct.toFixed(2)}%` : `${state.breadth.coverage_weight_pct.toFixed(0)}% índice`}
            </span>
          </div>
          <div className="op-sectors-split">
            {(() => {
              const w = 155;
              const h = 98;
              const series = state.breadth.sector_series ?? [];
              const allVals = series.length >= 2
                ? series.flatMap((pt) => sectors.map((s) => pt.sectors[s.sector] ?? s.day_pct))
                : sectors.map((s) => s.day_pct);
              const maxAbs = Math.max(0.25, ...allVals.map((v) => Math.abs(v))) * yScaleFactor;
              const yOf = (v: number) => Math.max(6, Math.min(h - 6, h / 2 - (v / maxAbs) * (h / 2 - 10)));
              if (series.length < 2) {
                const rowH = Math.max(12, Math.floor((h - 14) / Math.max(sectors.length, 1)));
                return (
                  <svg viewBox={`0 0 ${w} ${h}`} style={{ width: "100%", height: 98, cursor: "crosshair" }}>
                    <line x1={w / 2} y1="4" x2={w / 2} y2={h - 4} stroke="#233044" strokeDasharray="3,3" />
                    <text x="4" y={h - 2} fill="#64748b" fontSize="7" fontFamily="JetBrains Mono">-{maxAbs.toFixed(1)}%</text>
                    <text x={w / 2} y={h - 2} textAnchor="middle" fill="#64748b" fontSize="7" fontFamily="JetBrains Mono">0%</text>
                    <text x={w - 4} y={h - 2} textAnchor="end" fill="#64748b" fontSize="7" fontFamily="JetBrains Mono">+{maxAbs.toFixed(1)}%</text>
                    {sectors.map((s, idx) => {
                      const col = SECTOR_COLORS[s.sector] ?? "#94a3b8";
                      const dimmed = focusSector && focusSector !== s.sector;
                      const cy = 8 + idx * rowH;
                      const bw = Math.min(w * 0.44, (Math.abs(s.day_pct) / maxAbs) * (w * 0.44));
                      const bx = s.day_pct >= 0 ? w / 2 : w / 2 - bw;
                      return (
                        <g
                          key={s.sector}
                          style={{ opacity: dimmed ? 0.25 : 1, cursor: "pointer" }}
                          onMouseEnter={() => setFocusSector(s.sector)}
                          onMouseLeave={() => setFocusSector(null)}
                        >
                          <rect x={bx} y={cy} width={Math.max(2, bw)} height={Math.max(6, rowH - 5)} rx="2" fill={col} />
                        </g>
                      );
                    })}
                  </svg>
                );
              }
              return (
                <svg viewBox={`0 0 ${w} ${h}`} style={{ width: "100%", height: 98, cursor: "crosshair" }}>
                  <line x1="0" y1={h / 2} x2={w} y2={h / 2} stroke="#233044" strokeDasharray="3,3" />
                  <text x="2" y="10" fill="#64748b" fontSize="7.5" fontFamily="JetBrains Mono">+{maxAbs.toFixed(1)}%</text>
                  <text x="2" y={h / 2 - 2} fill="#64748b" fontSize="7.5" fontFamily="JetBrains Mono">0%</text>
                  <text x="2" y={h - 3} fill="#64748b" fontSize="7.5" fontFamily="JetBrains Mono">-{maxAbs.toFixed(1)}%</text>
                  {sectors.map((s) => {
                    const col = SECTOR_COLORS[s.sector] ?? "#94a3b8";
                    const dimmed = focusSector && focusSector !== s.sector;
                    const pts = series
                      .map((pt, idx) => {
                        const x = (idx / Math.max(series.length - 1, 1)) * (w - 8) + 2;
                        const val = pt.sectors[s.sector] ?? s.day_pct;
                        return `${x.toFixed(1)},${yOf(val).toFixed(1)}`;
                      })
                      .join(" ");
                    return (
                      <g
                        key={s.sector}
                        style={{ opacity: dimmed ? 0.25 : 1, cursor: "pointer" }}
                        onMouseEnter={() => setFocusSector(s.sector)}
                        onMouseLeave={() => setFocusSector(null)}
                      >
                        <polyline fill="none" stroke={col} strokeWidth={focusSector === s.sector ? "2.4" : "1.5"} points={pts} />
                        <circle cx={w - 6} cy={yOf(s.day_pct)} r={focusSector === s.sector ? "3.2" : "2.2"} fill={col} />
                      </g>
                    );
                  })}
                </svg>
              );
            })()}
            <table className="op-table">
              <thead>
                <tr>
                  <th>Setor</th>
                  <th>DIA</th>
                  <th>15M</th>
                  <th style={{ whiteSpace: "nowrap" }}>= PTS NQ</th>
                </tr>
              </thead>
              <tbody>
                {sectors.map((s) => (
                  <tr
                    key={s.sector}
                    onMouseEnter={() => setFocusSector(s.sector)}
                    onMouseLeave={() => setFocusSector(null)}
                    style={{ background: focusSector === s.sector ? "#151f30" : undefined, cursor: "pointer" }}
                  >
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
          </div>
          <div style={{ fontSize: 10, paddingTop: 4, borderTop: "1px solid #182131" }} className="op-muted">
            soma dos 5 setores = <strong className={total_pts_nq >= 0 ? "op-pos" : "op-neg"}>{total_pts_nq >= 0 ? `+${total_pts_nq.toFixed(0)}` : total_pts_nq.toFixed(0)} pts</strong>
            {" · "}M15 = <strong className={totalM15Pts >= 0 ? "op-pos" : "op-neg"}>{totalM15Pts >= 0 ? `+${totalM15Pts.toFixed(0)}` : totalM15Pts.toFixed(0)} pts</strong> desde o fechamento das ações
          </div>
        </div>

        {/* Col 3: Megacaps */}
        <div style={{ background: "#0a0f19", border: "1px solid #182131", borderRadius: 6, padding: 8, display: "flex", flexDirection: "column", gap: 6, minWidth: 0, overflow: "auto" }}>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 10.5, fontWeight: 700, gap: 6 }}>
            <span>Megacaps <span className="op-muted" style={{ fontWeight: 400, fontSize: 9 }}>· variação · só no pregão regular · % desde o fechamento</span></span>
            <span style={{ whiteSpace: "nowrap" }}>
              <span className="op-pos">{megacaps.up}↑</span> <span className="op-neg">{megacaps.down}↓</span>
            </span>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "4px 12px", overflowY: "auto" }}>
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
