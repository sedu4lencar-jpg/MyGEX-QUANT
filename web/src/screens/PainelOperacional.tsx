import { useCallback, useEffect, useState } from "react";
import { ResponsiveGridLayout, useContainerWidth, type Layout, type LayoutItem } from "react-grid-layout";
import "react-grid-layout/css/styles.css";
import "react-resizable/css/styles.css";
import { api } from "../api/client";
import type { DashboardState, FolegoResponse, SparklineSeries, WhatIfResponse } from "../api/dashboardTypes";
import KpiRibbon from "../components/dashboard/KpiRibbon";
import MacroSparklines from "../components/dashboard/MacroSparklines";
import RiskSectorsMegacaps from "../components/dashboard/RiskSectorsMegacaps";
import NasdaqMainChart from "../components/dashboard/NasdaqMainChart";
import NasdaqHeatmap from "../components/dashboard/NasdaqHeatmap";
import FolegoPanel from "../components/dashboard/FolegoPanel";
import LevelRuler from "../components/dashboard/LevelRuler";
import DayMapZones from "../components/dashboard/DayMapZones";
import DashboardFooter from "../components/dashboard/DashboardFooter";
import "../components/dashboard/dashboard.css";

const LAYOUT_KEY = "gexlab.painel.layout.v1";

const DEFAULT_LAYOUT: LayoutItem[] = [
  { i: "sparklines", x: 0, y: 0, w: 12, h: 4, minH: 3 },
  { i: "risk_sectors", x: 0, y: 4, w: 12, h: 6, minH: 5 },
  { i: "main_chart", x: 0, y: 10, w: 8, h: 11, minH: 8 },
  { i: "heatmap", x: 8, y: 10, w: 4, h: 11, minH: 8 },
  { i: "folego", x: 0, y: 21, w: 7, h: 6, minH: 5 },
  { i: "ruler", x: 7, y: 21, w: 5, h: 6, minH: 5 },
  { i: "day_map", x: 0, y: 27, w: 12, h: 9, minH: 7 },
  { i: "footer", x: 0, y: 36, w: 12, h: 8, minH: 6 },
];

function readLayout(): Layout {
  try {
    const raw = window.localStorage.getItem(LAYOUT_KEY);
    if (raw) return JSON.parse(raw) as Layout;
  } catch {
    /* ignore storage error */
  }
  return DEFAULT_LAYOUT;
}

