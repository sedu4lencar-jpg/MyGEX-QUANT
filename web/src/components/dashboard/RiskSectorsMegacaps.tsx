import { useState } from "react";
import type { DashboardState } from "../../api/dashboardTypes";

interface Props {
  state: DashboardState;
}

function RotationSpark({
  series,
  yScaleFactor,
}: {
  series: Array<{ ts: string; value: number }>;
  yScaleFactor: number;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const w = 190;
  const h = 76;

  if (series.length < 2) {
    return (
      <div className="op-muted" style={{ fontSize: 10, height: h, display: "flex", alignItems: "center" }}>
        Aguardando série intradiária...
      </div>
    );
  }

  const vals = series.map((p) => p.value);
  const minV = Math.min(0, ...vals);
  const maxV = Math.max(0, ...vals);
  const spanBase = Math.max(Math.abs(maxV - minV), 0.15);
  const pad = spanBase * 0.12 * yScaleFactor;
  const lo = minV - pad;
  const hi = maxV + pad;
  const span = Math.max(hi - lo, 0.1);

  const xOf = (idx: number) => 4 + (idx / Math.max(vals.length - 1, 1)) * (w - 8);
  const yOf = (v: number) => Math.max(5, Math.min(h - 5, h - 5 - ((v - lo) / span) * (h - 10)));
  const zeroY = yOf(0);
  const lastVal = vals[vals.length - 1];
  const color = lastVal >= 0 ? "#22c55e" : "#ef4444";
  const pts = vals.map((v, idx) => `${xOf(idx).toFixed(1)},${yOf(v).toFixed(1)}`).join(" ");

  const hIdx = hoverIdx != null && hoverIdx >= 0 && hoverIdx < series.length ? hoverIdx : null;

  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      style={{ width: "100%", height: h, cursor: "crosshair" }}
      onMouseLeave={() => setHoverIdx(null)}
      onMouseMove={(e) => {
        const rect = e.currentTarget.getBoundingClientRect();
        if (!rect.width) return;
        const frac = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
        setHoverIdx(Math.round(frac * (series.length - 1)));
      }}
    >
      <line x1="0" y1={zeroY} x2={w} y2={zeroY} stroke="#233044" strokeDasharray="3,3" />
      <polyline fill="none" stroke={color} strokeWidth="1.6" points={pts} />
      <circle cx={xOf(vals.length - 1)} cy={yOf(lastVal)} r="2.5" fill={color} />
      {hIdx != null && (
        <g>
          <line x1={xOf(hIdx)} y1="2" x2={xOf(hIdx)} y2={h - 2} stroke="#64748b" strokeDasharray="2,2" />
          <circle cx={xOf(hIdx)} cy={yOf(vals[hIdx])} r="2.8" fill="#38bdf8" />
          <rect
            x={Math.min(w - 58, Math.max(2, xOf(hIdx) - 29))}
            y="2"
            width="56"
            height="13"
            rx="2"
            fill="#182131"
            stroke="#38bdf8"
            strokeWidth="0.6"
          />
          <text
            x={Math.min(w - 30, Math.max(30, xOf(hIdx)))}
            y="11"
            textAnchor="middle"
            fill="#f8fafc"
            fontSize="7.5"
            fontFamily="JetBrains Mono"
          >
            {`${vals[hIdx] >= 0 ? "+" : ""}${vals[hIdx].toFixed(2)} p.p.`}
          </text>
        </g>
      )}
    </svg>
  );
}

