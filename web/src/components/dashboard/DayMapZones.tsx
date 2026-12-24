import { useRef, useState } from "react";
import type { DashboardState, KeyZoneItem } from "../../api/dashboardTypes";

interface Props {
  state: DashboardState;
  onFreeze: () => void;
}

export default function DayMapZones({ state, onFreeze }: Props) {
  const { day_map, zones, comparison, published_label } = state;
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [extRef, setExtRef] = useState<Record<string, number> | null>(null);

  const handleImportJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const txt = await file.text();
      setExtRef(JSON.parse(txt));
    } catch {
      /* ignore invalid JSON */
    }
  };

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

  return (
    <div className="op-card">
      <div className="op-card-header">
        <span className="op-drag-handle">
          <span className="op-drag-dots">⋮⋮</span> Mapa do dia · {published_label} × AO VIVO
        </span>
        <div className="op-toolbar-group">
          <button type="button" className="op-btn" onClick={onFreeze}>
            Congelar Agora
          </button>
          <button type="button" className="op-btn" onClick={() => fileRef.current?.click()}>
            Importar JSON Ref.
          </button>
          <input ref={fileRef} type="file" accept=".json" style={{ display: "none" }} onChange={handleImportJson} />
        </div>
      </div>

      {/* 8 Metrics */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(8, 1fr)", gap: 6, marginBottom: 8, fontSize: 10, fontFamily: "JetBrains Mono" }}>
        <div style={{ background: "#0a0f19", padding: 6, borderRadius: 5 }}>
          <div className="op-muted" style={{ fontSize: 9 }}>Abertura do dia</div>
          <div>{day_map.open.toFixed(2)}</div>
        </div>
        <div style={{ background: "#0a0f19", padding: 6, borderRadius: 5 }}>
          <div className="op-muted" style={{ fontSize: 9 }}>EM (0.8σ)</div>
          <div>±{day_map.em_08.toFixed(1)}</div>
        </div>
        <div style={{ background: "#0a0f19", padding: 6, borderRadius: 5 }}>
          <div className="op-muted" style={{ fontSize: 9 }}>σ do dia</div>
          <div>{day_map.sigma_day.toFixed(1)} pts</div>
        </div>
        <div style={{ background: "#0a0f19", padding: 6, borderRadius: 5 }}>
          <div className="op-muted" style={{ fontSize: 9 }}>Da abertura</div>
          <div className={day_map.from_open_pts >= 0 ? "op-pos" : "op-neg"}>
            {day_map.from_open_pts >= 0 ? "+" : ""}{day_map.from_open_pts.toFixed(1)}
          </div>
        </div>
        <div style={{ background: "#0a0f19", padding: 6, borderRadius: 5 }}>
          <div className="op-muted" style={{ fontSize: 9 }}>EM já coberto</div>
          <div>{day_map.em_covered_pct.toFixed(0)}%</div>
        </div>
        <div style={{ background: "#0a0f19", padding: 6, borderRadius: 5 }}>
          <div className="op-muted" style={{ fontSize: 9 }}>Straddle restante</div>
          <div>±{day_map.straddle_remaining.toFixed(1)}</div>
        </div>
        <div style={{ background: "#0a0f19", padding: 6, borderRadius: 5 }}>
          <div className="op-muted" style={{ fontSize: 9 }}>Overnight</div>
          <div>{day_map.overnight_low.toFixed(0)}–{day_map.overnight_high.toFixed(0)}</div>
        </div>
        <div style={{ background: "#0a0f19", padding: 6, borderRadius: 5 }}>
          <div className="op-muted" style={{ fontSize: 9 }}>Flip pub → vivo</div>
          <div>{day_map.flip_pub?.toFixed(0) ?? "—"} → {day_map.flip_live?.toFixed(0) ?? "—"}</div>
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
                <th>Nível</th>
                <th>{published_label}</th>
                <th>AO VIVO</th>
                <th>Δ</th>
              </tr>
            </thead>
            <tbody>
              {comparison.map((c) => {
                const pubVal = extRef && typeof extRef[c.key] === "number" ? extRef[c.key] : c.published;
                const delta =
                  typeof pubVal === "number" && typeof c.live === "number" ? c.live - pubVal : c.delta;
                return (
                  <tr key={c.key}>
                    <td>{c.label}</td>
                    <td>{typeof pubVal === "number" ? pubVal.toLocaleString("pt-BR", { maximumFractionDigits: 1 }) : "—"}</td>
                    <td>{typeof c.live === "number" ? c.live.toLocaleString("pt-BR", { maximumFractionDigits: 1 }) : "—"}</td>
                    <td className={(delta ?? 0) >= 0 ? "op-pos" : "op-neg"}>
                      {delta != null ? `${delta >= 0 ? "+" : ""}${delta.toFixed(1)}` : "—"}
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
