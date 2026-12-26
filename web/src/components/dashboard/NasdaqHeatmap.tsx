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

interface SectorGroup {
  sector: string;
  avgPct: number;
  wSum: number;
  stocks: Array<{ ticker: string; weight: number; change_pct: number }>;
}

function SectorTreemapBox({ sec }: { sec: SectorGroup }) {
  const sorted = [...sec.stocks].sort((a, b) => (b.weight || 1) - (a.weight || 1));
  return (
    <div
      style={{
        flex: `${Math.max(10, Math.round(sec.wSum))} 1 0%`,
        minWidth: 0,
        background: "var(--bg-elevated)",
        border: "var(--border-subtle)",
        borderRadius: "4px",
        padding: "5px",
        display: "flex",
        flexDirection: "column",
        gap: "4px",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: "9.5px", gap: "4px" }}>
        <span style={{ color: "var(--text-secondary)", fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
          {sec.sector}
        </span>
        <span
          className="op-tabular"
          style={{
            color: sec.avgPct >= 0 ? "var(--color-up)" : "var(--color-down)",
            fontWeight: 600,
            whiteSpace: "nowrap",
          }}
        >
          {formatSignedPct(sec.avgPct)}
        </span>
      </div>

      <div
        style={{
          flex: 1,
          display: "grid",
          gridTemplateColumns: sorted.length <= 2 ? "1fr" : sorted.length <= 4 ? "1fr 1fr" : "repeat(3, minmax(0, 1fr))",
          gap: "2px",
          alignContent: "stretch",
        }}
      >
        {sorted.map((st, idx) => {
          const share = Math.max(0.1, st.weight || 1) / sec.wSum;
          const isLarge = idx === 0 && sorted.length > 3 && share >= 0.2;
          return (
            <div
              key={st.ticker}
              title={`${st.ticker}: ${formatSignedPct(st.change_pct)}`}
              style={{
                gridColumn: isLarge ? "span 2" : undefined,
                background: interpolateHeatColor(st.change_pct),
                border: "1px solid rgba(255,255,255,0.06)",
                borderRadius: "3px",
                padding: "3px 4px",
                display: "flex",
                flexDirection: "column",
                justifyContent: "center",
                alignItems: "center",
                minHeight: "26px",
                lineHeight: 1.1,
                overflow: "hidden",
              }}
            >
              <span style={{ fontSize: "9.5px", fontWeight: 700, color: "#f8fafc", whiteSpace: "nowrap" }}>
                {st.ticker}
              </span>
              <span className="op-tabular" style={{ fontSize: "8.5px", color: "rgba(248,250,252,0.88)", whiteSpace: "nowrap" }}>
                {formatSignedPct(st.change_pct)}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default function NasdaqHeatmap({ state }: { state: DashboardState }) {
  const rawItems = state.breadth?.heatmap ?? [];
  const coveragePct = state.breadth?.coverage_weight_pct ?? null;

  const { topRow, bottomRow } = useMemo(() => {
    const map = new Map<string, typeof rawItems>();
    for (const item of rawItems) {
      const sec = item.sector || "Outros";
      const list = map.get(sec) ?? [];
      list.push(item);
      map.set(sec, list);
    }

    const toGroup = (sector: string): SectorGroup | null => {
      const stocks = map.get(sector);
      if (!stocks || stocks.length === 0) return null;
      const wSum = stocks.reduce((a, b) => a + Math.max(0.1, b.weight || 1), 0) || 1;
      const avgPct =
        stocks.reduce((a, b) => a + (b.change_pct || 0) * Math.max(0.1, b.weight || 1), 0) / wSum;
      return { sector, avgPct, wSum, stocks };
    };

    const topNames = ["Tecnologia", "Semicondutores", "Comunicação"];
    const botNames = ["Cons. discricionário", "Cons. básico"];
    const top = topNames.map(toGroup).filter((x): x is SectorGroup => x !== null);
    const bot = botNames.map(toGroup).filter((x): x is SectorGroup => x !== null);
    for (const k of map.keys()) {
      if (!topNames.includes(k) && !botNames.includes(k)) {
        const g = toGroup(k);
        if (g) bot.push(g);
      }
    }
    return { topRow: top, bottomRow: bot };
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
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", paddingRight: "26px" }}>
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
            {Math.round(coveragePct)}% do índice
          </span>
        )}
      </div>

      {rawItems.length === 0 ? (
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
        <div style={{ display: "flex", flexDirection: "column", gap: "6px", flex: 1, minHeight: 0 }}>
          {topRow.length > 0 && (
            <div style={{ display: "flex", gap: "6px", flex: "2.2 1 0%", minHeight: 0 }}>
              {topRow.map((sec) => (
                <SectorTreemapBox key={sec.sector} sec={sec} />
              ))}
            </div>
          )}
          {bottomRow.length > 0 && (
            <div style={{ display: "flex", gap: "6px", flex: "1 1 0%", minHeight: 0 }}>
              {bottomRow.map((sec) => (
                <SectorTreemapBox key={sec.sector} sec={sec} />
              ))}
            </div>
          )}
        </div>
      )}

      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "6px", paddingTop: "4px", borderTop: "var(--border-subtle)" }}>
        {["-3%", "-2%", "-1%", "0%", "+1%", "+2%", "+3%"].map((lbl) => (
          <span
            key={lbl}
            className="op-tabular"
            style={{
              fontSize: "9px",
              color: lbl.startsWith("-") ? "var(--color-down)" : lbl.startsWith("+") ? "var(--color-up)" : "var(--text-muted)",
            }}
          >
            {lbl}
          </span>
        ))}
      </div>
    </div>
  );
}