export default function PainelOperacional() {
  const [ticker, setTicker] = useState<"NDX" | "SPX" | "GLD" | "SLV" | "IBIT">("NDX");
  const [unit, setUnit] = useState<"NDX" | "NQ">("NDX");
  const [positions, setPositions] = useState<"oi" | "oi_vol">("oi");
  const [sparkWin, setSparkWin] = useState<"1h" | "4h" | "24h">("4h");
  const [sparkLive, setSparkLive] = useState(true);
  const [customizing, setCustomizing] = useState(false);
  const [layout, setLayout] = useState<Layout>(readLayout);
  const { width, containerRef } = useContainerWidth();

  const [state, setState] = useState<DashboardState | null>(null);
  const [sparklines, setSparklines] = useState<SparklineSeries | null>(null);
  const [folego, setFolego] = useState<FolegoResponse | null>(null);
  const [whatIf, setWhatIf] = useState<WhatIfResponse | null>(null);

  const loadAll = useCallback(async () => {
    try {
      const [st, sp, fol, wf] = await Promise.all([
        api.dashboardState(ticker, ticker === "NDX" ? unit : ticker, positions),
        api.dashboardSparklines(sparkWin),
        api.dashboardFolego(ticker),
        api.dashboardWhatIf(ticker),
      ]);
      setState(st);
      setSparklines(sp);
      setFolego(fol);
      setWhatIf(wf);
    } catch {
      /* handled by empty/fallback state */
    }
  }, [ticker, unit, positions, sparkWin]);

  useEffect(() => {
    loadAll();
    const id = window.setInterval(loadAll, sparkLive ? 3000 : 10000);
    return () => window.clearInterval(id);
  }, [loadAll, sparkLive]);

  const handleLayoutChange = (next: Layout) => {
    setLayout(next);
    try {
      window.localStorage.setItem(LAYOUT_KEY, JSON.stringify(next));
    } catch {
      /* ignore */
    }
  };

  const handleFreeze = async () => {
    await api.dashboardFreeze(ticker, ticker === "NDX" ? unit : ticker);
    await loadAll();
  };

  return (
    <div className={`op-dashboard ${customizing ? "customizing" : ""}`} ref={containerRef as React.RefObject<HTMLDivElement>}>
      <div className="op-toolbar">
        <div className="op-toolbar-group">
          <strong style={{ fontSize: 14 }}>Painel Operacional Quantitativo</strong>
          {(["NDX", "SPX", "GLD", "SLV", "IBIT"] as const).map((t) => (
            <button
              key={t}
              type="button"
              className={`op-pill ${ticker === t ? "active" : ""}`}
              onClick={() => setTicker(t)}
            >
              {t}
            </button>
          ))}
          <button
            type="button"
            className={`op-pill ${positions === "oi_vol" ? "active" : ""}`}
            onClick={() => setPositions((p) => (p === "oi" ? "oi_vol" : "oi"))}
          >
            {positions === "oi" ? "OI Puro" : "OI + Vol"}
          </button>
        </div>

        <div className="op-toolbar-group">
          {state && (
            <span className={`op-badge ${state.stream.ws_connected ? "ok" : "warn"}`}>
              Feed: {state.stream.mode.toUpperCase()}
            </span>
          )}
          <button
            type="button"
            className={`op-btn ${customizing ? "active" : ""}`}
            onClick={() => setCustomizing((c) => !c)}
          >
            {customizing ? "Salvar layout" : "Personalizar layout"}
          </button>
          {customizing && (
            <button
              type="button"
              className="op-btn"
              onClick={() => handleLayoutChange(DEFAULT_LAYOUT)}
            >
              Resetar
            </button>
          )}
        </div>
      </div>

      {!state ? (
        <div className="op-card" style={{ padding: 32, textAlign: "center" }}>
          Carregando Painel Operacional...
        </div>
      ) : (
        <>
          <KpiRibbon
            state={state}
            unit={unit}
            onToggleUnit={() => setUnit((u) => (u === "NDX" ? "NQ" : "NDX"))}
          />

          <ResponsiveGridLayout
            className="layout"
            width={width}
            layouts={{ lg: layout }}
            breakpoints={{ lg: 1200, md: 996, sm: 768, xs: 480, xxs: 0 }}
            cols={{ lg: 12, md: 12, sm: 6, xs: 4, xxs: 2 }}
            rowHeight={38}
            dragConfig={{ enabled: customizing, handle: ".op-drag-handle" }}
            resizeConfig={{ enabled: customizing }}
            onLayoutChange={(cur: Layout) => handleLayoutChange(cur)}
          >
            <div key="sparklines">
              <MacroSparklines
                data={sparklines}
                windowVal={sparkWin}
                liveMode={sparkLive}
                onChangeWindow={(w, live) => {
                  setSparkWin(w);
                  setSparkLive(live);
                }}
              />
            </div>

            <div key="risk_sectors">
              <RiskSectorsMegacaps state={state} />
            </div>

            <div key="main_chart">
              <NasdaqMainChart state={state} />
            </div>

            <div key="heatmap">
              <NasdaqHeatmap state={state} />
            </div>

            <div key="folego">
              <FolegoPanel data={folego} />
            </div>

            <div key="ruler">
              <LevelRuler state={state} />
            </div>

            <div key="day_map">
              <DayMapZones state={state} onFreeze={handleFreeze} />
            </div>

            <div key="footer">
              <DashboardFooter state={state} whatIf={whatIf} />
            </div>
          </ResponsiveGridLayout>
        </>
      )}
    </div>
  );
}
