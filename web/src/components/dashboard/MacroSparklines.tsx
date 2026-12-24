import { useState } from "react";
import type { SparklineSeries } from "../../api/dashboardTypes";

interface Props {
  data: SparklineSeries | null;
  windowVal: "1h" | "4h" | "24h";
  liveMode: boolean;
  onChangeWindow: (w: "1h" | "4h" | "24h", live: boolean) => void;
}

function SvgSpark({ points, invert, zoom }: { points: Array<{ ts: string; value: number }>; invert: boolean; zoom: boolean }) {
  if (!points.length) return <div className="op-muted" style={{ fontSize: 11 }}>Sem dados</div>;
  const slice = zoom ? points.slice(-Math.max(10, Math.floor(points.length / 2))) : points;
  const vals = slice.map((p) => (invert ? -p.value : p.value));
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  const span = max - min || 1;
  const w = 180;
  const h = 44;
  const coords = vals
    .map((v, idx) => {
      const x = (idx / Math.max(vals.length - 1, 1)) * w;
      const y = h - ((v - min) / span) * (h - 6) - 3;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
  const up = vals[vals.length - 1] >= vals[0];
  return (
    <svg viewBox={`0 0 ${w} ${h}`} style={{ width: "100%", height: 44 }}>
      <polyline fill="none" stroke={up ? "#22c55e" : "#ef4444"} strokeWidth="1.8" points={coords} />
    </svg>
  );
}

export default function MacroSparklines({ data, windowVal, liveMode, onChangeWindow }: Props) {
  const [zoomKey, setZoomKey] = useState<string | null>(null);
  const keys = ["DXY", "US02", "US10", "USDJPY", "VIX"];

  return (
    <div className="op-card">
      <div className="op-card-header">
        <span className="op-drag-handle">⋮⋮ Macro Sparklines (clique p/ zoom)</span>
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
              style={{ cursor: "pointer", borderColor: zoomed ? "#3b82f6" : "#1c2536" }}
              onClick={() => setZoomKey(zoomed ? null : k)}
              title="Clique para alternar zoom"
            >
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, fontWeight: 700 }}>
                <span>
                  {k} <span className="op-muted" style={{ fontWeight: 400 }}>{item?.proxy}</span>
                </span>
                <span className={chg >= 0 ? "op-pos" : "op-neg"}>
                  {chg >= 0 ? `+${chg.toFixed(2)}%` : `${chg.toFixed(2)}%`}
                </span>
              </div>
              <SvgSpark points={item?.points ?? []} invert={Boolean(item?.invert)} zoom={zoomed} />
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 10 }} className="op-muted">
                <span>{item?.last != null ? item.last.toFixed(2) : "—"}</span>
                <span>{item?.invert ? "inv." : "dir."}</span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
