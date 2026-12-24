import { useState } from "react";
import type { SparklineSeries } from "../../api/dashboardTypes";

interface Props {
  data: SparklineSeries | null;
  windowVal: "1h" | "4h" | "24h";
  liveMode: boolean;
  onChangeWindow: (w: "1h" | "4h" | "24h", live: boolean) => void;
}

function SvgSpark({
  points,
  invert,
  zoom,
  lastVal,
}: {
  points: Array<{ ts: string; value: number }>;
  invert: boolean;
  zoom: boolean;
  lastVal: number | null;
}) {
  if (!points.length) return <div className="op-muted" style={{ fontSize: 10 }}>Sem dados</div>;
  const slice = zoom ? points.slice(-Math.max(10, Math.floor(points.length / 2))) : points;
  const vals = slice.map((p) => (invert ? -p.value : p.value));
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  const span = max - min || 1;
  const w = 180;
  const h = 48;
  const coords = vals
    .map((v, idx) => {
      const x = (idx / Math.max(vals.length - 1, 1)) * (w - 36);
      const y = h - ((v - min) / span) * (h - 8) - 4;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
  const up = vals[vals.length - 1] >= vals[0];
  const color = up ? "#22c55e" : "#ef4444";
  const lastY = h - ((vals[vals.length - 1] - min) / span) * (h - 8) - 4;

  return (
    <svg viewBox={`0 0 ${w} ${h}`} style={{ width: "100%", height: 48 }}>
      <line x1="0" y1={h * 0.25} x2={w - 36} y2={h * 0.25} stroke="#1a2333" strokeDasharray="2,2" />
      <line x1="0" y1={h * 0.75} x2={w - 36} y2={h * 0.75} stroke="#1a2333" strokeDasharray="2,2" />
      <polyline fill="none" stroke={color} strokeWidth="1.5" points={coords} />
      {lastVal != null && (
        <g transform={`translate(${w - 34}, ${Math.max(8, Math.min(h - 10, lastY)) - 6})`}>
          <rect width="34" height="12" rx="2" fill={color} />
          <text x="17" y="9" textAnchor="middle" fill="#0a0e17" fontSize="8" fontWeight="700" fontFamily="JetBrains Mono">
            {lastVal.toFixed(2)}
          </text>
        </g>
      )}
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
          <span className="op-drag-dots">⋮⋮</span> DÓLAR, JUROS E VIX · clique para zoom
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
          const chg = item?.change_pct ?? 0;
          const zoomed = zoomKey === k;
          return (
            <div
              key={k}
              className="op-spark-box"
              style={{ cursor: "pointer", borderColor: zoomed ? "#3b82f6" : "#182131" }}
              onClick={() => setZoomKey(zoomed ? null : k)}
            >
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 10.5, fontWeight: 700 }}>
                <span>
                  {k} <span className="op-muted" style={{ fontWeight: 400, fontSize: 9.5 }}>{item?.proxy}</span>
                </span>
                <span style={{ fontFamily: "JetBrains Mono" }}>
                  {item?.last != null ? item.last.toFixed(2) : "—"}
                </span>
              </div>
              <div style={{ fontSize: 9.5, fontFamily: "JetBrains Mono", marginBottom: 2 }}>
                <span className="op-muted">{windowVal}: </span>
                <span className={chg >= 0 ? "op-pos" : "op-neg"}>
                  {chg >= 0 ? `+${chg.toFixed(2)}%` : `${chg.toFixed(2)}%`}
                </span>
              </div>
              <SvgSpark
                points={item?.points ?? []}
                invert={Boolean(item?.invert)}
                zoom={zoomed}
                lastVal={item?.last ?? null}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}
