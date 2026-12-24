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

const LAYOUT_KEY = "gexlab.painel.layout.v2";

const DEFAULT_LAYOUT: LayoutItem[] = [
  { i: "sparklines", x: 0, y: 0, w: 12, h: 4, minH: 3 },
  { i: "risk_sectors", x: 0, y: 4, w: 12, h: 6, minH: 5 },
  { i: "main_chart", x: 0, y: 10, w: 8, h: 11, minH: 8 },
  { i: "heatmap", x: 8, y: 10, w: 4, h: 11, minH: 8 },
  { i: "folego", x: 0, y: 21, w: 12, h: 5, minH: 4 },
  { i: "ruler", x: 0, y: 26, w: 4, h: 8, minH: 6 },
  { i: "day_map", x: 4, y: 26, w: 8, h: 8, minH: 6 },
  { i: "footer", x: 0, y: 34, w: 12, h: 7, minH: 6 },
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
  const ticker = "NDX";
  const [unit, setUnit] = useState<"NDX" | "NQ">("NDX");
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
        api.dashboardState(ticker, unit, "oi"),
        api.dashboardSparklines(sparkWin),
        api.dashboardFolego(ticker),
        api.dashboardWhatIf(ticker),
      ]);
      setState(st);
      setSparklines(sp);
      setFolego(fol);
      setWhatIf(wf);
    } catch {
      /* handled by empty state */
    }
  }, [unit, sparkWin]);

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

  return (
    <div className={`op-dashboard ${customizing ? "customizing" : ""}`} ref={containerRef as React.RefObject<HTMLDivElement>}>
      <div className="op-toolbar" style={{ justifyContent: "space-between" }}>
        <div className="op-toolbar-group" style={{ fontSize: 11.5 }}>
          <span className="op-muted" style={{ fontWeight: 700, letterSpacing: "0.04em" }}>
            PAINEL NASDAQ OPERACIONAL
          </span>
          {state && (
            <span className={`op-badge ${state.kpis.regime === "+GAMMA" ? "ok" : "on"}`}>
              {state.kpis.regime}
            </span>
          )}
          {state && (
            <span className="op-muted">
              Flip {state.kpis.flip_live?.toFixed(2) ?? "—"} · VWAP {state.kpis.vwap.toFixed(2)}
            </span>
          )}
        </div>

        <div className="op-toolbar-group">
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
          Carregando Painel Nasdaq Operacional...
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
              <DayMapZones state={state} />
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
