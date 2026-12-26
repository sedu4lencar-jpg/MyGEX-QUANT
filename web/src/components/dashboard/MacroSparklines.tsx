import { useRef, useState } from "react";
import type { SparklineSeries } from "../../api/dashboardTypes";

interface Props {
  data: SparklineSeries | null;
  windowVal: "1h" | "4h" | "24h";
  liveMode: boolean;
  onChangeWindow: (w: "1h" | "4h" | "24h", live: boolean) => void;
}

const MACRO_META: Record<string, { sub: string; isBps?: boolean; decimals: number }> = {
  DXY: { sub: "índice peso 6 pares", decimals: 3 },
  US02: { sub: "juro 2 anos · Δ+ bps", isBps: true, decimals: 1 },
  US10: { sub: "juro 10 anos · Δ+ bps", isBps: true, decimals: 1 },
  USDJPY: { sub: "dólar × iene · Δ %", decimals: 3 },
  VIX: { sub: "volatilidade S&P · Δ %", decimals: 2 },
};

function fmtTimeHm(ts: string): string {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
}

function InteractiveSpark({
  points,
  isBps,
  decimals,
  viewFrac,
  panOffset,
  onPan,
  onZoomStep,
  height = 72,
}: {
  points: Array<{ ts: string; value: number }>;
  isBps?: boolean;
  decimals: number;
  viewFrac: number;
  panOffset: number;
  onPan: (deltaPts: number) => void;
  onZoomStep: (factor: number) => void;
  height?: number;
}) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const dragXRef = useRef<number | null>(null);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  if (!points.length) return <div className="op-muted" style={{ fontSize: 10 }}>Sem dados</div>;

  const total = points.length;
  const winCount = Math.max(8, Math.min(total, Math.round(total * viewFrac)));
  const maxOffset = Math.max(0, total - winCount);
  const clampedOffset = Math.max(0, Math.min(maxOffset, panOffset));
  const endIdx = total - clampedOffset;
  const startIdx = Math.max(0, endIdx - winCount);
  const slice = points.slice(startIdx, endIdx);

  const base = slice[0].value;
  const vals = slice.map((p) => (isBps ? (p.value - base) * 100.0 : p.value));
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  const span = max - min || (isBps ? 0.2 : 0.01);
  const w = 230;
  const h = height;
  const plotW = w - 44;
  const plotH = h - 16;

  const xOf = (idx: number) => (idx / Math.max(vals.length - 1, 1)) * plotW;
  const yOf = (v: number) => plotH - ((v - min) / span) * (plotH - 8) - 4;

  const coords = vals.map((v, idx) => `${xOf(idx).toFixed(1)},${yOf(v).toFixed(1)}`).join(" ");
  const lastPlotVal = vals[vals.length - 1];
  const up = lastPlotVal >= vals[0];
  const color = up ? "#22c55e" : "#ef4444";
  const lastY = yOf(lastPlotVal);

  const tStart = fmtTimeHm(slice[0].ts);
  const tMid = fmtTimeHm(slice[Math.floor(slice.length / 2)].ts);
  const tEnd = fmtTimeHm(slice[slice.length - 1].ts);

  const hIdx = hoverIdx != null && hoverIdx >= 0 && hoverIdx < slice.length ? hoverIdx : null;
  const hVal = hIdx != null ? vals[hIdx] : null;
  const hX = hIdx != null ? xOf(hIdx) : 0;
  const hY = hVal != null ? yOf(hVal) : 0;

  return (
    <svg
      ref={svgRef}
      viewBox={`0 0 ${w} ${h}`}
      style={{ width: "100%", height, cursor: dragXRef.current != null ? "grabbing" : "crosshair", userSelect: "none" }}
      onWheel={(e) => {
        if (e.ctrlKey || e.shiftKey || viewFrac < 1) {
          e.preventDefault();
          onZoomStep(e.deltaY > 0 ? 1.25 : 0.75);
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
        if (!rect) return;
        if (dragXRef.current != null) {
          const dxPx = e.clientX - dragXRef.current;
          const stepPx = Math.max(4, (rect.width * (plotW / w)) / Math.max(slice.length, 1));
          if (Math.abs(dxPx) >= stepPx) {
            const deltaPts = Math.round(dxPx / stepPx);
            onPan(deltaPts);
            dragXRef.current = e.clientX;
          }
          return;
        }
        const relX = ((e.clientX - rect.left) / rect.width) * w;
        if (relX >= 0 && relX <= plotW) {
          const idx = Math.round((relX / plotW) * (slice.length - 1));
          setHoverIdx(Math.max(0, Math.min(slice.length - 1, idx)));
        } else {
          setHoverIdx(null);
        }
      }}
    >
      <line x1="0" y1={plotH * 0.25} x2={plotW} y2={plotH * 0.25} stroke="#1a2333" strokeDasharray="2,2" />
      <line x1="0" y1={plotH * 0.5} x2={plotW} y2={plotH * 0.5} stroke="#1a2333" strokeDasharray="2,2" />
      <line x1="0" y1={plotH * 0.75} x2={plotW} y2={plotH * 0.75} stroke="#1a2333" strokeDasharray="2,2" />
      <polyline fill="none" stroke={color} strokeWidth="1.5" points={coords} />

      {(() => {
        const badgeY = Math.max(8, Math.min(plotH - 10, lastY)) - 6;
        const showMax = badgeY > 14;
        const showMin = badgeY + 12 < plotH - 12;
        return (
          <>
            {showMax && (
              <text x={w - 2} y="10" textAnchor="end" fill="#64748b" fontSize="7.5" fontFamily="JetBrains Mono">
                {max.toFixed(decimals)}
              </text>
            )}
            {showMin && (
              <text x={w - 2} y={plotH - 2} textAnchor="end" fill="#64748b" fontSize="7.5" fontFamily="JetBrains Mono">
                {min.toFixed(decimals)}
              </text>
            )}
            {hIdx != null && hVal != null ? (
              <g>
                <line x1={hX} y1="2" x2={hX} y2={plotH} stroke="#64748b" strokeDasharray="2,2" strokeWidth="1" />
                <circle cx={hX} cy={hY} r="2.6" fill="#38bdf8" stroke="#0a0e17" strokeWidth="1" />
                <rect x={Math.min(plotW - 62, Math.max(2, hX - 31))} y="2" width="62" height="13" rx="2" fill="#1e293b" stroke="#38bdf8" strokeWidth="0.6" />
                <text
                  x={Math.min(plotW - 31, Math.max(33, hX))}
                  y="11"
                  textAnchor="middle"
                  fill="#f8fafc"
                  fontSize="7"
                  fontFamily="JetBrains Mono"
                >
                  {`${fmtTimeHm(slice[hIdx].ts)} ${hVal.toFixed(decimals)}`}
                </text>
              </g>
            ) : null}

            <g transform={`translate(${plotW + 2}, ${badgeY})`}>
              <rect width="40" height="12" rx="2" fill={color} />
              <text x="20" y="9" textAnchor="middle" fill="#0a0e17" fontSize="7.5" fontWeight="700" fontFamily="JetBrains Mono">
                {lastPlotVal.toFixed(decimals)}
              </text>
            </g>
          </>
        );
      })()}

      <text x="2" y={h - 2} textAnchor="start" fill="#64748b" fontSize="7.5" fontFamily="JetBrains Mono">{tStart}</text>
      <text x={plotW * 0.5} y={h - 2} textAnchor="middle" fill="#64748b" fontSize="7.5" fontFamily="JetBrains Mono">{tMid}</text>
      <text x={plotW - 2} y={h - 2} textAnchor="end" fill="#64748b" fontSize="7.5" fontFamily="JetBrains Mono">{tEnd}</text>
    </svg>
  );
}

