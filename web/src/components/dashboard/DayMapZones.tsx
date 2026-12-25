import type { DashboardState, KeyZoneItem } from "../../api/dashboardTypes";

interface Props {
  state: DashboardState;
  unit?: string;
  unitOptions?: string[];
  onSelectUnit?: (u: string) => void;
}

export default function DayMapZones({ state, unit, unitOptions, onSelectUnit }: Props) {
  const { day_map, zones, comparison, published_label } = state;

  const renderZoneGroup = (title: string, list: KeyZoneItem[], dotColor: string) => (
    <div style={{ marginBottom: 6 }}>
      <div style={{ fontSize: 9.5, fontWeight: 700, color: "#7d8da6", marginBottom: 3 }}>{title}</div>
      {list.length === 0 ? (
        <div style={{ fontSize: 10 }} className="op-muted">Nenhuma zona</div>
      ) : (
        list.map((z, idx) => {
          const barPct = Math.min(100, (z.score / 10) * 100);
          return (
            <div
              key={`${title}-${idx}`}
              style={{
                background: "#0a0f19",
                border: "1px solid #182131",
                borderRadius: 5,
                padding: "4px 7px",
                marginBottom: 3,
                fontFamily: "JetBrains Mono",
                fontSize: 10,
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6 }}>
                <span>
                  <span style={{ color: dotColor, marginRight: 5 }}>●</span>
                  <strong>
                    {z.min_price.toFixed(2)}–{z.max_price.toFixed(2)}
                  </strong>
                </span>
                <span className="op-muted">
                  {z.distance_pts >= 0 ? `+${z.distance_pts.toFixed(1)}` : z.distance_pts.toFixed(1)} ·{" "}
                  {z.distance_sigma >= 0 ? `+${z.distance_sigma.toFixed(1)}σ` : `${z.distance_sigma.toFixed(1)}σ`}
                </span>
                <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                  <span style={{ width: 32, height: 4, background: "#1e293b", borderRadius: 2, overflow: "hidden", display: "inline-block" }}>
                    <span style={{ width: `${barPct}%`, height: "100%", background: z.score >= 6 ? "#f59e0b" : "#22c55e", display: "block" }} />
                  </span>
                  <span>{z.score.toFixed(1)}</span>
                  <span className={`op-badge ${z.status === "testando" ? "warn" : z.status === "intacta" ? "ok" : ""}`}>
                    {z.status}
                  </span>
                </span>
              </div>
              <div className="op-muted" style={{ fontSize: 9.5, marginTop: 2 }}>
                {z.factors.join(" · ")}
              </div>
            </div>
          );
        })
      )}
    </div>
  );

  const priceDec = state.kpis.spot >= 1000 ? 0 : 2;
  const cmpDec = state.kpis.spot >= 1000 ? 1 : 2;

  return (
    <div className="op-card">
      <div className="op-card-header">
        <span className="op-drag-handle" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          <span className="op-drag-dots">⋮⋮</span> Mapa do dia ({unit ?? state.unit}){" "}
          <span className="op-muted" style={{ fontWeight: 400, textTransform: "none", fontSize: 10 }}>
            · prévia ~09:34 BRT com a 1ª onda · oficial 11:29 BRT · congelado até a próxima publicação
          </span>
          {unitOptions && unitOptions.length > 1 && onSelectUnit && (
            <span style={{ display: "inline-flex", gap: 3 }}>
              {unitOptions.map((u) => (
                <button
                  key={u}
                  type="button"
                  className={`op-pill ${(unit ?? state.unit) === u ? "active" : ""}`}
                  style={{ padding: "1px 5px", fontSize: 9.5 }}
                  onClick={() => onSelectUnit(u)}
                >
                  {u}
                </button>
              ))}
            </span>
          )}
        </span>
        <span className="op-badge ok">PUBLICADO {published_label}</span>
      </div>

      {/* 8 Metrics */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(8, 1fr)", gap: 6, marginBottom: 8, fontSize: 10, fontFamily: "JetBrains Mono" }}>
        <div style={{ background: "#0a0f19", padding: 6, borderRadius: 5 }}>
          <div className="op-muted" style={{ fontSize: 9 }}>Abertura do dia</div>
          <div>{day_map.open.toFixed(2)}</div>
        </div>
        <div style={{ background: "#0a0f19", padding: 6, borderRadius: 5 }}>
          <div className="op-muted" style={{ fontSize: 9 }}>EM (0.8σ)</div>
          <div>±{day_map.em_08.toFixed(cmpDec)}</div>
        </div>
        <div style={{ background: "#0a0f19", padding: 6, borderRadius: 5 }}>
          <div className="op-muted" style={{ fontSize: 9 }}>σ do dia</div>
          <div>{day_map.sigma_day.toFixed(cmpDec)} pts</div>
        </div>
        <div style={{ background: "#0a0f19", padding: 6, borderRadius: 5 }}>
          <div className="op-muted" style={{ fontSize: 9 }}>Da abertura</div>
          <div className={day_map.from_open_pts >= 0 ? "op-pos" : "op-neg"}>
            {day_map.from_open_pts >= 0 ? "+" : ""}{day_map.from_open_pts.toFixed(cmpDec)}
          </div>
          <div className="op-muted" style={{ fontSize: 8.5 }}>ganho ou recuo</div>
        </div>
        <div style={{ background: "#0a0f19", padding: 6, borderRadius: 5 }}>
          <div className="op-muted" style={{ fontSize: 9 }}>EM já coberto</div>
          <div>{day_map.em_covered_pct.toFixed(0)}%</div>
        </div>
        <div style={{ background: "#0a0f19", padding: 6, borderRadius: 5 }}>
          <div className="op-muted" style={{ fontSize: 9 }}>Straddle restante</div>
          <div>±{day_map.straddle_remaining.toFixed(cmpDec)}</div>
          <div className="op-muted" style={{ fontSize: 8.5 }}>rest. no pregão atual</div>
        </div>
        <div style={{ background: "#0a0f19", padding: 6, borderRadius: 5 }}>
          <div className="op-muted" style={{ fontSize: 9 }}>Overnight</div>
          <div>{day_map.overnight_low.toFixed(priceDec)}–{day_map.overnight_high.toFixed(priceDec)}</div>
        </div>
        <div style={{ background: "#0a0f19", padding: 6, borderRadius: 5 }}>
          <div className="op-muted" style={{ fontSize: 9 }}>Flip pub. → ao vivo</div>
          <div>{day_map.flip_pub != null ? day_map.flip_pub.toFixed(priceDec) : "—"} → {day_map.flip_live != null ? day_map.flip_live.toFixed(priceDec) : "—"}</div>
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1.2fr 1fr", gap: 10, flex: 1, overflowY: "auto" }}>
        <div>
          {renderZoneGroup("ACIMA", zones.ACIMA, "#22c55e")}
          {renderZoneGroup("NO PREÇO", zones.NO_PRECO, "#ef4444")}
          {renderZoneGroup("ABAIXO", zones.ABAIXO, "#38bdf8")}
        </div>
        <div>
          <table className="op-table">
            <thead>
              <tr>
                <th>NÍVEL</th>
                <th>{published_label}</th>
                <th>MERCADO</th>
                <th>Δ</th>
              </tr>
            </thead>
            <tbody>
              {comparison.map((c) => {
                const pubVal = c.published;
                const delta = c.delta;
                return (
                  <tr key={c.key}>
                    <td>{c.label}</td>
                    <td>{typeof pubVal === "number" ? pubVal.toLocaleString("pt-BR", { maximumFractionDigits: cmpDec }) : "—"}</td>
                    <td>{typeof c.live === "number" ? c.live.toLocaleString("pt-BR", { maximumFractionDigits: cmpDec }) : "—"}</td>
                    <td className={(delta ?? 0) >= 0 ? "op-pos" : "op-neg"}>
                      {delta != null ? `${delta >= 0 ? "+" : ""}${delta.toFixed(cmpDec)}` : "—"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
