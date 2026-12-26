import { useMemo, useRef, useState } from "react";
import type { DashboardState } from "../../api/dashboardTypes";

interface Props {
  state: DashboardState;
  unit?: string;
  unitOptions?: string[];
  onSelectUnit?: (u: string) => void;
}

const fmtCompact = (v: number) => {
  const abs = Math.abs(v);
  if (abs >= 1e9) return `${(v / 1e9).toFixed(1)}B`;
  if (abs >= 1e6) return `${(v / 1e6).toFixed(1)}M`;
  if (abs >= 1e3) return `${(v / 1e3).toFixed(0)}K`;
  return v.toFixed(0);
};

export default function DashboardFooter({ state, unit, unitOptions, onSelectUnit }: Props) {
  const [rangePct, setRangePct] = useState<2 | 5>(5);
  const [panShift, setPanShift] = useState<number>(0);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const dragXRef = useRef<number | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const spot = state.kpis.spot;
  const flip = state.levels.gamma_flip;
  const sessions = state.sessions ?? [];
  const readings = state.macro_readings ?? [];

  const bars = useMemo(() => {
    const all = state.gex_by_strike;
    const band = spot * (rangePct / 100);
    const filtered = all.filter((b) => Math.abs(b.strike - spot) <= band);
    const src = filtered.length >= 4 ? filtered : all;
    if (panShift === 0) return src;
    const win = Math.max(8, src.length);
    const centerIdx = all.reduce((best, b, i) => (Math.abs(b.strike - spot) < Math.abs(all[best].strike - spot) ? i : best), 0);
    const start = Math.max(0, Math.min(all.length - win, centerIdx - Math.floor(win / 2) + panShift));
    return all.slice(start, start + win);
  }, [state.gex_by_strike, spot, rangePct, panShift]);

  const maxAbs = Math.max(...bars.map((b) => Math.abs(b.net_gex)), 1);
  const svgW = 540;
  const svgH = 156;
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
  const hovered = hoverIdx != null && bars[hoverIdx] ? bars[hoverIdx] : null;

  return (
    <div className="op-footer-grid">
      {/* Left column: Vertical GEX by strike + Sessões */}
      <div style={{ display: "flex", flexDirection: "column", gap: 10, minWidth: 0 }}>
        <div className="op-card">
          <div className="op-card-header">
            <span className="op-drag-handle" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
              <span className="op-drag-dots">⋮⋮</span> GEX por strike ({unit ?? state.unit}){" "}
              <span className="op-muted" style={{ fontWeight: 400, textTransform: "none" }}>
                ±{rangePct}% · {hovered ? `${hovered.strike.toFixed(0)}: ${fmtCompact(hovered.net_gex)}` : "passe o mouse"}
              </span>
              {unitOptions && unitOptions.length > 1 && onSelectUnit && (
                <span style={{ display: "inline-flex", gap: 3 }}>
                  {unitOptions.map((u) => (
                    <button
                      key={u}
                      type="button"
                      className={`op-pill ${(unit ?? state.unit) === u ? "active" : ""}`}
                      style={{ padding: "1px 5px", fontSize: 9.5 }}
                      onClick={() => onSelectUnit(u)}
                    >
                      {u}
                    </button>
                  ))}
                </span>
              )}
            </span>
            <div className="op-toolbar-group">
              <button type="button" className={`op-pill ${rangePct === 2 ? "active" : ""}`} onClick={() => { setRangePct(2); setPanShift(0); }}>±2%</button>
              <button type="button" className={`op-pill ${rangePct === 5 ? "active" : ""}`} onClick={() => { setRangePct(5); setPanShift(0); }}>±5%</button>
              <button type="button" className="op-pill" title="Rolar esquerda" onClick={() => setPanShift((p) => p - 3)}>◀</button>
              <button type="button" className="op-pill" title="Rolar direita" onClick={() => setPanShift((p) => p + 3)}>▶</button>
              <span style={{ fontSize: 10, marginLeft: 4 }} className="op-muted">
                <span style={{ color: "#3b82f6" }}>■ +GEX</span> · <span style={{ color: "#f59e0b" }}>■ -GEX</span>
              </span>
            </div>
          </div>
          <svg
            ref={svgRef}
            viewBox={`0 0 ${svgW} ${svgH}`}
            style={{ width: "100%", height: 156, cursor: "crosshair", userSelect: "none" }}
            onWheel={(e) => {
              if (e.ctrlKey || e.shiftKey) {
                e.preventDefault();
                setRangePct(e.deltaY < 0 ? 2 : 5);
              }
            }}
            onMouseDown={(e) => {
              dragXRef.current = e.clientX;
            }}
            onMouseUp={() => {
              dragXRef.current = null;
            }}
            onMouseLeave={() => {
              dragXRef.current = null;
              setHoverIdx(null);
            }}
            onMouseMove={(e) => {
              const rect = svgRef.current?.getBoundingClientRect();
              if (!rect || !bars.length) return;
              if (dragXRef.current != null) {
                const dx = e.clientX - dragXRef.current;
                if (Math.abs(dx) > 12) {
                  setPanShift((p) => p + (dx > 0 ? -1 : 1));
                  dragXRef.current = e.clientX;
                }
                return;
              }
              const relX = ((e.clientX - rect.left) / rect.width) * svgW;
              const idx = Math.round(((relX - 8) / (svgW - 16)) * (bars.length - 1));
              setHoverIdx(Math.max(0, Math.min(bars.length - 1, idx)));
            }}
          >
            <line x1="8" y1={midY} x2={svgW - 8} y2={midY} stroke="#1f2937" strokeWidth="1" />
            {bars.map((b, i) => {
              const x = 8 + i * ((svgW - 16) / Math.max(bars.length, 1));
              const h = Math.max(2, (Math.abs(b.net_gex) / maxAbs) * (midY - 18));
              const pos = b.net_gex >= 0;
              const isHov = hoverIdx === i;
              return (
                <rect
                  key={b.strike}
                  x={x}
                  y={pos ? midY - h : midY}
                  width={barW}
                  height={h}
                  fill={isHov ? "#60a5fa" : pos ? "#3b82f6" : "#f59e0b"}
                  opacity={hoverIdx != null && !isHov ? 0.55 : 1}
                  rx="1"
                />
              );
            })}
            {(() => {
              const fx = flipIdx >= 0 ? xOfIdx(flipIdx) : -1;
              const sx = spotIdx >= 0 ? xOfIdx(spotIdx) : -1;
              const flipLeftOfSpot = flipIdx <= spotIdx;
              const samePos = flipIdx >= 0 && spotIdx >= 0 && Math.abs(fx - sx) < 4;
              const flipAnchor = fx < 38 ? "start" : (samePos ? "end" : flipLeftOfSpot ? "end" : "start");
              const flipX = flipAnchor === "start" ? fx + 3 : fx - 3;
              const spotAnchor = sx > svgW - 44 ? "end" : (samePos ? "start" : flipLeftOfSpot ? "start" : "end");
              const spotX = spotAnchor === "start" ? sx + 3 : sx - 3;
              const overlapSameSide = flipIdx >= 0 && spotIdx >= 0 && Math.abs(fx - sx) < 48 && flipAnchor === spotAnchor;
              return (
                <>
                  {flipIdx >= 0 && (
                    <g>
                      <line x1={fx} y1="12" x2={fx} y2={svgH - 14} stroke="#eab308" strokeDasharray="3,3" strokeWidth="1" />
                      <text
                        x={flipX}
                        y="11"
                        textAnchor={flipAnchor}
                        fill="#eab308"
                        fontSize="8.5"
                        fontFamily="JetBrains Mono"
                      >
                        flip
                      </text>
                    </g>
                  )}
                  {spotIdx >= 0 && (
                    <g>
                      <line x1={sx} y1="12" x2={sx} y2={svgH - 14} stroke="#e2e8f0" strokeWidth="1.2" />
                      <text
                        x={spotX}
                        y={samePos || overlapSameSide ? "21" : "11"}
                        textAnchor={spotAnchor}
                        fill="#e2e8f0"
                        fontSize="8.5"
                        fontFamily="JetBrains Mono"
                      >
                        preço
                      </text>
                    </g>
                  )}
                </>
              );
            })()}
            {hoverIdx != null && hovered && (
              <g>
                <line x1={xOfIdx(hoverIdx)} y1="14" x2={xOfIdx(hoverIdx)} y2={svgH - 14} stroke="#38bdf8" strokeDasharray="2,2" strokeWidth="0.9" />
                <rect x={Math.min(svgW - 132, Math.max(8, xOfIdx(hoverIdx) - 62))} y="16" width="124" height="15" rx="3" fill="#0f172a" stroke="#38bdf8" strokeWidth="0.7" />
                <text x={Math.min(svgW - 70, Math.max(70, xOfIdx(hoverIdx)))} y="26.5" textAnchor="middle" fill="#f8fafc" fontSize="8" fontFamily="JetBrains Mono">
                  {`${hovered.strike.toFixed(0)} · GEX ${fmtCompact(hovered.net_gex)}`}
                </text>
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

        <div className="op-card" style={{ overflow: "auto" }}>
          <div className="op-card-header">
            <span className="op-drag-handle">
              <span className="op-drag-dots">⋮⋮</span> Sessões{" "}
              <span className="op-muted" style={{ fontWeight: 400, textTransform: "none" }}>
                range por range · horário de Brasília
              </span>
            </span>
          </div>
          <div style={{ overflowX: "auto" }}>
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
      </div>

      {/* Right column: Direção macro + Leitura 1M/5M/15M */}
      <div className="op-card" style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", gap: 10, overflow: "auto" }}>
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
          <div style={{ overflowX: "auto" }}>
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
                    <td>{m.last.toFixed(m.asset === "DXY" || m.asset === "USDJPY" ? 3 : 2)}</td>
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

        {readings.length > 0 && (
          <div className="op-readings-grid">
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
