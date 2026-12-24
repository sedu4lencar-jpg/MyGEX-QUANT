import { useState } from "react";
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

function SvgSpark({
  points,
  isBps,
  decimals,
  zoom,
  lastVal,
}: {
  points: Array<{ ts: string; value: number }>;
  isBps?: boolean;
  decimals: number;
  zoom: boolean;
  lastVal: number | null;
}) {
  if (!points.length) return <div className="op-muted" style={{ fontSize: 10 }}>Sem dados</div>;
  const slice = zoom ? points.slice(-Math.max(10, Math.floor(points.length / 2))) : points;
  const base = slice[0].value;
  // For yields (US02/US10), plot delta in bps relative to window open
  const vals = slice.map((p) => (isBps ? (p.value - base) * 100.0 : p.value));
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  const span = max - min || (isBps ? 0.2 : 0.01);
  const w = 220;
  const h = 66;
  const plotW = w - 44;
  const plotH = h - 16;

  const coords = vals
    .map((v, idx) => {
      const x = (idx / Math.max(vals.length - 1, 1)) * plotW;
      const y = plotH - ((v - min) / span) * (plotH - 8) - 4;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
  const lastPlotVal = vals[vals.length - 1];
  const up = lastPlotVal >= vals[0];
  const color = up ? "#22c55e" : "#ef4444";
  const lastY = plotH - ((lastPlotVal - min) / span) * (plotH - 8) - 4;
  const badgeVal = isBps ? lastPlotVal : (lastVal ?? lastPlotVal);

  const tStart = fmtTimeHm(slice[0].ts);
  const tMid = fmtTimeHm(slice[Math.floor(slice.length / 2)].ts);
  const tEnd = fmtTimeHm(slice[slice.length - 1].ts);

  return (
    <svg viewBox={`0 0 ${w} ${h}`} style={{ width: "100%", height: 66 }}>
      <line x1="0" y1={plotH * 0.25} x2={plotW} y2={plotH * 0.25} stroke="#1a2333" strokeDasharray="2,2" />
      <line x1="0" y1={plotH * 0.5} x2={plotW} y2={plotH * 0.5} stroke="#1a2333" strokeDasharray="2,2" />
      <line x1="0" y1={plotH * 0.75} x2={plotW} y2={plotH * 0.75} stroke="#1a2333" strokeDasharray="2,2" />
      <polyline fill="none" stroke={color} strokeWidth="1.5" points={coords} />
      {/* Price axis min/max */}
      <text x={w - 2} y="10" textAnchor="end" fill="#64748b" fontSize="7.5" fontFamily="JetBrains Mono">
        {max.toFixed(decimals)}
      </text>
      <text x={w - 2} y={plotH - 2} textAnchor="end" fill="#64748b" fontSize="7.5" fontFamily="JetBrains Mono">
        {min.toFixed(decimals)}
      </text>
      {/* Current value pill */}
      <g transform={`translate(${plotW + 2}, ${Math.max(8, Math.min(plotH - 10, lastY)) - 6})`}>
        <rect width="40" height="12" rx="2" fill={color} />
        <text x="20" y="9" textAnchor="middle" fill="#0a0e17" fontSize="7.5" fontWeight="700" fontFamily="JetBrains Mono">
          {badgeVal.toFixed(decimals)}
        </text>
      </g>
      {/* Time axis */}
      <text x="2" y={h - 2} textAnchor="start" fill="#64748b" fontSize="7.5" fontFamily="JetBrains Mono">{tStart}</text>
      <text x={plotW * 0.5} y={h - 2} textAnchor="middle" fill="#64748b" fontSize="7.5" fontFamily="JetBrains Mono">{tMid}</text>
      <text x={plotW - 2} y={h - 2} textAnchor="end" fill="#64748b" fontSize="7.5" fontFamily="JetBrains Mono">{tEnd}</text>
    </svg>
  );
}

export default function MacroSparklines({ data, windowVal, liveMode, onChangeWindow }: Props) {
  const [zoomKey, setZoomKey] = useState<string | null>(null);
  const keys = ["DXY", "US02", "US10", "USDJPY", "VIX"];

  return (
    <div className="op-card">
      <div className="op-card-header">
        <span className="op-drag-handle">
          <span className="op-drag-dots">⋮⋮</span> DÓLAR, JUROS E VIX <span className="op-muted" style={{ fontWeight: 400 }}>· clique para zoom · juros invertidos do preço em T-Note</span>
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
      <div className="op-spark-grid">
        {keys.map((k) => {
          const item = data?.series?.[k];
          const meta = MACRO_META[k] ?? { sub: item?.proxy ?? "", decimals: 2 };
          const pts = item?.points ?? [];
          const last = item?.last ?? (pts.length ? pts[pts.length - 1].value : null);
          const p15 = pts.length >= 4 ? pts[pts.length - 4].value : (pts[0]?.value ?? last);
          const pd1 = pts[0]?.value ?? last;
          const d15 = last != null && p15 ? (meta.isBps ? (last - p15) * 100.0 : ((last / p15) - 1.0) * 100.0) : 0;
          const dD1 = last != null && pd1 ? (meta.isBps ? (last - pd1) * 100.0 : ((last / pd1) - 1.0) * 100.0) : (item?.change_pct ?? 0);
          const zoomed = zoomKey === k;
          const unitStr = meta.isBps ? " bps" : "%";
          return (
            <div
              key={k}
              className="op-spark-box"
              style={{ cursor: "pointer", borderColor: zoomed ? "#3b82f6" : "#182131" }}
              onClick={() => setZoomKey(zoomed ? null : k)}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", fontSize: 11, fontWeight: 700 }}>
                <span>
                  {k} <span className="op-muted" style={{ fontWeight: 400, fontSize: 9 }}>{meta.sub}</span>
                </span>
                <span style={{ fontFamily: "JetBrains Mono", fontSize: 12 }}>
                  {!meta.isBps && last != null ? last.toFixed(meta.decimals) : ""}
                </span>
              </div>
              <div style={{ fontSize: 9.5, fontFamily: "JetBrains Mono", marginBottom: 3, display: "flex", gap: 8 }}>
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
              <SvgSpark
                points={pts}
                isBps={meta.isBps}
                decimals={meta.decimals}
                zoom={zoomed}
                lastVal={last}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}
