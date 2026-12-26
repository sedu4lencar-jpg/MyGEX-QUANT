import { useMemo } from "react";
import type { DashboardState } from "../../api/dashboardTypes";
import { formatSignedPct } from "../../lib/panelViewModels";

function interpolateHeatColor(pct: number): string {
  const clamped = Math.max(-3, Math.min(3, pct));
  if (Math.abs(clamped) < 0.05) return "#1e2530";
  const t = Math.abs(clamped) / 3;
  if (clamped > 0) {
    const r = Math.round(18 + (22 - 18) * t);
    const g = Math.round(51 + (163 - 51) * t);
    const b = Math.round(38 + (74 - 38) * t);
    return `rgb(${r}, ${g}, ${b})`;
  }
  const r = Math.round(59 + (220 - 59) * t);
  const g = Math.round(25 + (38 - 25) * t);
  const b = Math.round(32 + (38 - 32) * t);
  return `rgb(${r}, ${g}, ${b})`;
}

const SECTOR_ORDER = [
  "Tecnologia",
  "Semicondutores",
  "Cons. discricionário",
  "Comunicação",
  "Cons. básico",
];

export default function NasdaqHeatmap({ state }: { state: DashboardState }) {
  const rawItems = state.breadth?.heatmap ?? [];
  const coveragePct = state.breadth?.coverage_weight_pct ?? null;

  const sectors = useMemo(() => {
    const map = new Map<string, typeof rawItems>();
    for (const item of rawItems) {
      const sec = item.sector || "Outros";
      const list = map.get(sec) ?? [];
      list.push(item);
      map.set(sec, list);
    }
    const orderedKeys = [
      ...SECTOR_ORDER.filter((k) => map.has(k)),
      ...[...map.keys()].filter((k) => !SECTOR_ORDER.includes(k)),
    ];
    return orderedKeys.map((sector) => {
      const stocks = map.get(sector) ?? [];
      const wSum = stocks.reduce((a, b) => a + Math.max(0.1, b.weight || 1), 0) || 1;
      const avgPct =
        stocks.reduce((a, b) => a + (b.change_pct || 0) * Math.max(0.1, b.weight || 1), 0) / wSum;
      return { sector, avgPct, stocks, wSum };
    });
  }, [rawItems]);

  return (
    <div
      style={{
        background: "var(--bg-card)",
        border: "var(--border-subtle)",
        borderRadius: "6px",
        padding: "10px 12px",
        display: "flex",
        flexDirection: "column",
        gap: "8px",
        height: "100%",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
        <div>
          <span style={{ fontSize: "11px", fontWeight: 600, color: "var(--text-primary)" }}>
            Mapa de calor · Nasdaq 100
          </span>
          <span className="op-tabular" style={{ fontSize: "10px", color: "var(--text-muted)", marginLeft: "6px" }}>
            {rawItems.length > 0 ? `${rawItems.length} ações` : "sem feed"}
          </span>
        </div>
        {coveragePct != null && (
          <span className="op-tabular" style={{ fontSize: "10px", color: "var(--text-secondary)" }}>
            {Math.round(coveragePct)}% índice
          </span>
        )}
      </div>

      {sectors.length === 0 ? (
        <div
          style={{
            flex: 1,
            minHeight: "220px",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            fontSize: "11px",
            color: "var(--text-muted)",
            background: "var(--bg-elevated)",
            borderRadius: "4px",
          }}
        >
          sem feed de componentes do índice
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: "8px", flex: 1 }}>
          {sectors.map((sec) => (
            <div key={sec.sector} style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: "10px" }}>
                <span style={{ color: "var(--text-secondary)", fontWeight: 600 }}>{sec.sector}</span>
                <span
                  className="op-tabular"
                  style={{
                    color: sec.avgPct >= 0 ? "var(--color-up)" : "var(--color-down)",
                    fontWeight: 600,
                  }}
                >
                  {formatSignedPct(sec.avgPct)}
                </span>
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: "3px" }}>
                {sec.stocks.map((st) => {
                  const share = Math.max(0.1, st.weight || 1) / sec.wSum;
                  const basisPct = Math.max(18, Math.min(48, Math.round(share * 180)));
                  const showPct = basisPct >= 22;
                  return (
                    <div
                      key={st.ticker}
                      title={`${st.ticker}: ${formatSignedPct(st.change_pct)}`}
                      style={{
                        flex: `1 1 ${basisPct}%`,
                        minWidth: "52px",
                        background: interpolateHeatColor(st.change_pct),
                        border: "1px solid rgba(255,255,255,0.06)",
                        borderRadius: "4px",
                        padding: "5px 6px",
                        display: "flex",
                        flexDirection: "column",
                        justifyContent: "center",
                        alignItems: "center",
                        lineHeight: 1.15,
                      }}
                    >
                      <span style={{ fontSize: "10px", fontWeight: 700, color: "#f8fafc" }}>
                        {st.ticker}
                      </span>
                      {showPct && (
                        <span className="op-tabular" style={{ fontSize: "9.5px", color: "rgba(248,250,252,0.88)" }}>
                          {formatSignedPct(st.change_pct)}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", paddingTop: "4px", borderTop: "var(--border-subtle)" }}>
        <span className="op-tabular" style={{ fontSize: "9px", color: "var(--color-down)" }}>-3%</span>
        <div
          style={{
            flex: 1,
            height: "5px",
            borderRadius: "3px",
            background: "linear-gradient(90deg, #dc2626 0%, #3b1920 35%, #1e2530 50%, #123326 65%, #16a34a 100%)",
          }}
        />
        <span className="op-tabular" style={{ fontSize: "9px", color: "var(--color-up)" }}>+3%</span>
      </div>
    </div>
  );
}
