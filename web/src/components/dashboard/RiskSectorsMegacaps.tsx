import { useMemo } from "react";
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

function SemicircleGauge({
  needleAngleDeg,
  score,
  classification,
  tone,
}: {
  needleAngleDeg: number;
  score: number;
  classification: string;
  tone: SemanticTone;
}) {
  const rad = ((needleAngleDeg - 90) * Math.PI) / 180;
  const cx = 80;
  const cy = 74;
  const r = 52;
  const nx = cx + r * Math.cos(rad);
  const ny = cy + r * Math.sin(rad);

  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
      <svg viewBox="0 0 160 88" style={{ width: "148px", height: "82px", overflow: "visible" }}>
        {/* Red segment (-90 to -27 deg) */}
        <path
          d="M 24 74 A 56 56 0 0 1 54.6 24.1"
          fill="none"
          stroke="var(--color-down)"
          strokeWidth="8"
          strokeLinecap="round"
          opacity="0.85"
        />
        {/* Neutral segment (-27 to +27 deg) */}
        <path
          d="M 59 22.1 A 56 56 0 0 1 101 22.1"
          fill="none"
          stroke="var(--color-neutral)"
          strokeWidth="8"
          strokeLinecap="round"
          opacity="0.55"
        />
        {/* Green segment (+27 to +90 deg) */}
        <path
          d="M 105.4 24.1 A 56 56 0 0 1 136 74"
          fill="none"
          stroke="var(--color-up)"
          strokeWidth="8"
          strokeLinecap="round"
          opacity="0.85"
        />
        {/* Needle */}
        <line
          x1={cx}
          y1={cy}
          x2={nx}
          y2={ny}
          stroke="var(--text-primary)"
          strokeWidth="2.2"
          strokeLinecap="round"
        />
        <circle cx={cx} cy={cy} r="4" fill="var(--text-primary)" />
      </svg>
      <div className="op-tabular" style={{ fontSize: "14px", fontWeight: 700, color: toneColor(tone), marginTop: "-6px" }}>
        {score > 0 ? `+${score}` : score} {classification}
      </div>
    </div>
  );
}