export default function RiskSectorsMegacaps({ state }: Props) {
  const [yScaleFactor, setYScaleFactor] = useState<number>(1);
  const { roro } = state.kpis;
  const { megacaps, semis_vs_nq, megacaps_vs_nq } = state.breadth;

  const maxScore = Math.max(Math.abs(roro.max_score || 100), 10);
  const angle = Math.max(-90, Math.min(90, (roro.score / maxScore) * 90));
  const scoreCls = roro.regime === "Risk-on" ? "op-pos" : roro.regime === "Risk-off" ? "op-neg" : "op-warn";

  const semisM15 = semis_vs_nq?.m15_pp ?? 0;
  const semisD1 = semis_vs_nq?.d1_pp ?? 0;
  const megaM15 = megacaps_vs_nq?.m15_pp ?? 0;
  const megaD1 = megacaps_vs_nq?.d1_pp ?? 0;

  return (
    <div className="op-card">
      <div className="op-card-header">
        <span className="op-drag-handle">
          <span className="op-drag-dots">⋮⋮</span> RISCO, SEMIS E MEGACAPS{" "}
          <span className="op-muted" style={{ fontWeight: 400, textTransform: "none", fontSize: 10 }}>
            · p.p. = variação de um ativo menos a do outro · acima de zero = o primeiro liderando
          </span>
        </span>
        <div className="op-toolbar-group">
          <button type="button" className="op-pill" title="Zoom in escala rotação" onClick={() => setYScaleFactor((f) => Math.max(0.25, f * 0.7))}>+</button>
          <button type="button" className="op-pill" title="Zoom out escala rotação" onClick={() => setYScaleFactor((f) => Math.min(3, f * 1.4))}>−</button>
          {yScaleFactor !== 1 && (
            <button type="button" className="op-pill" title="Resetar" onClick={() => setYScaleFactor(1)}>↺</button>
          )}
        </div>
      </div>

      <div className="op-risk-grid">
        {/* Panel 1: Risk-on / Risk-off (-100..+100 gauge + 5-asset contributions) */}
        <div style={{ background: "#0a0f19", border: "1px solid #182131", borderRadius: 6, padding: 8, display: "flex", flexDirection: "column", justifyContent: "space-between", minWidth: 0, overflow: "auto" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 10.5, fontWeight: 700, marginBottom: 4 }}>
            <span>Risk-on / Risk-off</span>
            <span className="op-badge ok">{state.stream.ws_connected ? "AO VIVO" : "REAL"}</span>
          </div>
          <div className="op-risk-gauge-row" style={{ background: "transparent", border: "none", padding: 0 }}>
            <div
              style={{ display: "flex", flexDirection: "column", alignItems: "center", minWidth: 92 }}
              title={roro.absorption_ratio != null ? `β EWMA vs SPX · AR ${Math.round(roro.absorption_ratio * 100)}%` : undefined}
            >
              <svg viewBox="0 0 140 84" style={{ width: 92, height: 58 }}>
                <path d="M 14 72 A 56 56 0 0 1 126 72" fill="none" stroke="#1e293b" strokeWidth="10" strokeLinecap="round" />
                <path d="M 14 72 A 56 56 0 0 1 50 20" fill="none" stroke="#ef4444" strokeWidth="8" strokeLinecap="round" />
                <path d="M 90 20 A 56 56 0 0 1 126 72" fill="none" stroke="#22c55e" strokeWidth="8" strokeLinecap="round" />
                <g transform={`translate(70, 72) rotate(${angle})`}>
                  <line x1="0" y1="0" x2="0" y2="-44" stroke="#f8fafc" strokeWidth="2" strokeLinecap="round" />
                  <circle cx="0" cy="0" r="3.5" fill="#3b82f6" />
                </g>
              </svg>
              <div className={scoreCls} style={{ fontSize: 11.5, fontWeight: 700, fontFamily: "JetBrains Mono" }}>
                {roro.score >= 0 ? `+${roro.score}` : roro.score} {roro.regime}
              </div>
              {roro.score_15m != null && roro.score_d1 != null && (
                <div className="op-muted" style={{ fontSize: 9, fontFamily: "JetBrains Mono", marginTop: 1 }}>
                  15m {roro.score_15m >= 0 ? `+${roro.score_15m}` : roro.score_15m} · D1 {roro.score_d1 >= 0 ? `+${roro.score_d1}` : roro.score_d1}
                </div>
              )}
            </div>

            <div style={{ overflow: "auto", flex: 1, minWidth: 0 }}>
              <table className="op-table" style={{ fontSize: 9.5 }}>
                <tbody>
                  {roro.contributions.map((c) => {
                    const barPct = Math.min(100, (Math.abs(c.contribution) / 20) * 100);
                    const p15 = c.pct_15m ?? 0;
                    const pd1 = c.pct_d1 ?? 0;
                    return (
                      <tr
                        key={c.asset}
                        title={
                          c.beta != null && c.corr != null
                            ? `${c.label} · 15m ${c.z_15m.toFixed(2)}σ · D1 ${c.z_d1.toFixed(2)}σ · β ${c.beta.toFixed(2)} · ρ ${c.corr.toFixed(2)}`
                            : c.label
                        }
                      >
                        <td style={{ whiteSpace: "nowrap", fontWeight: 600 }}>{c.label}</td>
                        <td className={p15 >= 0 ? "op-pos" : "op-neg"} style={{ whiteSpace: "nowrap" }}>
                          {p15 >= 0 ? `+${p15.toFixed(2)}%` : `${p15.toFixed(2)}%`}
                        </td>
                        <td className={pd1 >= 0 ? "op-pos" : "op-neg"} style={{ whiteSpace: "nowrap" }}>
                          {pd1 >= 0 ? `+${pd1.toFixed(2)}%` : `${pd1.toFixed(2)}%`}
                        </td>
                        <td style={{ width: 28 }}>
                          <div style={{ height: 4, background: "#141c2b", borderRadius: 2, overflow: "hidden" }}>
                            <div
                              style={{
                                width: `${barPct}%`,
                                height: "100%",
                                background: c.contribution >= 0 ? "#22c55e" : "#ef4444",
                              }}
                            />
                          </div>
                        </td>
                        <td className={c.contribution >= 0 ? "op-pos" : "op-neg"} style={{ fontWeight: 700, textAlign: "right" }}>
                          {c.contribution >= 0 ? `+${c.contribution}` : c.contribution}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Panel 2: Semis × NQ */}
        <div style={{ background: "#0a0f19", border: "1px solid #182131", borderRadius: 6, padding: 8, display: "flex", flexDirection: "column", justifyContent: "space-between", minWidth: 0, overflow: "hidden" }}>
          <div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 4 }}>
              <span style={{ fontSize: 10.5, fontWeight: 700 }}>Semis × NQ</span>
              <span className="op-muted" style={{ fontSize: 8.5, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                NVDA·AVGO·AMD·MU·ASML − NQ
              </span>
            </div>
            <div style={{ fontSize: 10, fontFamily: "JetBrains Mono", marginTop: 3 }}>
              <span className="op-muted">15m </span>
              <span className={semisM15 >= 0 ? "op-pos" : "op-neg"} style={{ fontWeight: 700 }}>
                {semisM15 >= 0 ? `+${semisM15.toFixed(2)}` : semisM15.toFixed(2)} p.p.
              </span>
              <span className="op-muted" style={{ marginLeft: 8 }}>D1 </span>
              <span className={semisD1 >= 0 ? "op-pos" : "op-neg"} style={{ fontWeight: 700 }}>
                {semisD1 >= 0 ? `+${semisD1.toFixed(2)}` : semisD1.toFixed(2)} p.p.
              </span>
            </div>
          </div>
          <RotationSpark series={semis_vs_nq?.series ?? []} yScaleFactor={yScaleFactor} />
        </div>

        {/* Panel 3: Megacaps × NQ */}
        <div style={{ background: "#0a0f19", border: "1px solid #182131", borderRadius: 6, padding: 8, display: "flex", flexDirection: "column", justifyContent: "space-between", minWidth: 0, overflow: "hidden" }}>
          <div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 4 }}>
              <span style={{ fontSize: 10.5, fontWeight: 700 }}>Megacaps × NQ</span>
              <span className="op-muted" style={{ fontSize: 8.5, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                média das 8 − NQ · p.p.
              </span>
            </div>
            <div style={{ fontSize: 10, fontFamily: "JetBrains Mono", marginTop: 3 }}>
              <span className="op-muted">15m </span>
              <span className={megaM15 >= 0 ? "op-pos" : "op-neg"} style={{ fontWeight: 700 }}>
                {megaM15 >= 0 ? `+${megaM15.toFixed(2)}` : megaM15.toFixed(2)} p.p.
              </span>
              <span className="op-muted" style={{ marginLeft: 8 }}>D1 </span>
              <span className={megaD1 >= 0 ? "op-pos" : "op-neg"} style={{ fontWeight: 700 }}>
                {megaD1 >= 0 ? `+${megaD1.toFixed(2)}` : megaD1.toFixed(2)} p.p.
              </span>
            </div>
          </div>
          <RotationSpark series={megacaps_vs_nq?.series ?? []} yScaleFactor={yScaleFactor} />
        </div>

        {/* Panel 4: Megacaps (DIA % + 15m %) */}
        <div style={{ background: "#0a0f19", border: "1px solid #182131", borderRadius: 6, padding: 8, display: "flex", flexDirection: "column", gap: 6, minWidth: 0, overflow: "auto" }}>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 10.5, fontWeight: 700, gap: 6 }}>
            <span>
              Megacaps{" "}
              <span className="op-muted" style={{ fontWeight: 400, fontSize: 9 }}>
                · % desde o fechamento
              </span>
            </span>
            <span style={{ whiteSpace: "nowrap" }}>
              <span className="op-pos">{megacaps.up}↑</span> <span className="op-neg">{megacaps.down}↓</span>
            </span>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "4px 10px", overflowY: "auto" }}>
            {megacaps.items.map((m) => {
              const m15 = m.m15_pct ?? 0;
              return (
                <div
                  key={m.ticker}
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "baseline",
                    gap: 4,
                    fontSize: 10,
                    fontFamily: "JetBrains Mono",
                    padding: "3px 0",
                    borderBottom: "1px solid #141c2b",
                  }}
                >
                  <span style={{ fontWeight: 700 }}>{m.ticker}</span>
                  <span style={{ whiteSpace: "nowrap" }}>
                    <span className={m.change_pct >= 0 ? "op-pos" : "op-neg"} style={{ fontWeight: 700 }}>
                      {m.change_pct >= 0 ? `+${m.change_pct.toFixed(2)}%` : `${m.change_pct.toFixed(2)}%`}
                    </span>
                    <span className="op-muted" style={{ fontSize: 8.5, marginLeft: 4 }}>
                      15m {m15 >= 0 ? `+${m15.toFixed(2)}%` : `${m15.toFixed(2)}%`}
                    </span>
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
