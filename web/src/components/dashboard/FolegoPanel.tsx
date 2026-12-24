import type { FolegoResponse } from "../../api/dashboardTypes";

interface Props {
  data: FolegoResponse | null;
}

const BADGE_KEYS = ["DIV", "RSI", "MACD", "ADX", "ER", "ESTIC"] as const;

export default function FolegoPanel({ data }: Props) {
  const rows = data?.rows ?? [];

  return (
    <div className="op-card">
      <div className="op-card-header">
        <span className="op-drag-handle">⋮⋮ Medidor de Fôlego (Candles Fechados)</span>
        <span className="op-muted">{data?.ticker ?? "NDX"}</span>
      </div>
      <div style={{ overflowX: "auto", flex: 1 }}>
        <table className="op-table">
          <thead>
            <tr>
              <th>TF</th>
              <th>Status</th>
              <th>Candles</th>
              <th>Fôlego</th>
              <th>Sinais</th>
              <th>RSI</th>
              <th>Nova Máx/Mín 6C</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const stCls =
                r.status === "com fôlego" ? "ok" : r.status === "perdendo fôlego" ? "warn" : "on";
              return (
                <tr key={r.timeframe}>
                  <td style={{ fontWeight: 700 }}>{r.timeframe}</td>
                  <td style={{ maxWidth: 220, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                    {r.phrase}
                  </td>
                  <td className="op-muted">{r.candles}</td>
                  <td>
                    <span className={`op-badge ${stCls}`}>{r.status}</span>
                  </td>
                  <td>
                    <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
                      {BADGE_KEYS.map((b) => (
                        <span key={b} className={`op-badge ${r.badges[b] ? "on" : ""}`}>
                          {b}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td style={{ fontWeight: 700 }}>{r.rsi.toFixed(1)}</td>
                  <td>
                    <span className={r.new_extreme_6c_pct >= 55 ? "op-pos" : r.new_extreme_6c_pct <= 35 ? "op-neg" : "op-warn"}>
                      {r.new_extreme_6c_pct.toFixed(1)}%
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