export default function RiskSectorsMegacaps({ state }: { state: DashboardState }) {
  const vm = useMemo(() => buildPanelViewModel(state), [state]);
  const { roroPanel, sectorsPanel, megacapsPanel } = vm;

  return (
    <section style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
      <div style={{ display: "flex", alignItems: "baseline", gap: "8px", flexWrap: "wrap" }}>
        <span className="op-section-title">RISCO, SETORES E MEGACAPS</span>
        <span style={{ fontSize: "10px", color: "var(--text-secondary)" }}>
          setores = índice sintético das ações do índice que chegam no feed · % desde o fechamento anterior · só no pregão regular
        </span>
      </div>

      <div
        className="op-risk-grid"
        style={{
          display: "grid",
          gridTemplateColumns: "28fr 40fr 32fr",
          gap: "8px",
        }}
      >
        {/* Coluna 1 — Risk-on / Risk-off */}
        <div
          style={{
            background: "var(--bg-card)",
            border: "var(--border-subtle)",
            borderRadius: "6px",
            padding: "10px 12px",
            display: "flex",
            flexDirection: "column",
            gap: "8px",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <span style={{ fontSize: "11px", fontWeight: 600, color: "var(--text-primary)" }}>
              {roroPanel.header}
            </span>
            <span
              className="op-tabular"
              style={{
                fontSize: "9.5px",
                fontWeight: 600,
                color: toneColor(roroPanel.liveTone),
                background: `${toneColor(roroPanel.liveTone)}18`,
                borderRadius: "4px",
                padding: "1px 6px",
              }}
            >
              {roroPanel.liveBadge}
            </span>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "auto 1fr", gap: "10px", alignItems: "center" }}>
            <div style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
              <SemicircleGauge
                needleAngleDeg={roroPanel.needleAngleDeg}
                score={roroPanel.score}
                classification={roroPanel.classification}
                tone={roroPanel.tone}
              />
              <span className="op-tabular" style={{ fontSize: "9.5px", color: "var(--text-secondary)", marginTop: "2px" }}>
                {roroPanel.subline}
              </span>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: "4px", minWidth: 0 }}>
              <div
                className="op-tabular"
                style={{
                  display: "grid",
                  gridTemplateColumns: "1.4fr 0.9fr 0.9fr 1fr 0.7fr",
                  fontSize: "9px",
                  color: "var(--text-muted)",
                  textTransform: "uppercase",
                }}
              >
                <span>ativo</span>
                <span style={{ textAlign: "right" }}>15m</span>
                <span style={{ textAlign: "right" }}>D1</span>
                <span />
                <span style={{ textAlign: "right" }}>peso</span>
              </div>

              {roroPanel.rows.map((r) => (
                <div
                  key={r.key}
                  className="op-tabular"
                  style={{
                    display: "grid",
                    gridTemplateColumns: "1.4fr 0.9fr 0.9fr 1fr 0.7fr",
                    alignItems: "center",
                    fontSize: "10.5px",
                    gap: "4px",
                  }}
                >
                  <span style={{ color: "var(--text-primary)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                    {r.label}
                  </span>
                  <span style={{ textAlign: "right", color: "var(--text-secondary)" }}>{r.shortDeltaText}</span>
                  <span style={{ textAlign: "right", color: "var(--text-secondary)" }}>{r.d1DeltaText}</span>
                  <div style={{ height: "4px", background: "var(--bg-elevated)", borderRadius: "2px", overflow: "hidden" }}>
                    <div
                      style={{
                        width: `${r.barPct}%`,
                        height: "100%",
                        background: toneColor(r.tone),
                      }}
                    />
                  </div>
                  <span style={{ textAlign: "right", fontWeight: 600, color: toneColor(r.tone) }}>
                    {r.weightText}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Coluna 2 — Setores do Nasdaq */}
        <div
          style={{
            background: "var(--bg-card)",
            border: "var(--border-subtle)",
            borderRadius: "6px",
            padding: "10px 12px",
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
            gap: "6px",
          }}
        >
          <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "8px" }}>
            <div>
              <div style={{ fontSize: "11px", fontWeight: 600, color: "var(--text-primary)" }}>
                {sectorsPanel.header}
              </div>
              <div style={{ fontSize: "9.5px", color: "var(--text-muted)" }}>
                {sectorsPanel.description}
              </div>
            </div>
            <span
              className="op-tabular"
              style={{
                fontSize: "9.5px",
                fontWeight: 600,
                color: sectorsPanel.marketOpen ? "var(--color-up)" : "var(--text-secondary)",
                background: sectorsPanel.marketOpen ? "#22c55e18" : "var(--bg-elevated)",
                border: "var(--border-subtle)",
                borderRadius: "4px",
                padding: "1px 6px",
                whiteSpace: "nowrap",
              }}
            >
              {sectorsPanel.marketStatusLabel}
            </span>
          </div>

          {sectorsPanel.closedNotice && (
            <div style={{ fontSize: "10px", color: "var(--color-amber)" }}>
              {sectorsPanel.closedNotice}
            </div>
          )}

          <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
            <div
              className="op-tabular"
              style={{
                display: "grid",
                gridTemplateColumns: "1.6fr 0.8fr 0.8fr 0.9fr",
                fontSize: "9px",
                color: "var(--text-muted)",
                textTransform: "uppercase",
              }}
            >
              <span>SETOR</span>
              <span style={{ textAlign: "right" }}>DIA</span>
              <span style={{ textAlign: "right" }}>15M</span>
              <span style={{ textAlign: "right" }}>PTS NQ</span>
            </div>

            {sectorsPanel.rows.map((s) => (
              <div
                key={s.name}
                className="op-tabular"
                style={{
                  display: "grid",
                  gridTemplateColumns: "1.6fr 0.8fr 0.8fr 0.9fr",
                  alignItems: "center",
                  fontSize: "11px",
                }}
              >
                <span style={{ display: "flex", alignItems: "center", gap: "6px", color: "var(--text-primary)" }}>
                  <span style={{ width: "7px", height: "7px", borderRadius: "999px", background: s.color, flexShrink: 0 }} />
                  {s.name}
                </span>
                <span style={{ textAlign: "right", fontWeight: 600, color: toneColor(s.dayTone) }}>{s.dayPctText}</span>
                <span style={{ textAlign: "right", color: toneColor(s.m15Tone) }}>{s.m15Text}</span>
                <span style={{ textAlign: "right", fontWeight: 600, color: toneColor(s.ptsNqTone) }}>{s.ptsNqText}</span>
              </div>
            ))}
          </div>

          <div className="op-tabular" style={{ fontSize: "10px", color: "var(--text-secondary)", borderTop: "var(--border-subtle)", paddingTop: "5px" }}>
            {sectorsPanel.footerText}
          </div>
        </div>

        {/* Coluna 3 — Megacaps */}
        <div
          style={{
            background: "var(--bg-card)",
            border: "var(--border-subtle)",
            borderRadius: "6px",
            padding: "10px 12px",
            display: "flex",
            flexDirection: "column",
            gap: "8px",
          }}
        >
          <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "8px" }}>
            <div>
              <div style={{ fontSize: "11px", fontWeight: 600, color: "var(--text-primary)" }}>
                {megacapsPanel.header}
              </div>
              <div style={{ fontSize: "9.5px", color: "var(--text-muted)" }}>
                {megacapsPanel.description}
              </div>
            </div>
            <span className="op-tabular" style={{ fontSize: "10.5px", fontWeight: 600, color: "var(--text-primary)", whiteSpace: "nowrap" }}>
              {megacapsPanel.counterText}
            </span>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "6px" }}>
            <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
              {megacapsPanel.col1.map((m) => (
                <div
                  key={m.ticker}
                  style={{
                    background: "var(--bg-elevated)",
                    border: "var(--border-subtle)",
                    borderRadius: "4px",
                    padding: "5px 8px",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                  }}
                >
                  <div>
                    <div style={{ fontSize: "11px", fontWeight: 600, color: "var(--text-primary)" }}>{m.ticker}</div>
                    <div className="op-tabular" style={{ fontSize: "9.5px", color: toneColor(m.m15Tone) }}>{m.m15Text}</div>
                  </div>
                  <div className="op-tabular" style={{ fontSize: "11.5px", fontWeight: 600, color: toneColor(m.dayTone) }}>
                    {m.dayPctText}
                  </div>
                </div>
              ))}
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
              {megacapsPanel.col2.map((m) => (
                <div
                  key={m.ticker}
                  style={{
                    background: "var(--bg-elevated)",
                    border: "var(--border-subtle)",
                    borderRadius: "4px",
                    padding: "5px 8px",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                  }}
                >
                  <div>
                    <div style={{ fontSize: "11px", fontWeight: 600, color: "var(--text-primary)" }}>{m.ticker}</div>
                    <div className="op-tabular" style={{ fontSize: "9.5px", color: toneColor(m.m15Tone) }}>{m.m15Text}</div>
                  </div>
                  <div className="op-tabular" style={{ fontSize: "11.5px", fontWeight: 600, color: toneColor(m.dayTone) }}>
                    {m.dayPctText}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
