import { useState } from "react";
import type { DashboardState } from "../../api/dashboardTypes";

interface Props {
  state: DashboardState;
}

function tileBg(chg: number): string {
  const a = Math.abs(chg);
  if (a < 0.22) return "#2f3946";
  const c = Math.max(-3, Math.min(3, chg));
  const t = Math.abs(c) / 3;
  if (c >= 0) return `rgba(19, 94, 88, ${0.55 + t * 0.45})`;
  return `rgba(139, 34, 34, ${0.55 + t * 0.45})`;
}

export default function NasdaqHeatmap({ state }: Props) {
  const [hovered, setHovered] = useState<{ ticker: string; sector: string; weight: number; change_pct: number } | null>(null);
  const items = state.breadth.heatmap;
  const bySec = (name: string) => items.filter((i) => i.sector === name);
  const secRet = (name: string) => state.breadth.sectors.find((s) => s.sector === name)?.day_pct ?? 0;

  const renderTile = (t: { ticker: string; sector: string; weight: number; change_pct: number }, big = false) => (
    <div
      key={t.ticker}
      onMouseEnter={() => setHovered(t)}
      onMouseLeave={() => setHovered(null)}
      style={{
        background: tileBg(t.change_pct),
        border: hovered?.ticker === t.ticker ? "1px solid #38bdf8" : "1px solid #0b0e14",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        padding: 3,
        fontFamily: "JetBrains Mono",
        overflow: "hidden",
        cursor: "pointer",
      }}
    >
      <span style={{ fontSize: big ? 13 : 10, fontWeight: 700, color: "#f8fafc" }}>{t.ticker}</span>
      <span style={{ fontSize: big ? 11 : 9, color: Math.abs(t.change_pct) < 0.22 ? "#cbd5e1" : t.change_pct >= 0 ? "#86efac" : "#fca5a5" }}>
        {t.change_pct >= 0 ? `+${t.change_pct.toFixed(2)}%` : `${t.change_pct.toFixed(2)}%`}
      </span>
    </div>
  );

  const tech = bySec("Tecnologia");
  const semis = bySec("Semis");
  const comm = bySec("Comunicação");
  const disc = bySec("Cons. discricionário");
  const bas = bySec("Cons. básico");

  return (
    <div className="op-card" style={{ overflow: "auto" }}>
      <div className="op-card-header">
        <span className="op-drag-handle">
          <span className="op-drag-dots">⋮⋮</span> Mapa de calor · Nasdaq 100 · 29 ações
        </span>
        <span className="op-muted" style={{ fontFamily: "JetBrains Mono", fontSize: 10 }}>
          {hovered
            ? `${hovered.ticker} (${hovered.sector}) · peso ${hovered.weight.toFixed(1)}% · ${hovered.change_pct >= 0 ? "+" : ""}${hovered.change_pct.toFixed(2)}%`
            : `${state.breadth.coverage_weight_pct.toFixed(0)}% do índice${state.breadth.weighted_avg_pct != null ? ` · média ponderada ${state.breadth.weighted_avg_pct >= 0 ? "+" : ""}${state.breadth.weighted_avg_pct.toFixed(2)}%` : ""}`}
        </span>
      </div>

      {/* Proportional 3-column sector treemap */}
      <div className="op-heatmap-cols">
        {/* Col 1: Tecnologia */}
        <div style={{ display: "flex", flexDirection: "column", gap: 1 }}>
          <div style={{ fontSize: 9.5, color: "#8b9bb4" }}>
            Tecnologia <span className={secRet("Tecnologia") >= 0 ? "op-pos" : "op-neg"}>{secRet("Tecnologia").toFixed(2)}%</span>
          </div>
          <div style={{ display: "grid", gridTemplateRows: "1.3fr 1.2fr 0.9fr", gap: 1, flex: 1 }}>
            {tech[0] && renderTile(tech[0], true)}
            {tech[1] && renderTile(tech[1], true)}
            <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 1 }}>
              {tech.slice(2).map((t) => renderTile(t, false))}
            </div>
          </div>
        </div>

        {/* Col 2: Semis + Cons. discricionário */}
        <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 1, flex: 1.5 }}>
            <div style={{ fontSize: 9.5, color: "#8b9bb4" }}>
              Semicondutores <span className={secRet("Semis") >= 0 ? "op-pos" : "op-neg"}>{secRet("Semis").toFixed(2)}%</span>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "1.3fr 1fr", gap: 1, flex: 1 }}>
              {semis[0] && renderTile(semis[0], true)}
              {semis[1] && renderTile(semis[1], true)}
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 1, flex: 0.9 }}>
              {semis.slice(2).map((t) => renderTile(t, false))}
            </div>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 1, flex: 0.8 }}>
            <div style={{ fontSize: 9.5, color: "#8b9bb4" }}>
              Cons. discricionário <span className={secRet("Cons. discricionário") >= 0 ? "op-pos" : "op-neg"}>{secRet("Cons. discricionário").toFixed(2)}%</span>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 0.7fr", gap: 1, flex: 1 }}>
              {disc.map((t, i) => renderTile(t, i < 2))}
            </div>
          </div>
        </div>

        {/* Col 3: Comunicação + Cons. básico */}
        <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 1, flex: 1.3 }}>
            <div style={{ fontSize: 9.5, color: "#8b9bb4" }}>
              Comunicação <span className={secRet("Comunicação") >= 0 ? "op-pos" : "op-neg"}>{secRet("Comunicação").toFixed(2)}%</span>
            </div>
            <div style={{ display: "grid", gridTemplateRows: "1fr 1fr 0.6fr", gap: 1, flex: 1 }}>
              {comm.map((t, i) => renderTile(t, i < 2))}
            </div>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 1, flex: 0.9 }}>
            <div style={{ fontSize: 9.5, color: "#8b9bb4" }}>
              Cons. básico <span className={secRet("Cons. básico") >= 0 ? "op-pos" : "op-neg"}>{secRet("Cons. básico").toFixed(2)}%</span>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 1, flex: 1 }}>
              {bas.map((t) => renderTile(t, false))}
            </div>
          </div>
        </div>
      </div>

      {/* Color scale legend */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: 2, marginTop: 6, fontSize: 9, fontFamily: "JetBrains Mono", textAlign: "center" }}>
        {["-3%", "-2%", "-1%", "0%", "+1%", "+2%", "+3%"].map((lbl, idx) => (
          <div
            key={lbl}
            style={{
              background: idx < 3 ? `rgba(127,29,29,${0.9 - idx * 0.2})` : idx === 3 ? "#1e293b" : `rgba(20,83,75,${0.3 + (idx - 3) * 0.2})`,
              padding: "2px 0",
              borderRadius: 2,
            }}
          >
            {lbl}
          </div>
        ))}
      </div>
    </div>
  );
}
