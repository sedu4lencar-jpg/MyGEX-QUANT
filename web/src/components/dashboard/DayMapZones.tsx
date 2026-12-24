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
      const parsed = JSON.parse(txt);
      setExtRef(parsed);
    } catch {
      /* ignore invalid JSON */
    }
  };

  const renderZoneGroup = (title: string, list: KeyZoneItem[]) => (
    <div style={{ marginBottom: 6 }}>
      <div style={{ fontSize: 10, fontWeight: 700, color: "#8b9bb4", marginBottom: 3 }}>{title}</div>
      {list.length === 0 ? (
        <div style={{ fontSize: 10 }} className="op-muted">Nenhuma zona</div>
      ) : (
        list.map((z, idx) => (
          <div
            key={`${title}-${idx}`}
            style={{
              display: "flex",
              justifyContent: "space-between",
              fontSize: 10,
              fontFamily: "JetBrains Mono",
              padding: "3px 6px",
              background: "#0d121b",
              borderRadius: 4,
              marginBottom: 2,
            }}
          >
            <span>
              {z.min_price.toFixed(0)}–{z.max_price.toFixed(0)}{" "}
              <span className="op-muted">({z.factors.join(" + ")})</span>
            </span>
            <span>
              <span className="op-warn">★{z.score.toFixed(1)}</span>{" "}
              <span className={`op-badge ${z.status === "testando" ? "warn" : z.status === "intacta" ? "ok" : ""}`}>
                {z.status}
              </span>
            </span>
          </div>
        ))
      )}
    </div>
  );

  return (
    <div className="op-card">
      <div className="op-card-header">
        <span className="op-drag-handle">⋮⋮ Mapa do Dia · Zonas-Chave · {published_label} × AO VIVO</span>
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
      <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 6, marginBottom: 8, fontSize: 10, fontFamily: "JetBrains Mono" }}>
        <div style={{ background: "#0d121b", padding: 6, borderRadius: 5 }}>
          <div className="op-muted">Abertura</div>
          <div>{day_map.open.toFixed(2)}</div>
        </div>
        <div style={{ background: "#0d121b", padding: 6, borderRadius: 5 }}>
          <div className="op-muted">EM 0.8σ</div>
          <div>±{day_map.em_08.toFixed(1)} pts</div>
        </div>
        <div style={{ background: "#0d121b", padding: 6, borderRadius: 5 }}>
          <div className="op-muted">σ do dia</div>
          <div>{day_map.sigma_day.toFixed(1)} pts</div>
        </div>
        <div style={{ background: "#0d121b", padding: 6, borderRadius: 5 }}>
          <div className="op-muted">Da abertura</div>
          <div className={day_map.from_open_pts >= 0 ? "op-pos" : "op-neg"}>
            {day_map.from_open_pts >= 0 ? "+" : ""}{day_map.from_open_pts.toFixed(1)} ({day_map.from_open_pct.toFixed(2)}%)
          </div>
        </div>
        <div style={{ background: "#0d121b", padding: 6, borderRadius: 5 }}>
          <div className="op-muted">EM já coberto</div>
          <div>{day_map.em_covered_pct.toFixed(1)}%</div>
        </div>
        <div style={{ background: "#0d121b", padding: 6, borderRadius: 5 }}>
          <div className="op-muted">Straddle rest.</div>
          <div>{day_map.straddle_remaining.toFixed(1)} pts</div>
        </div>
        <div style={{ background: "#0d121b", padding: 6, borderRadius: 5 }}>
          <div className="op-muted">Overnight</div>
          <div>{day_map.overnight_low.toFixed(0)}–{day_map.overnight_high.toFixed(0)}</div>
        </div>
        <div style={{ background: "#0d121b", padding: 6, borderRadius: 5 }}>
          <div className="op-muted">Flip pub → vivo</div>
          <div>
            {day_map.flip_pub?.toFixed(0) ?? "—"} → {day_map.flip_live?.toFixed(0) ?? "—"}
          </div>
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, flex: 1, overflowY: "auto" }}>
        <div>
          {renderZoneGroup("ACIMA", zones.ACIMA)}
          {renderZoneGroup("NO PREÇO", zones.NO_PRECO)}
          {renderZoneGroup("ABAIXO", zones.ABAIXO)}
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