export default function MacroSparklines({ data, windowVal, liveMode, onChangeWindow }: Props) {
  const [zoomMap, setZoomMap] = useState<Record<string, { frac: number; pan: number }>>({});
  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  const keys = ["DXY", "US02", "US10", "USDJPY", "VIX"];

  const getView = (k: string) => zoomMap[k] ?? { frac: 1, pan: 0 };
  const zoomStep = (k: string, factor: number) =>
    setZoomMap((prev) => {
      const cur = prev[k] ?? { frac: 1, pan: 0 };
      const nextFrac = Math.max(0.15, Math.min(1, cur.frac * factor));
      return { ...prev, [k]: { frac: nextFrac, pan: nextFrac === 1 ? 0 : cur.pan } };
    });
  const panStep = (k: string, deltaPts: number) =>
    setZoomMap((prev) => {
      const cur = prev[k] ?? { frac: 1, pan: 0 };
      return { ...prev, [k]: { ...cur, pan: Math.max(0, cur.pan + deltaPts) } };
    });
  const resetKey = (k: string) =>
    setZoomMap((prev) => ({ ...prev, [k]: { frac: 1, pan: 0 } }));

  return (
    <div className="op-card">
      <div className="op-card-header">
        <span className="op-drag-handle" title="Arraste p/ rolar · +/- p/ zoom">
          <span className="op-drag-dots">⋮⋮</span> DÓLAR, JUROS E VIX <span className="op-muted" style={{ fontWeight: 400, textTransform: "none" }}>· clique p/ ampliar · juros invertidos no preço de T-Note (subindo = juro caindo)</span>
        </span>
        <div className="op-toolbar-group">
          {(["1h", "4h", "24h"] as const).map((w) => (
            <button
              key={w}
              type="button"
              className={`op-pill ${!liveMode && windowVal === w ? "active" : ""}`}
              onClick={() => onChangeWindow(w, false)}
            >
              {w}
            </button>
          ))}
          <button
            type="button"
            className={`op-pill ${liveMode ? "active" : ""}`}
            onClick={() => onChangeWindow(windowVal, true)}
          >
            AO VIVO
          </button>
        </div>
      </div>

      <div className="op-spark-grid" style={expandedKey ? { gridTemplateColumns: "1fr" } : undefined}>
        {(expandedKey ? [expandedKey] : keys).map((k) => {
          const item = data?.series?.[k];
          const meta = MACRO_META[k] ?? { sub: item?.proxy ?? "", decimals: 2 };
          const pts = item?.points ?? [];
          const last = item?.last ?? (pts.length ? pts[pts.length - 1].value : null);
          const lastTsMs = pts.length ? new Date(pts[pts.length - 1].ts).getTime() : 0;
          const cutoff15 = lastTsMs ? lastTsMs - 15 * 60 * 1000 : 0;
          let p15 = pts[0]?.value ?? last;
          for (let idx = pts.length - 1; idx >= 0; idx--) {
            if (new Date(pts[idx].ts).getTime() <= cutoff15) {
              p15 = pts[idx].value;
              break;
            }
          }
          const pd1 = pts[0]?.value ?? last;
          const d15 = last != null && p15 ? (meta.isBps ? (last - p15) * 100.0 : ((last / p15) - 1.0) * 100.0) : 0;
          const dD1 = last != null && pd1 ? (meta.isBps ? (last - pd1) * 100.0 : ((last / pd1) - 1.0) * 100.0) : (item?.change_pct ?? 0);
          const view = getView(k);
          const unitStr = meta.isBps ? " bps" : "%";
          const isExp = expandedKey === k;
          return (
            <div
              key={k}
              className="op-spark-box"
              style={{ borderColor: view.frac < 1 || isExp ? "#3b82f6" : "#182131" }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", fontSize: 11, fontWeight: 700, gap: 4 }}>
                <span>
                  {k} <span className="op-muted" style={{ fontWeight: 400, fontSize: 9 }}>{meta.sub}</span>
                </span>
                <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
                  <span style={{ fontFamily: "JetBrains Mono", fontSize: 11.5 }}>
                    {!meta.isBps && last != null ? last.toFixed(meta.decimals) : ""}
                  </span>
                  <button type="button" className="op-pill" style={{ padding: "0 4px", fontSize: 9 }} title="Zoom in" onClick={() => zoomStep(k, 0.65)}>+</button>
                  <button type="button" className="op-pill" style={{ padding: "0 4px", fontSize: 9 }} title="Zoom out" onClick={() => zoomStep(k, 1.4)}>−</button>
                  {view.frac < 1 && (
                    <button type="button" className="op-pill" style={{ padding: "0 4px", fontSize: 9 }} title="Resetar" onClick={() => resetKey(k)}>↺</button>
                  )}
                  <button type="button" className="op-pill" style={{ padding: "0 4px", fontSize: 9 }} title={isExp ? "Minimizar" : "Expandir"} onClick={() => setExpandedKey(isExp ? null : k)}>
                    {isExp ? "✕" : "⤢"}
                  </button>
                </div>
              </div>
              <div style={{ fontSize: 9.5, fontFamily: "JetBrains Mono", marginBottom: 2, display: "flex", gap: 8 }}>
                <span>
                  <span className="op-muted">15m </span>
                  <span className={d15 >= 0 ? "op-pos" : "op-neg"}>
                    {d15 >= 0 ? `+${d15.toFixed(meta.isBps ? 1 : 3)}${unitStr}` : `${d15.toFixed(meta.isBps ? 1 : 3)}${unitStr}`}
                  </span>
                </span>
                <span>
                  <span className="op-muted">D1 </span>
                  <span className={dD1 >= 0 ? "op-pos" : "op-neg"}>
                    {dD1 >= 0 ? `+${dD1.toFixed(meta.isBps ? 1 : 3)}${unitStr}` : `${dD1.toFixed(meta.isBps ? 1 : 3)}${unitStr}`}
                  </span>
                </span>
              </div>
              <InteractiveSpark
                points={pts}
                isBps={meta.isBps}
                decimals={meta.decimals}
                viewFrac={view.frac}
                panOffset={view.pan}
                onPan={(dp) => panStep(k, dp)}
                onZoomStep={(f) => zoomStep(k, f)}
                height={isExp ? 130 : 72}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}
