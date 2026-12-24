import type { DashboardState } from "../../api/dashboardTypes";

interface Props {
  state: DashboardState;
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

export default function GexByExpiryMatrix({ state }: Props) {
  const mat = state.gex_by_expiry_matrix;
  if (!mat || !mat.rows.length) return null;

  const { dtes, rows } = mat;
  const maxAbs = Math.max(
    1,
    ...rows.flatMap((r) => dtes.map((d) => Math.abs(r.cells[String(d)] ?? 0)))
  );

  // Max absolute cell per DTE column for yellow highlight
  const maxStrikeByDte: Record<number, number> = {};
  for (const d of dtes) {
    let bestK = rows[0].strike;
    let bestV = -1;
    for (const r of rows) {
      const av = Math.abs(r.cells[String(d)] ?? 0);
      if (av > bestV) {
        bestV = av;
        bestK = r.strike;
      }
    }
    maxStrikeByDte[d] = bestK;
  }

  const badgeFor = (strike: number): { label: string; color: string } | null => {
    const lv = state.levels;
    const eq = (v: number | null) => v != null && Math.abs(v - strike) < 0.6;
    if (eq(lv.cw_0dte)) return { label: "CW-0", color: "#22c55e" };
    if (eq(lv.cw_14d)) return { label: "CW-14", color: "#16a34a" };
    if (eq(lv.gamma_flip)) return { label: "FLIP", color: "#f59e0b" };
    if (eq(lv.max_pain)) return { label: "MP", color: "#a855f7" };
    if (eq(lv.pw_0dte)) return { label: "PW-0", color: "#ef4444" };
    if (eq(lv.pw_14d)) return { label: "PW-14", color: "#dc2626" };
    return null;
  };

  return (
    <div className="op-card">
      <div className="op-card-header">
        <span className="op-drag-handle">
          <span className="op-drag-dots">⋮⋮</span> GEX por vencimento{" "}
          <span className="op-muted" style={{ fontWeight: 400, textTransform: "none" }}>
            GEX líquido de cada strike em cada vencimento ($ por 1%) · ±2.5% do preço · contorno = maior da coluna
          </span>
        </span>
      </div>
      <div style={{ overflowX: "auto" }}>
        <table className="op-table" style={{ borderCollapse: "separate", borderSpacing: "3px 2px" }}>
          <thead>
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
            {rows.map((r) => {
              const badge = badgeFor(r.strike);
              const isSpot = Math.abs(r.strike - state.kpis.spot) < 0.6;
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
