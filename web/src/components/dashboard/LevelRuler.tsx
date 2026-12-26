import { useMemo, useState } from "react";
import type { DashboardState } from "../../api/dashboardTypes";
import { api } from "../../api/client";

interface Props {
  state: DashboardState;
  unit?: string;
  unitOptions?: string[];
  onSelectUnit?: (u: string) => void;
}

const fmtGex = (v: number | undefined): string => {
  if (v == null || Math.abs(v) < 1e3) return "";
  const s = v >= 0 ? "+" : "-";
  const a = Math.abs(v);
  if (a >= 1e9) return `${s}${(a / 1e9).toFixed(1)}B`;
  if (a >= 1e6) return `${s}${(a / 1e6).toFixed(0)}M`;
  return `${s}${(a / 1e3).toFixed(0)}K`;
};

const fmtDiff = (d: number): string => {
  const s = d >= 0 ? "+" : "";
  return Math.abs(d) < 25 ? `${s}${d.toFixed(1)}` : `${s}${d.toFixed(0)}`;
};

export default function LevelRuler({ state, unit, unitOptions, onSelectUnit }: Props) {
  const [copied, setCopied] = useState(false);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [zoomNarrow, setZoomNarrow] = useState(false);
  const { levels, kpis, day_map } = state;
  const sigDay = Math.max(day_map.sigma_day, 0.05);
  const spot = kpis.spot;

  const findNearestGex = useMemo(() => {
    const sortedGex = [...state.gex_by_strike].sort((a, b) => a.strike - b.strike);
    const maxTol = Math.max(0.6, spot * 0.0025);
    return (px: number): number | undefined => {
      let best: { diff: number; val: number } | null = null;
      for (const g of sortedGex) {
        const diff = Math.abs(g.strike - px);
        if (diff <= maxTol && (!best || diff < best.diff)) {
          best = { diff, val: g.net_gex };
        }
      }
      return best?.val;
    };
  }, [state.gex_by_strike, spot]);

  const rawItems = useMemo(() => {
    const base = [
      { key: "cw14", label: "Call wall +14d", price: levels.cw_14d, color: "#22c55e" },
      { key: "cw0", label: "Call wall 0DTE", price: levels.cw_0dte, color: "#4ade80" },
      { key: "gp", label: "G+", price: levels.g_plus, color: "#38bdf8" },
      { key: "mp", label: "Max pain 0DTE", price: levels.max_pain, color: "#c084fc" },
      { key: "flip", label: "Gamma flip", price: levels.gamma_flip, color: "#f59e0b" },
      { key: "pw0", label: "Put wall 0DTE", price: levels.pw_0dte, color: "#f87171" },
      { key: "pw14", label: "Put wall 14d", price: levels.pw_14d, color: "#ef4444" },
      { key: "gm", label: "G-", price: levels.g_minus, color: "#fb923c" },
    ].filter((x): x is { key: string; label: string; price: number; color: string } => x.price != null);

    if (!zoomNarrow) return base;
    const band = Math.max(sigDay * 2.0, spot * 0.015);
    const near = base.filter((x) => Math.abs(x.price - spot) <= band);
    return near.length >= 2 ? near : base;
  }, [levels, zoomNarrow, sigDay, spot]);

  const positioned = useMemo(() => {
    const allPrices = [...rawItems.map((x) => x.price), spot];
    const pMin = Math.min(...allPrices);
    const pMax = Math.max(...allPrices);
    const span = Math.max(pMax - pMin, sigDay * 0.5, 0.5);
    const pad = span * 0.08;
    const topP = pMax + pad;
    const botP = pMin - pad;
    const height = 276;
    const topPad = 18;
    const botPad = 24;
    const usable = height - topPad - botPad;

    const yRaw = (p: number) => topPad + ((topP - p) / (topP - botP)) * usable;
    const sorted = [...rawItems].sort((a, b) => b.price - a.price);

    // Collision resolution so labels never overlap when strikes coincide (e.g. 680.00)
    const minGap = 22;
    const ys = sorted.map((it) => yRaw(it.price));
    for (let i = 1; i < ys.length; i++) {
      if (ys[i] - ys[i - 1] < minGap) {
        ys[i] = ys[i - 1] + minGap;
      }
    }
    const maxAllowed = height - botPad;
    if (ys.length && ys[ys.length - 1] > maxAllowed) {
      const overflow = ys[ys.length - 1] - maxAllowed;
      for (let i = 0; i < ys.length; i++) ys[i] -= overflow;
      for (let i = ys.length - 2; i >= 0; i--) {
        if (ys[i + 1] - ys[i] < minGap) ys[i] = ys[i + 1] - minGap;
      }
    }

    const spotYRaw = Math.max(topPad, Math.min(maxAllowed, yRaw(spot)));
    // Keep at least 16px vertical clearance between any level label row and the spot pill
    for (let i = 0; i < ys.length; i++) {
      const d = ys[i] - spotYRaw;
      if (Math.abs(d) < 16) {
        ys[i] = d >= 0 ? spotYRaw + 16 : spotYRaw - 16;
      }
    }
    for (let i = 1; i < ys.length; i++) {
      if (ys[i] - ys[i - 1] < minGap) {
        ys[i] = ys[i - 1] + minGap;
      }
    }
    if (ys.length && ys[ys.length - 1] > maxAllowed) {
      const ov = ys[ys.length - 1] - maxAllowed;
      for (let i = 0; i < ys.length; i++) ys[i] -= ov;
      for (let i = ys.length - 2; i >= 0; i--) {
        if (ys[i + 1] - ys[i] < minGap) ys[i] = ys[i + 1] - minGap;
      }
    }

    const maxAbsGex = Math.max(1, ...state.gex_by_strike.map((g) => Math.abs(g.net_gex)));
    const rows = sorted.map((it, idx) => {
      const gVal = findNearestGex(it.price);
      const gFrac = gVal != null ? Math.min(1, Math.abs(gVal) / maxAbsGex) : 0.25;
      return {
        ...it,
        y: ys[idx],
        yTrue: yRaw(it.price),
        gexStr: fmtGex(gVal),
        gFrac,
      };
    });

    const spotY = spotYRaw;
    const flipItem = rows.find((r) => r.key === "flip");
    const flipY = flipItem ? flipItem.y : height * 0.55;
    const zLo = levels.flip_zone_low;
    const zHi = levels.flip_zone_high;
    let flipZoneTop: number | null = null;
    let flipZoneBot: number | null = null;
    if (zLo != null && zHi != null && zHi > zLo) {
      flipZoneTop = Math.max(12, Math.min(height - 20, yRaw(zHi)));
      flipZoneBot = Math.max(12, Math.min(height - 20, yRaw(zLo)));
    }

    return { rows, spotY, flipY, flipZoneTop, flipZoneBot, height };
  }, [rawItems, spot, sigDay, state.gex_by_strike, findNearestGex, levels.flip_zone_low, levels.flip_zone_high]);

  const handleCopyTv = async () => {
    try {
      const res = await api.dashboardExportTv(state.ticker, state.unit);
      await navigator.clipboard.writeText(res.export_string);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 3000);
    } catch {
      /* clipboard blocked */
    }
  };

  const w = 440;
  const axisX = 198;

  return (
    <div className="op-card">
      <div className="op-card-header">
        <span className="op-drag-handle" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          <span className="op-drag-dots">⋮⋮</span> Régua de níveis{" "}
          <span className="op-muted" style={{ fontWeight: 400, textTransform: "none", fontSize: 9.5 }}>
            {unit ?? state.unit} · {state.stream.mode === "ws_live" ? "SCHWAB WS" : state.stream.mode === "rest_realtime" ? "SCHWAB REST" : state.stream.mode.toUpperCase()}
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
          <button
            type="button"
            className={`op-pill ${zoomNarrow ? "active" : ""}`}
            onClick={() => setZoomNarrow((v) => !v)}
            title="Alternar zoom próximo do preço"
          >
            {zoomNarrow ? "Zoom ±2σ" : "Todos"}
          </button>
          <span className={`op-badge ${kpis.regime === "+GAMMA" ? "ok" : "on"}`}>{kpis.regime}</span>
        </div>
      </div>

      <div style={{ flex: 1, overflow: "auto", background: "#080d16", border: "1px solid #151e2e", borderRadius: 6, padding: "4px 6px" }}>
        <svg viewBox={`0 0 ${w} ${positioned.height}`} style={{ width: "100%", minHeight: positioned.height, display: "block" }}>
          <defs>
            <linearGradient id="rulerPosZone" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="rgba(16, 185, 129, 0.24)" />
              <stop offset="100%" stopColor="rgba(16, 185, 129, 0.04)" />
            </linearGradient>
            <linearGradient id="rulerNegZone" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="rgba(239, 68, 68, 0.05)" />
              <stop offset="100%" stopColor="rgba(239, 68, 68, 0.24)" />
            </linearGradient>
          </defs>

          {/* Positive & negative gamma vertical spine bands */}
          <rect x={axisX - 18} y="12" width="36" height={Math.max(4, positioned.flipY - 12)} fill="url(#rulerPosZone)" rx="4" />
          <rect
            x={axisX - 18}
            y={positioned.flipY}
            width="36"
            height={Math.max(4, positioned.height - 20 - positioned.flipY)}
            fill="url(#rulerNegZone)"
            rx="4"
          />
          {positioned.flipZoneTop != null && positioned.flipZoneBot != null && positioned.flipZoneBot > positioned.flipZoneTop && (
            <rect
              x={axisX - 22}
              y={positioned.flipZoneTop}
              width="44"
              height={Math.max(3, positioned.flipZoneBot - positioned.flipZoneTop)}
              fill="rgba(245, 158, 11, 0.16)"
              stroke="rgba(245, 158, 11, 0.45)"
              strokeWidth="0.8"
              rx="3"
            />
          )}
          <line x1={axisX} y1="12" x2={axisX} y2={positioned.height - 20} stroke="#283548" strokeWidth="1.5" />

          <text x={axisX} y={positioned.height - 6} textAnchor="middle" fill="#64748b" fontSize="8" fontFamily="JetBrains Mono" fontWeight="700">
            {kpis.regime === "+GAMMA" ? "ZONA +GAMMA" : "ZONA -GAMMA"}
          </text>

          {/* Level rows with proportional GEX bars + collision-resolved labels */}
          {positioned.rows.map((it, idx) => {
            const diff = it.price - spot;
            const z = diff / sigDay;
            const isHov = hoverIdx === idx;
            const barW = 10 + it.gFrac * 34;
            return (
              <g
                key={it.key}
                style={{ cursor: "pointer", opacity: hoverIdx != null && !isHov ? 0.5 : 1 }}
                onMouseEnter={() => setHoverIdx(idx)}
                onMouseLeave={() => setHoverIdx(null)}
              >
                {/* Horizontal guide across spine */}
                <line x1={axisX - barW} y1={it.y} x2={axisX + 24} y2={it.y} stroke={it.color} strokeOpacity={isHov ? 0.85 : 0.38} strokeWidth={isHov ? 1.5 : 1} />
                {/* GEX bar extending left of spine */}
                <rect x={axisX - barW} y={it.y - 3} width={barW} height="6" rx="2" fill={it.color} fillOpacity={isHov ? 0.5 : 0.26} />
                {it.gexStr && (
                  <text x="148" y={it.y + 3} textAnchor="end" fill={it.color} fontSize="8" fontFamily="JetBrains Mono" opacity="0.9">
                    {it.gexStr}
                  </text>
                )}
                {/* Spine marker dot */}
                <circle cx={axisX} cy={it.y} r={isHov ? 3.8 : 2.8} fill={it.color} stroke="#080d16" strokeWidth="1" />
                {/* Left label */}
                <text
                  x="104"
                  y={it.y + 3.5}
                  textAnchor="end"
                  fill={it.color}
                  fontSize="10"
                  fontWeight="700"
                  fontFamily="Inter, sans-serif"
                >
                  {it.label}
                </text>
                {/* Right price + delta + sigma */}
                <text x={axisX + 34} y={it.y + 3.5} fill="#f1f5f9" fontSize="10.5" fontWeight="700" fontFamily="JetBrains Mono">
                  {it.price.toFixed(2)}
                </text>
                <text x={w - 8} y={it.y + 3.5} textAnchor="end" fill="#8b9bb4" fontSize="9.5" fontFamily="JetBrains Mono">
                  {`${fmtDiff(diff)} · ${z >= 0 ? `+${z.toFixed(1)}` : z.toFixed(1)}σ`}
                </text>
              </g>
            );
          })}

          {/* Spot price pill across spine */}
          <g>
            <line x1={axisX - 54} y1={positioned.spotY} x2={axisX + 54} y2={positioned.spotY} stroke="#e2e8f0" strokeDasharray="3,2" strokeWidth="1" />
            <rect x={axisX - 28} y={positioned.spotY - 9} width="56" height="18" rx="4" fill="#f8fafc" stroke="#38bdf8" strokeWidth="1" />
            <text x={axisX} y={positioned.spotY + 3.5} textAnchor="middle" fill="#0f172a" fontSize="10" fontWeight="800" fontFamily="JetBrains Mono">
              {spot.toFixed(2)}
            </text>
          </g>
        </svg>
      </div>

      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 8, fontSize: 10, gap: 8, flexWrap: "wrap" }}>
        <div>
          <div className="op-muted" style={{ fontSize: 9 }}>REFERÊNCIA</div>
          <div style={{ fontFamily: "JetBrains Mono" }}>
            {state.ticker === "SPY" || state.ticker === "SPX"
              ? `SPY ${(levels.spy_spot ?? spot).toFixed(2)} · SPX ${(levels.spx_spot ?? spot).toFixed(2)}`
              : state.ticker === "QQQ" || state.ticker === "NDX"
              ? `QQQ ${levels.qqq_spot.toFixed(2)} · NDX ${(levels.ndx_spot ?? spot).toFixed(2)}`
              : `${state.ticker} ${spot.toFixed(2)}`}
          </div>
        </div>
        <div>
          <div className="op-muted" style={{ fontSize: 9 }}>
            {state.ticker === "SPY" || state.ticker === "SPX"
              ? `RAZÃO ${state.unit}/CADEIA`
              : state.ticker === "QQQ" || state.ticker === "NDX"
              ? `RAZÃO ${state.unit}/CADEIA`
              : `ESCALA ${state.unit}`}
          </div>
          <div style={{ fontFamily: "JetBrains Mono" }}>{levels.ratio_nq_chain.toFixed(4)}</div>
        </div>
        <button type="button" className={`op-btn ${copied ? "active" : "primary"}`} onClick={handleCopyTv}>
          {copied ? "Copiado!" : "Copiar p/ TradingView"}
        </button>
      </div>
    </div>
  );
}
