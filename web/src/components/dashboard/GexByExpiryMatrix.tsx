import { useState } from "react";
import type { DashboardState } from "../../api/dashboardTypes";

interface Props {
  state: DashboardState;
  unit?: string;
  unitOptions?: string[];
  onSelectUnit?: (u: string) => void;
}

const fmtGex = (v: number) => {
  if (Math.abs(v) < 1e3) return "0";
  const s = v >= 0 ? "+" : "-";
  const a = Math.abs(v);
  if (a >= 1e9) return `${s}${(a / 1e9).toFixed(1)}B`;
  if (a >= 1e6) return `${s}${(a / 1e6).toFixed(0)}M`;
  return `${s}${(a / 1e3).toFixed(0)}K`;
};

function cellBg(v: number, maxAbs: number, isMaxCol: boolean): React.CSSProperties {
  const ratio = Math.min(1, Math.abs(v) / Math.max(maxAbs, 1));
  const bg =
    v > 0
      ? `rgba(16, 110, 82, ${0.15 + ratio * 0.65})`
      : v < 0
      ? `rgba(153, 42, 36, ${0.15 + ratio * 0.65})`
      : "rgba(15, 23, 42, 0.4)";
  return {
    background: bg,
    border: isMaxCol ? "1px solid #f59e0b" : "1px solid #151d2b",
    borderRadius: 3,
    padding: "3px 6px",
    textAlign: "center",
    fontFamily: "JetBrains Mono",
    fontSize: 10,
    color: v >= 0 ? "#86efac" : "#fca5a5",
    fontWeight: isMaxCol ? 700 : 500,
  };
}

export default function GexByExpiryMatrix({ state, unit, unitOptions, onSelectUnit }: Props) {
  const [narrowZoom, setNarrowZoom] = useState(false);
  const mat = state.gex_by_expiry_matrix;
  if (!mat || !mat.rows.length) return null;

  const { dtes, rows: rawRows } = mat;
  const rows = narrowZoom
    ? rawRows.filter((r) => Math.abs(r.strike - state.kpis.spot) <= state.kpis.spot * 0.012)
    : rawRows;
  const displayRows = rows.length ? rows : rawRows;
  const maxAbs = Math.max(
    1,
    ...displayRows.flatMap((r) => dtes.map((d) => Math.abs(r.cells[String(d)] ?? 0)))
  );

  // Max absolute cell per DTE column for yellow highlight
  const maxStrikeByDte: Record<number, number> = {};
  for (const d of dtes) {
    let bestK = displayRows[0].strike;
    let bestV = -1;
    for (const r of displayRows) {
      const av = Math.abs(r.cells[String(d)] ?? 0);
      if (av > bestV) {
        bestV = av;
        bestK = r.strike;
      }
    }
    maxStrikeByDte[d] = bestK;
  }

  const maxTol = Math.max(0.6, state.kpis.spot * 0.0025);
  const nearestStrikeFor = (v: number | null): number | null => {
    if (v == null || !displayRows.length) return null;
    let bestK: number | null = null;
    let bestDiff = maxTol;
    for (const r of displayRows) {
      const diff = Math.abs(r.strike - v);
      if (diff <= bestDiff) {
        bestDiff = diff;
        bestK = r.strike;
      }
    }
    return bestK;
  };
  const spotStrike = nearestStrikeFor(state.kpis.spot);
  const cw0Strike = nearestStrikeFor(state.levels.cw_0dte);
  const cw14Strike = nearestStrikeFor(state.levels.cw_14d);
  const flipStrike = nearestStrikeFor(state.levels.gamma_flip);
  const mpStrike = nearestStrikeFor(state.levels.max_pain);
  const pw0Strike = nearestStrikeFor(state.levels.pw_0dte);
  const pw14Strike = nearestStrikeFor(state.levels.pw_14d);

  const badgeFor = (strike: number): { label: string; color: string } | null => {
    if (strike === cw0Strike) return { label: "CW-0", color: "#22c55e" };
    if (strike === cw14Strike) return { label: "CW-14", color: "#16a34a" };
    if (strike === flipStrike) return { label: "FLIP", color: "#f59e0b" };
    if (strike === mpStrike) return { label: "MP", color: "#a855f7" };
    if (strike === pw0Strike) return { label: "PW-0", color: "#ef4444" };
    if (strike === pw14Strike) return { label: "PW-14", color: "#dc2626" };
    return null;
  };

  return (
    <div className="op-card">
      <div className="op-card-header">
        <span className="op-drag-handle" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          <span className="op-drag-dots">⋮⋮</span> GEX por vencimento ({unit ?? state.unit}){" "}
          <span className="op-muted" style={{ fontWeight: 400, textTransform: "none" }}>
            ±{narrowZoom ? "1.2%" : "2.5%"} do preço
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
          <button type="button" className={`op-pill ${narrowZoom ? "active" : ""}`} onClick={() => setNarrowZoom(true)}>Zoom ±1.2%</button>
          <button type="button" className={`op-pill ${!narrowZoom ? "active" : ""}`} onClick={() => setNarrowZoom(false)}>±2.5%</button>
        </div>
      </div>
      <div style={{ overflow: "auto", maxHeight: 420 }}>
        <table className="op-table" style={{ borderCollapse: "separate", borderSpacing: "3px 2px" }}>
          <thead style={{ position: "sticky", top: 0, background: "#0f1521", zIndex: 2 }}>
            <tr>
              <th>Nível</th>
              <th>Preço</th>
              <th>Vol. 0DTE</th>
              {dtes.map((d) => (
                <th key={d} style={{ textAlign: "center" }}>{d === 0 ? "0DTE" : `${d}DTE`}</th>
              ))}
              <th style={{ textAlign: "center" }}>TOTAL</th>
            </tr>
          </thead>
          <tbody>
            {displayRows.map((r) => {
              const badge = badgeFor(r.strike);
              const isSpot = r.strike === spotStrike;
              return (
                <tr key={r.strike} style={isSpot ? { outline: "1px solid #38bdf8" } : undefined}>
                  <td style={{ width: 52 }}>
                    {badge && (
                      <span
                        style={{
                          fontSize: 8.5,
                          fontWeight: 700,
                          padding: "1px 4px",
                          borderRadius: 3,
                          border: `1px solid ${badge.color}`,
                          color: badge.color,
                        }}
                      >
                        {badge.label}
                      </span>
                    )}
                  </td>
                  <td style={{ fontWeight: isSpot ? 700 : 500, color: isSpot ? "#38bdf8" : "#e2e8f0" }}>
                    {r.strike.toFixed(2)}
                  </td>
                  <td style={{ background: "rgba(59, 130, 246, 0.14)", textAlign: "right", paddingRight: 6, borderRadius: 3 }}>
                    {r.vol_0dte.toLocaleString("pt-BR")}
                  </td>
                  {dtes.map((d) => {
                    const val = r.cells[String(d)] ?? 0;
                    const isMax = maxStrikeByDte[d] === r.strike && Math.abs(val) > 0;
                    return (
                      <td key={d} style={cellBg(val, maxAbs, isMax)}>
                        {fmtGex(val)}
                      </td>
                    );
                  })}
                  <td style={cellBg(r.total, maxAbs * 1.5, false)}>{fmtGex(r.total)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
