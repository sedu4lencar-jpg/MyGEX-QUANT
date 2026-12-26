import { useMemo, useState } from "react";
import type { DashboardState } from "../../api/dashboardTypes";
import { buildPanelViewModel, type SemanticTone } from "../../lib/panelViewModels";

function toneColor(tone: SemanticTone): string {
  switch (tone) {
    case "up":
      return "var(--color-up)";
    case "down":
      return "var(--color-down)";
    case "amber":
      return "var(--color-amber)";
    case "teal":
      return "var(--color-teal)";
    case "vol":
      return "var(--color-vol-wall)";
    default:
      return "var(--color-neutral)";
  }
}

export function KpiRibbon({
  state,
  unit: _unit,
  unitOptions: _unitOptions,
  onSelectUnit: _onSelectUnit,
}: {
  state: DashboardState;
  unit?: string;
  unitOptions?: string[];
  onSelectUnit?: (u: string) => void;
}) {
  const [priceMode, setPriceMode] = useState<"CFD" | "NQ">("NQ");
  const vm = useMemo(
    () => buildPanelViewModel(state, { priceMode }).kpis,
    [state, priceMode],
  );

  return (
    <div
      className="op-kpi-ribbon"
      style={{
        display: "grid",
        gridTemplateColumns: "repeat(6, minmax(0, 1fr))",
        gap: "8px",
      }}
    >
      {/* Card 1 — Preço do Ativo */}
      <div className="op-kpi-card" style={{ background: "var(--bg-card)", border: "var(--border-subtle)", borderRadius: "6px", padding: "10px 12px" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "6px", marginBottom: "4px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "6px", minWidth: 0 }}>
            <span style={{ fontSize: "10px", textTransform: "uppercase", letterSpacing: "0.06em", color: "var(--text-secondary)", whiteSpace: "nowrap" }}>
              {vm.asset.assetLabel}
            </span>
            <span
              className="op-tabular"
              style={{
                fontSize: "9.5px",
                fontWeight: 600,
                color: toneColor(vm.asset.liveTone),
                background: `${toneColor(vm.asset.liveTone)}18`,
                borderRadius: "4px",
                padding: "1px 5px",
                whiteSpace: "nowrap",
              }}
            >
              {vm.asset.liveStatus}
            </span>
          </div>
          <div style={{ display: "inline-flex", background: "var(--bg-elevated)", border: "var(--border-subtle)", borderRadius: "4px", padding: "1px" }}>
            {(["CFD", "NQ"] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setPriceMode(m)}
                style={{
                  fontSize: "9.5px",
                  padding: "1px 5px",
                  border: "none",
                  borderRadius: "3px",
                  cursor: "pointer",
                  background: priceMode === m ? "var(--border-strong)" : "transparent",
                  color: priceMode === m ? "var(--text-primary)" : "var(--text-secondary)",
                }}
              >
                {m}
              </button>
            ))}
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "baseline", gap: "8px", whiteSpace: "nowrap" }}>
          <span className="op-tabular" style={{ fontSize: "21px", fontWeight: 600, color: "var(--text-primary)" }}>
            {vm.asset.priceText}
          </span>
          <span className="op-tabular" style={{ fontSize: "11px", fontWeight: 600, color: toneColor(vm.asset.changeTone) }}>
            {vm.asset.changePctText}
          </span>
        </div>

        <div className="op-tabular" style={{ fontSize: "10px", color: "var(--text-secondary)", marginTop: "3px", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
          {vm.asset.vwapLine}
        </div>
        {vm.asset.basisLine && (
          <div className="op-tabular" style={{ fontSize: "9.5px", color: "var(--text-muted)", marginTop: "1px", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
            {vm.asset.basisLine}
          </div>
        )}
      </div>

      {/* Card 2 — Regime de Gamma */}
      <div className="op-kpi-card" style={{ background: "var(--bg-card)", border: "var(--border-subtle)", borderRadius: "6px", padding: "10px 12px" }}>
        <div style={{ fontSize: "10px", textTransform: "uppercase", letterSpacing: "0.06em", color: "var(--text-secondary)", marginBottom: "6px" }}>
          {vm.regime.header}
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: "6px", marginBottom: "4px" }}>
          <span
            className="op-tabular"
            style={{
              fontSize: "14px",
              fontWeight: 700,
              color: toneColor(vm.regime.badgeTone),
              background: `${toneColor(vm.regime.badgeTone)}18`,
              border: `1px solid ${toneColor(vm.regime.badgeTone)}44`,
              borderRadius: "4px",
              padding: "2px 8px",
              whiteSpace: "nowrap",
            }}
          >
            {vm.regime.badgeText}
          </span>
        </div>
        <div style={{ fontSize: "10.5px", color: "var(--text-secondary)", lineHeight: 1.3 }}>
          {vm.regime.description}
        </div>
      </div>

      {/* Card 3 — Distância ao Flip */}
      <div className="op-kpi-card" style={{ background: "var(--bg-card)", border: "var(--border-subtle)", borderRadius: "6px", padding: "10px 12px" }}>
        <div style={{ fontSize: "10px", textTransform: "uppercase", letterSpacing: "0.06em", color: "var(--text-secondary)", marginBottom: "4px" }}>
          {vm.flipDist.header}
        </div>
        <div className="op-tabular" style={{ fontSize: "21px", fontWeight: 600, color: toneColor(vm.flipDist.valueTone), whiteSpace: "nowrap" }}>
          {vm.flipDist.valueText}
        </div>
        <div className="op-tabular" style={{ fontSize: "10px", color: "var(--text-secondary)", marginTop: "4px", lineHeight: 1.3 }}>
          {vm.flipDist.subline}
        </div>
      </div>

      {/* Card 4 — Viés Macro */}
      <div className="op-kpi-card" style={{ background: "var(--bg-card)", border: "var(--border-subtle)", borderRadius: "6px", padding: "10px 12px" }}>
        <div style={{ fontSize: "10px", textTransform: "uppercase", letterSpacing: "0.06em", color: "var(--text-secondary)", marginBottom: "6px" }}>
          {vm.macroBias.header}
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: "3px" }}>
          {vm.macroBias.rows.map((r) => (
            <div key={r.windowLabel} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: "11px" }}>
              <span className="op-tabular" style={{ color: "var(--text-muted)" }}>{r.windowLabel}</span>
              <span className="op-tabular" style={{ fontWeight: 600, color: toneColor(r.tone) }}>
                {r.statusText}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Card 5 — Risk-On / Risk-Off */}
      <div className="op-kpi-card" style={{ background: "var(--bg-card)", border: "var(--border-subtle)", borderRadius: "6px", padding: "10px 12px" }}>
        <div style={{ fontSize: "10px", textTransform: "uppercase", letterSpacing: "0.06em", color: "var(--text-secondary)", marginBottom: "4px" }}>
          {vm.roro.header}
        </div>
        <div className="op-tabular" style={{ fontSize: "20px", fontWeight: 600, color: toneColor(vm.roro.tone), whiteSpace: "nowrap" }}>
          {vm.roro.valueText}
        </div>
        <div className="op-tabular" style={{ fontSize: "10px", color: "var(--text-secondary)", marginTop: "4px", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
          {vm.roro.subline}
        </div>
      </div>

      {/* Card 6 — Liderança Tech */}
      <div className="op-kpi-card" style={{ background: "var(--bg-card)", border: "var(--border-subtle)", borderRadius: "6px", padding: "10px 12px" }}>
        <div style={{ fontSize: "10px", textTransform: "uppercase", letterSpacing: "0.06em", color: "var(--text-secondary)", marginBottom: "4px" }}>
          {vm.techLead.header}
        </div>
        <div className="op-tabular" style={{ fontSize: "20px", fontWeight: 600, color: toneColor(vm.techLead.tone), whiteSpace: "nowrap" }}>
          {vm.techLead.valueText}
        </div>
        <div className="op-tabular" style={{ fontSize: "9.5px", color: "var(--text-secondary)", marginTop: "3px", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
          {vm.techLead.subline1}
        </div>
        <div style={{ fontSize: "10px", color: "var(--text-muted)", marginTop: "1px", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
          {vm.techLead.subline2}
        </div>
      </div>
    </div>
  );
}

export default KpiRibbon;
