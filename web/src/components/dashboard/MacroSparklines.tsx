import { useMemo } from "react";
import type { DashboardState, SparklineSeries } from "../../api/dashboardTypes";
import { buildMacroSparkCards, type MacroSparkCardVM } from "../../lib/panelViewModels";

function formatTimeHHMM(tsSec: number): string {
  try {
    const d = new Date(tsSec * 1000);
    return d.toLocaleTimeString("pt-BR", {
      timeZone: "America/Sao_Paulo",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}

function SparkCard({ card }: { card: MacroSparkCardVM }) {
  const strokeColor =
    card.windowTone === "up" ? "var(--color-up)" : "var(--color-down)";

  const chart = useMemo(() => {
    const pts = card.points;
    if (pts.length < 2) return null;
    const vals = pts.map((p) => p.value);
    const min = Math.min(...vals);
    const max = Math.max(...vals);
    const span = max - min || 1e-6;
    const w = 210;
    const h = 64;
    const padX = 4;
    const padY = 6;
    const coords = pts.map((p, idx) => {
      const x = padX + (idx / (pts.length - 1)) * (w - padX * 2);
      const y = padY + (1 - (p.value - min) / span) * (h - padY * 2);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    });
    const tFirst = formatTimeHHMM(pts[0].time);
    const tMid = formatTimeHHMM(pts[Math.floor(pts.length / 2)].time);
    const tLast = formatTimeHHMM(pts[pts.length - 1].time);
    return {
      w,
      h,
      path: `M ${coords.join(" L ")}`,
      lastY: Number(coords[coords.length - 1].split(",")[1]),
      minLabel: min.toFixed(card.key === "USDJPY" ? 2 : 2),
      maxLabel: max.toFixed(card.key === "USDJPY" ? 2 : 2),
      tFirst,
      tMid,
      tLast,
    };
  }, [card.points, card.key]);

  return (
    <div
      style={{
        background: "var(--bg-card)",
        border: "var(--border-subtle)",
        borderRadius: "6px",
        padding: "10px 12px",
        display: "flex",
        flexDirection: "column",
        gap: "4px",
        minWidth: 0,
      }}
    >
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: "6px" }}>
        <div style={{ minWidth: 0 }}>
          <span style={{ fontSize: "11px", fontWeight: 600, color: "var(--text-primary)", marginRight: "6px" }}>
            {card.label}
          </span>
          <span style={{ fontSize: "9.5px", color: "var(--text-muted)" }}>
            {card.description}
          </span>
        </div>
        {card.lastValueText && (
          <span className="op-tabular" style={{ fontSize: "12px", fontWeight: 600, color: "var(--text-primary)", whiteSpace: "nowrap" }}>
            {card.lastValueText}
          </span>
        )}
      </div>

      <div className="op-tabular" style={{ fontSize: "10px", color: "var(--text-secondary)", display: "flex", gap: "10px" }}>
        <span>15m {card.delta15mText}</span>
        <span>D1 {card.deltaD1Text}</span>
      </div>

      {card.hasData && chart ? (
        <div style={{ position: "relative", marginTop: "2px" }}>
          <div style={{ display: "flex", alignItems: "stretch", gap: "4px" }}>
            <svg viewBox={`0 0 ${chart.w} ${chart.h}`} style={{ width: "100%", height: "64px", display: "block" }}>
              <path
                d={chart.path}
                fill="none"
                stroke={strokeColor}
                strokeWidth="1.6"
                strokeLinejoin="round"
                strokeLinecap="round"
              />
              <circle
                cx={chart.w - 4}
                cy={chart.lastY}
                r="2.5"
                fill={strokeColor}
              />
            </svg>
            <div
              className="op-tabular"
              style={{
                display: "flex",
                flexDirection: "column",
                justifyContent: "space-between",
                fontSize: "9px",
                color: "var(--text-muted)",
                textAlign: "right",
                minWidth: "38px",
              }}
            >
              <span>{chart.maxLabel}</span>
              {card.lastValueText && (
                <span
                  style={{
                    background: "var(--bg-elevated)",
                    border: "var(--border-subtle)",
                    color: strokeColor,
                    borderRadius: "3px",
                    padding: "0 3px",
                    fontWeight: 600,
                  }}
                >
                  {card.lastValueText}
                </span>
              )}
              <span>{chart.minLabel}</span>
            </div>
          </div>
          <div
            className="op-tabular"
            style={{
              display: "flex",
              justifyContent: "space-between",
              fontSize: "9px",
              color: "var(--text-muted)",
              marginTop: "2px",
            }}
          >
            <span>{chart.tFirst}</span>
            <span>{chart.tMid}</span>
            <span>{chart.tLast}</span>
          </div>
        </div>
      ) : (
        <div
          style={{
            height: "64px",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            fontSize: "10.5px",
            color: "var(--text-muted)",
            background: "var(--bg-elevated)",
            borderRadius: "4px",
          }}
        >
          {card.emptyReason}
        </div>
      )}
    </div>
  );
}

export default function MacroSparklines({
  data,
  macroDirection,
  windowVal,
  liveMode = true,
  onChangeWindow,
}: {
  data: SparklineSeries | null;
  macroDirection?: DashboardState["macro_direction"] | null;
  windowVal: "1h" | "4h" | "24h";
  liveMode: boolean;
  onChangeWindow: (w: "1h" | "4h" | "24h", live: boolean) => void;
}) {
  const cards = useMemo(
    () => buildMacroSparkCards(data?.series, macroDirection),
    [data, macroDirection],
  );

  return (
    <section style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "8px" }}>
        <div style={{ display: "flex", alignItems: "baseline", gap: "8px", flexWrap: "wrap" }}>
          <span className="op-section-title">DÓLAR, JUROS E VIX</span>
          <span style={{ fontSize: "10px", color: "var(--text-secondary)" }}>
            linha por minuto · juros invertidos do preço do T-Note (subindo = juro subindo)
          </span>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "6px", paddingRight: "26px" }}>
          <div style={{ display: "inline-flex", background: "var(--bg-elevated)", border: "var(--border-subtle)", borderRadius: "4px", padding: "1px" }}>
            {(["1h", "4h", "24h"] as const).map((w) => (
              <button
                key={w}
                type="button"
                onClick={() => onChangeWindow(w, liveMode)}
                style={{
                  fontSize: "10px",
                  padding: "2px 7px",
                  border: "none",
                  borderRadius: "3px",
                  cursor: "pointer",
                  background: windowVal === w ? "var(--border-strong)" : "transparent",
                  color: windowVal === w ? "var(--text-primary)" : "var(--text-secondary)",
                }}
              >
                {w}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => onChangeWindow(windowVal, !liveMode)}
            className="op-tabular"
            style={{
              fontSize: "9.5px",
              fontWeight: 600,
              border: "none",
              cursor: "pointer",
              color: liveMode ? "var(--color-up)" : "var(--color-amber)",
              background: liveMode ? "#22c55e18" : "#f59e0b18",
              borderRadius: "4px",
              padding: "2px 6px",
            }}
          >
            {liveMode ? "AO VIVO" : "ATRASADO"}
          </button>
        </div>
      </div>

      <div
        className="op-spark-grid"
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(5, minmax(0, 1fr))",
          gap: "8px",
        }}
      >
        {cards.map((card) => (
          <SparkCard key={card.key} card={card} />
        ))}
      </div>
    </section>
  );
}
