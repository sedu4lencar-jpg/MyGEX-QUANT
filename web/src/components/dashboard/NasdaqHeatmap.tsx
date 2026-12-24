import type { DashboardState } from "../../api/dashboardTypes";

interface Props {
  state: DashboardState;
}

function tileColor(chg: number): string {
  const clamped = Math.max(-3, Math.min(3, chg));
  const intensity = Math.abs(clamped) / 3;
  if (clamped >= 0) {
    return `rgba(22, 163, 74, ${0.22 + intensity * 0.65})`;
  }
  return `rgba(220, 38, 38, ${0.22 + intensity * 0.65})`;
}

export default function NasdaqHeatmap({ state }: Props) {
  const sectors = state.breadth.sectors.map((s) => s.sector);
  const items = state.breadth.heatmap;

  return (
    <div className="op-card">
      <div className="op-card-header">
        <span className="op-drag-handle">⋮⋮ Mapa de Calor Nasdaq 100 (29 ações)</span>
        <span className="op-muted">-3% a +3%</span>
      </div>
      <div className="op-treemap">
        {sectors.map((sec) => {
          const group = items.filter((i) => i.sector === sec);
          return (
            <div key={sec}>
              <div style={{ fontSize: 10, fontWeight: 700, color: "#8b9bb4", marginBottom: 4 }}>{sec}</div>
              <div className="op-sector-tiles">
                {group.map((tile) => {
                  const flexGrow = Math.max(1, Math.round(tile.weight));
                  return (
                    <div
                      key={tile.ticker}
                      className="op-tile"
                      style={{
                        background: tileColor(tile.change_pct),
                        flexGrow,
                        flexBasis: `${Math.max(58, tile.weight * 12)}px`,
                      }}
                    >
                      <span style={{ fontSize: 11, fontWeight: 700 }}>{tile.ticker}</span>
                      <span style={{ fontSize: 10 }}>
                        {tile.change_pct >= 0 ? `+${tile.change_pct.toFixed(2)}%` : `${tile.change_pct.toFixed(2)}%`}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
