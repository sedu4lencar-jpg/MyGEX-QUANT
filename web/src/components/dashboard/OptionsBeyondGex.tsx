import { useEffect, useState } from "react";
import { api } from "../../api/client";
import type { DashboardState, WhatIfResponse } from "../../api/dashboardTypes";

interface Props {
  state: DashboardState;
  unit?: string;
  unitOptions?: string[];
  onSelectUnit?: (u: string) => void;
  positions?: "oi" | "oi_vol";
}

const fmtUsd = (v: number) => {
  const s = v >= 0 ? "+" : "-";
  const a = Math.abs(v);
  if (a >= 1e9) return `${s}$${(a / 1e9).toFixed(2)}B`;
  if (a >= 1e6) return `${s}$${(a / 1e6).toFixed(1)}M`;
  if (a >= 1e3) return `${s}$${(a / 1e3).toFixed(0)}K`;
  return `${s}$${a.toFixed(0)}`;
};

const fmtPrem = (v: number) => {
  if (v >= 1e6) return `$${(v / 1e6).toFixed(1)}M`;
  if (v >= 1e3) return `$${(v / 1e3).toFixed(0)}K`;
  return `$${v.toFixed(0)}`;
};

export default function OptionsBeyondGex({ state, unit, unitOptions, onSelectUnit, positions = "oi" }: Props) {
  const [whatIf, setWhatIf] = useState<WhatIfResponse | null>(null);
  const spotBucket = Math.round(state.kpis.spot / Math.max(state.kpis.spot * 0.0025, 0.5));

  useEffect(() => {
    let cancelled = false;
    void api
      .dashboardWhatIf(state.ticker, positions)
      .then((res) => {
        if (!cancelled) setWhatIf(res);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [state.ticker, positions, spotBucket]);

  const bg = state.beyond_gex;
  if (!bg) return null;

  const { kpis, surface_by_expiry, exposures_by_price, flow_of_day } = bg;

  const kpiCards = [
    { label: "IV ATM 0DTE", value: `${kpis.iv_atm_pct.toFixed(1)}%`, sub: "vol implícita ATM", color: "#e2e8f0" },
    { label: "SKEW 25Δ", value: `${kpis.skew_25d >= 0 ? "+" : ""}${kpis.skew_25d.toFixed(1)}`, sub: "put IV − call IV", color: kpis.skew_25d >= 0 ? "#ef4444" : "#22c55e" },
    { label: "TERM", value: kpis.term_ratio.toFixed(2), sub: "slope longo / curto", color: "#e2e8f0" },
    { label: "PCR OI", value: kpis.pcr_oi.toFixed(2), sub: "put/call open interest", color: "#e2e8f0" },
    { label: "PCR VOL", value: kpis.pcr_vol.toFixed(2), sub: "put/call volume", color: kpis.pcr_vol >= 1 ? "#ef4444" : "#22c55e" },
    { label: "DEX", value: fmtUsd(kpis.net_dex), sub: "delta exposure líquido", color: kpis.net_dex >= 0 ? "#22c55e" : "#ef4444" },
    { label: "VANNA", value: fmtUsd(kpis.net_vex), sub: "fluxo dealers por ΔIV", color: kpis.net_vex >= 0 ? "#22c55e" : "#ef4444" },
    { label: "CHARM", value: fmtUsd(kpis.net_cex), sub: "decay diário de delta", color: kpis.net_cex >= 0 ? "#22c55e" : "#ef4444" },
  ];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div className="op-card">
        <div className="op-card-header">
          <span className="op-drag-handle" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <span className="op-drag-dots">⋮⋮</span> Opções além do GEX ({unit ?? state.unit}){" "}
            <span className="op-muted" style={{ fontWeight: 400, textTransform: "none" }}>
              IV, skew, DEX, Vanna, Charm e fluxo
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
        </div>
        <div className="op-beyond-kpis">
          {kpiCards.map((c) => (
            <div key={c.label} style={{ background: "#0a0f19", border: "1px solid #182131", borderRadius: 6, padding: "8px 10px" }}>
              <div className="op-muted" style={{ fontSize: 9, fontWeight: 700 }}>{c.label}</div>
              <div style={{ fontSize: 16, fontWeight: 700, fontFamily: "JetBrains Mono", color: c.color, marginTop: 2 }}>
                {c.value}
              </div>
              <div className="op-muted" style={{ fontSize: 9, marginTop: 2 }}>{c.sub}</div>
            </div>
          ))}
        </div>
      </div>

      {/* 3 columns: Superfície por vencimento | Exposições por preço | Fluxo do dia */}
      <div className="op-beyond-tables">
        {/* 1. Superfície por vencimento */}
        <div className="op-card">
          <div className="op-card-header">
            <span className="op-drag-handle">
              <span className="op-drag-dots">⋮⋮</span> Superfície por vencimento
            </span>
            <span className="op-muted" style={{ fontSize: 9.5 }}>estrutura de IV</span>
          </div>
          <div style={{ overflowX: "auto" }}>
            <table className="op-table">
              <thead>
                <tr>
                  <th>Venc.</th>
                  <th>DTE</th>
                  <th>IV ATM</th>
                  <th>25Δ</th>
                  <th>EM</th>
                  <th>PCR OI</th>
                  <th>PCR Vol</th>
                </tr>
              </thead>
              <tbody>
                {surface_by_expiry.map((s) => (
                  <tr key={`${s.expiry}-${s.dte}`}>
                    <td>{s.expiry}</td>
                    <td>{s.dte}</td>
                    <td>{s.iv_atm_pct.toFixed(1)}%</td>
                    <td className={s.skew_25d >= 0 ? "op-neg" : "op-pos"}>{s.skew_25d.toFixed(1)}</td>
                    <td>±{s.em_pts.toFixed(1)}</td>
                    <td>{s.pcr_oi.toFixed(2)}</td>
                    <td>{s.pcr_vol.toFixed(2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* 2. Exposições por preço */}
        <div className="op-card">
          <div className="op-card-header">
            <span className="op-drag-handle">
              <span className="op-drag-dots">⋮⋮</span> Exposições por preço
            </span>
            <span className="op-muted" style={{ fontSize: 9.5 }}>GEX · Vanna · Charm</span>
          </div>
          <div style={{ overflowY: "auto", maxHeight: 280 }}>
            <table className="op-table">
              <thead>
                <tr>
                  <th>Preço</th>
                  <th>GEX</th>
                  <th>Vanna</th>
                  <th>Charm</th>
                </tr>
              </thead>
              <tbody>
                {(() => {
                  let spotStrike: number | null = null;
                  let bestDiff = Infinity;
                  for (const row of exposures_by_price) {
                    const d = Math.abs(row.strike - state.kpis.spot);
                    if (d < bestDiff) {
                      bestDiff = d;
                      spotStrike = row.strike;
                    }
                  }
                  return exposures_by_price.map((e) => {
                    const isSpot = e.strike === spotStrike;
                    return (
                      <tr key={e.strike} style={isSpot ? { background: "rgba(56, 189, 248, 0.12)" } : undefined}>
                        <td style={{ fontWeight: isSpot ? 700 : 500, color: isSpot ? "#38bdf8" : "#e2e8f0" }}>
                          {e.strike.toFixed(2)}
                        </td>
                        <td className={e.gex >= 0 ? "op-pos" : "op-neg"}>{fmtUsd(e.gex)}</td>
                        <td className={e.vanna >= 0 ? "op-pos" : "op-neg"}>{fmtUsd(e.vanna)}</td>
                        <td className={e.charm >= 0 ? "op-pos" : "op-neg"}>{fmtUsd(e.charm)}</td>
                      </tr>
                    );
                  });
                })()}
              </tbody>
            </table>
          </div>
        </div>

        {/* 3. Fluxo do dia */}
        <div className="op-card">
          <div className="op-card-header">
            <span className="op-drag-handle">
              <span className="op-drag-dots">⋮⋮</span> Fluxo do dia
            </span>
            <span className="op-muted" style={{ fontSize: 9.5 }}>maior prêmio negociado</span>
          </div>
          <div style={{ overflowX: "auto", maxHeight: 280 }}>
            <table className="op-table">
              <thead>
                <tr>
                  <th>Contrato</th>
                  <th>Strike</th>
                  <th>DTE</th>
                  <th>Vol</th>
                  <th>OI</th>
                  <th>Vol/OI</th>
                  <th>Prêmio</th>
                  <th>IV</th>
                </tr>
              </thead>
              <tbody>
                {flow_of_day.map((f, i) => (
                  <tr key={`${f.contract}-${f.strike}-${f.dte}-${i}`}>
                    <td style={{ color: f.contract.endsWith("CALL") ? "#22c55e" : "#ef4444", fontWeight: 700 }}>
                      {f.contract}
                    </td>
                    <td>{f.strike.toFixed(2)}</td>
                    <td>{f.dte}d</td>
                    <td>{f.volume.toLocaleString("pt-BR")}</td>
                    <td>{f.oi.toLocaleString("pt-BR")}</td>
                    <td>{f.vol_oi.toFixed(1)}×</td>
                    <td style={{ fontWeight: 700 }}>{fmtPrem(f.premium)}</td>
                    <td>{f.iv_pct.toFixed(1)}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {whatIf && whatIf.matrix.length > 0 && (
        <div className="op-card">
          <div className="op-card-header">
            <span className="op-drag-handle">
              <span className="op-drag-dots">⋮⋮</span> Matriz What-If Net GEX ({state.ticker} · ≤14 DTE)
            </span>
            <span className="op-muted" style={{ fontSize: 9.5 }}>choque Spot % × ΔIV pts</span>
          </div>
          <div style={{ overflowX: "auto" }}>
            <table className="op-table">
              <thead>
                <tr>
                  <th>Spot \ ΔIV</th>
                  {whatIf.iv_shocks_pts.map((ivS) => (
                    <th key={ivS}>{ivS >= 0 ? `+${ivS}` : ivS} pts</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {whatIf.matrix.map((row, ri) => (
                  <tr key={ri}>
                    <td style={{ fontWeight: 700 }}>
                      {whatIf.spot_shocks_pct[ri] >= 0 ? `+${whatIf.spot_shocks_pct[ri]}%` : `${whatIf.spot_shocks_pct[ri]}%`}
                    </td>
                    {row.map((cell, ci) => (
                      <td key={ci} className={cell.net_gex >= 0 ? "op-pos" : "op-neg"}>
                        {fmtUsd(cell.net_gex)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
