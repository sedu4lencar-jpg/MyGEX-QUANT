import type { FolegoResponse } from "../../api/dashboardTypes";

interface Props {
  data: FolegoResponse | null;
}

const BADGE_KEYS = ["DIV", "RSI", "MACD", "ADX", "ER", "ESTIC"] as const;

export default function FolegoPanel({ data }: Props) {
  const rows = data?.rows ?? [];
  const tired = rows.filter((r) => r.status === "cansado").map((r) => r.timeframe);
  const losing = rows.filter((r) => r.status === "perdendo fôlego").map((r) => r.timeframe);
  const summaryParts: string[] = [];
  if (tired.length) summaryParts.push(`Cansado em ${tired.join(", ")}`);
  if (losing.length) summaryParts.push(`perdendo fôlego em ${losing.join(", ")}`);
  const headline = summaryParts.length ? summaryParts.join("; ") : "Tendência com fôlego preservado";

  return (
    <div className="op-card">
      <div className="op-card-header">
        <span className="op-drag-handle">
          <span className="op-drag-dots">⋮⋮</span> Medidor de fôlego <span className="op-muted" style={{ fontWeight: 400, textTransform: "none" }}>mostra cansaço, não prevê reversão · candles fechados</span>
        </span>
        <span className="op-muted">{data?.ticker ?? "NDX"}</span>
      </div>
      <div style={{ fontSize: 11.5, fontWeight: 700, color: tired.length ? "#fbbf24" : "#4ade80", marginBottom: 6 }}>
        {headline}
      </div>
      <div style={{ overflowX: "auto", flex: 1 }}>
        <table className="op-table">
          <thead>
            <tr>
              <th>TEMPO</th>
              <th>MOVIMENTO</th>
              <th>FÔLEGO</th>
              <th>SINAIS</th>
              <th>RSI</th>
              <th>NOVA MÁX./MÍN. EM 6 C</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const stCls =
                r.status === "com fôlego" ? "ok" : r.status === "perdendo fôlego" ? "warn" : "on";
              const isUp = r.phrase.includes("alta");
              return (
                <tr key={r.timeframe}>
                  <td style={{ fontWeight: 700 }}>{r.timeframe}</td>
                  <td>
                    <span className={isUp ? "op-pos" : "op-neg"}>{isUp ? "▲ alta" : "▼ baixa"}</span>{" "}
                    <span className="op-muted">· {r.candles} c</span>
                  </td>
                  <td>
                    <span className={`op-badge ${stCls}`}>
                      {r.status} {r.active_count}/6
                    </span>
                  </td>
                  <td>
                    <div style={{ display: "flex", gap: 4, flexWrap: "nowrap", whiteSpace: "nowrap" }}>
                      {BADGE_KEYS.map((b) => (
                        <span key={b} className={`op-badge ${r.badges[b] ? "on" : ""}`}>
                          {b}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td style={{ fontWeight: 700 }}>{r.rsi.toFixed(0)}</td>
                  <td>
                    <span className={r.new_extreme_6c_pct >= 55 ? "op-pos" : r.new_extreme_6c_pct <= 35 ? "op-neg" : "op-warn"}>
                      {r.new_extreme_6c_pct.toFixed(0)}%
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
