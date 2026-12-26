import { useState } from "react";
import type { LatestCallVM, SemanticTone } from "../../lib/panelViewModels";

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

export function MarketCallStrip({ call }: { call: LatestCallVM }) {
  const [modalOpen, setModalOpen] = useState(false);

  return (
    <>
      <div className="op-call-strip">
        <div className="op-call-strip-meta">
          <span
            className="op-tabular"
            style={{
              fontSize: "10px",
              color: "var(--text-secondary)",
              background: "var(--bg-elevated)",
              border: "var(--border-subtle)",
              borderRadius: "4px",
              padding: "2px 6px",
              whiteSpace: "nowrap",
            }}
          >
            {call.tagLabel}
          </span>
          <span
            className="op-tabular"
            style={{
              fontSize: "10px",
              fontWeight: 600,
              color: toneColor(call.biasTone),
              border: `1px solid ${toneColor(call.biasTone)}44`,
              background: `${toneColor(call.biasTone)}14`,
              borderRadius: "4px",
              padding: "2px 6px",
              whiteSpace: "nowrap",
            }}
          >
            {call.biasLabel}
          </span>
        </div>

        <div className="op-call-strip-body">
          <div className="op-call-strip-headline">{call.headline}</div>
          <div className="op-call-strip-base">{call.baseLine}</div>
        </div>

        <button
          type="button"
          className="op-call-strip-link"
          onClick={() => setModalOpen(true)}
        >
          {call.ctaLabel}
        </button>
      </div>

      {modalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 60,
            background: "rgba(0,0,0,0.65)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "16px",
          }}
          onClick={() => setModalOpen(false)}
        >
          <div
            style={{
              background: "var(--bg-card)",
              border: "var(--border-strong)",
              borderRadius: "8px",
              maxWidth: "620px",
              width: "100%",
              padding: "16px 18px",
              color: "var(--text-primary)",
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                marginBottom: "10px",
              }}
            >
              <span className="op-tabular" style={{ fontSize: "11px", color: "var(--text-secondary)" }}>
                {call.tagLabel} · {call.biasLabel}
              </span>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                style={{
                  background: "var(--bg-elevated)",
                  border: "var(--border-subtle)",
                  color: "var(--text-secondary)",
                  borderRadius: "4px",
                  padding: "3px 8px",
                  fontSize: "11px",
                  cursor: "pointer",
                }}
              >
                Fechar
              </button>
            </div>
            <div style={{ fontSize: "13px", fontWeight: 600, marginBottom: "8px" }}>
              {call.headline}
            </div>
            <div style={{ fontSize: "12px", color: "var(--text-secondary)", marginBottom: "10px" }}>
              {call.baseLine}
            </div>
            <div style={{ fontSize: "12px", lineHeight: 1.5, whiteSpace: "pre-wrap" }}>
              {call.fullText}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
