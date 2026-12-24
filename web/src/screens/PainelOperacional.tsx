import { useCallback, useEffect, useMemo, useState } from "react";
import { ResponsiveGridLayout, useContainerWidth, type Layout, type LayoutItem } from "react-grid-layout";
import "react-grid-layout/css/styles.css";
import "react-resizable/css/styles.css";
import { api } from "../api/client";
import type { DashboardState, FolegoResponse, SparklineSeries } from "../api/dashboardTypes";
import KpiRibbon from "../components/dashboard/KpiRibbon";
import MacroSparklines from "../components/dashboard/MacroSparklines";
import RiskSectorsMegacaps from "../components/dashboard/RiskSectorsMegacaps";
import NasdaqMainChart from "../components/dashboard/NasdaqMainChart";
import NasdaqHeatmap from "../components/dashboard/NasdaqHeatmap";
import FolegoPanel from "../components/dashboard/FolegoPanel";
import LevelRuler from "../components/dashboard/LevelRuler";
import DayMapZones from "../components/dashboard/DayMapZones";
import DashboardFooter from "../components/dashboard/DashboardFooter";
import GexByExpiryMatrix from "../components/dashboard/GexByExpiryMatrix";
import OptionsBeyondGex from "../components/dashboard/OptionsBeyondGex";
import IvBandChart from "../components/dashboard/IvBandChart";
import { convertDashboardState } from "../lib/unitTransform";
import LiveMap from "./LiveMap";
import "../components/dashboard/dashboard.css";

const LAYOUT_KEY = "gexlab.painel.layout.v6";
const PANEL_UNITS_KEY = "gexlab.painel.units.v1";

const PANEL_UNIT_KEYS = ["kpi", "main_chart", "iv_band", "ruler", "day_map", "footer", "expiry_matrix", "beyond_gex"] as const;

const DEFAULT_LAYOUT: LayoutItem[] = [
  { i: "sparklines", x: 0, y: 0, w: 12, h: 5, minH: 4 },
  { i: "risk_sectors", x: 0, y: 5, w: 12, h: 8, minH: 6 },
  { i: "main_chart", x: 0, y: 13, w: 8, h: 13, minH: 9 },
  { i: "heatmap", x: 8, y: 13, w: 4, h: 13, minH: 9 },
  { i: "iv_band", x: 0, y: 26, w: 12, h: 12, minH: 9 },
  { i: "folego", x: 0, y: 38, w: 12, h: 6, minH: 4 },
  { i: "ruler", x: 0, y: 44, w: 4, h: 9, minH: 6 },
  { i: "day_map", x: 4, y: 44, w: 8, h: 9, minH: 6 },
  { i: "footer", x: 0, y: 53, w: 12, h: 11, minH: 9 },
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

function readPanelUnits(): Record<string, string> {
  try {
    const raw = window.localStorage.getItem(PANEL_UNITS_KEY);
    if (raw) return JSON.parse(raw) as Record<string, string>;
  } catch {
    /* ignore storage error */
  }
  return {};
}

function unitOptionsFor(t: string): string[] {
  const u = t.toUpperCase();
  if (u === "QQQ" || u === "NDX") return ["QQQ", "MNQ", "NDX"];
  if (u === "SPY" || u === "SPX") return ["SPY", "MES", "SPX"];
  if (u === "GLD" || u === "XAU") return ["GLD", "XAU"];
  if (u === "SLV" || u === "XAG") return ["SLV", "XAG"];
  if (u === "IBIT" || u === "BTC") return ["IBIT", "BTC"];
  return [u];
}

function defaultUnitFor(t: string, panelKey?: string): string {
  const u = t.toUpperCase();
  if (panelKey === "iv_band") {
    if (u === "QQQ" || u === "NDX") return "MNQ";
    if (u === "SPY" || u === "SPX") return "MES";
  }
  return u;
}

export default function PainelOperacional({
  initialTicker = "QQQ",
  onTicker,
}: {
  initialTicker?: string;
  onTicker?: (t: string) => void;
}) {
  const ticker = (initialTicker || "QQQ").trim().toUpperCase() || "QQQ";
  const unitOptions = unitOptionsFor(ticker);
  const [globalUnit, setGlobalUnit] = useState<string>(() => defaultUnitFor(ticker));
  const [panelUnits, setPanelUnits] = useState<Record<string, string>>(readPanelUnits);

  useEffect(() => {
    setGlobalUnit((prev) => (unitOptionsFor(ticker).includes(prev) ? prev : defaultUnitFor(ticker)));
  }, [ticker]);

  const getPanelUnit = useCallback(
    (panelKey: string) => {
      const saved = panelUnits[`${ticker}:${panelKey}`];
      if (saved && unitOptions.includes(saved)) return saved;
      if (panelKey === "iv_band") {
        const panelDef = defaultUnitFor(ticker, panelKey);
        if (unitOptions.includes(panelDef)) return panelDef;
      }
      return unitOptions.includes(globalUnit) ? globalUnit : defaultUnitFor(ticker, panelKey);
    },
    [panelUnits, ticker, unitOptions, globalUnit]
  );

  const setPanelUnit = useCallback(
    (panelKey: string, nextUnit: string) => {
      setPanelUnits((prev) => {
        const updated = { ...prev, [`${ticker}:${panelKey}`]: nextUnit };
        try {
          window.localStorage.setItem(PANEL_UNITS_KEY, JSON.stringify(updated));
        } catch {
          /* ignore */
        }
        return updated;
      });
    },
    [ticker]
  );

  const setAllPanelUnits = useCallback(
    (nextUnit: string) => {
      setGlobalUnit(nextUnit);
      setPanelUnits((prev) => {
        const updated = { ...prev };
        for (const k of PANEL_UNIT_KEYS) {
          updated[`${ticker}:${k}`] = nextUnit;
        }
        try {
          window.localStorage.setItem(PANEL_UNITS_KEY, JSON.stringify(updated));
        } catch {
          /* ignore */
        }
        return updated;
      });
    },
    [ticker]
  );

  const [sparkWin, setSparkWin] = useState<"1h" | "4h" | "24h">("4h");
  const [sparkLive, setSparkLive] = useState(true);
  const [positions, setPositions] = useState<"oi" | "oi_vol">("oi_vol");
  const [customizing, setCustomizing] = useState(false);
  const [zoomedPanel, setZoomedPanel] = useState<string | null>(null);
  const [layout, setLayout] = useState<Layout>(readLayout);
  const { width, containerRef } = useContainerWidth();

  const [state, setState] = useState<DashboardState | null>(null);
  const [sparklines, setSparklines] = useState<SparklineSeries | null>(null);
  const [folego, setFolego] = useState<FolegoResponse | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    const [rSt, rSp, rFol] = await Promise.allSettled([
      api.dashboardState(ticker, ticker, positions),
      api.dashboardSparklines(sparkWin),
      api.dashboardFolego(ticker),
    ]);
    if (rSt.status === "fulfilled") {
      setState(rSt.value);
      setLoadError(null);
    } else {
      setLoadError(rSt.reason instanceof Error ? rSt.reason.message : String(rSt.reason ?? "Falha ao carregar painel"));
    }
    if (rSp.status === "fulfilled") setSparklines(rSp.value);
    if (rFol.status === "fulfilled") setFolego(rFol.value);
  }, [ticker, positions, sparkWin]);

  useEffect(() => {
    loadAll();
    const id = window.setInterval(() => {
      void api.dashboardSparklines(sparkWin).then(setSparklines).catch(() => {});
      void api.dashboardFolego(ticker).then(setFolego).catch(() => {});
    }, sparkLive ? 2000 : 8000);

    const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
    const wsUrl = `${proto}//${window.location.host}/ws/dashboard?ticker=${encodeURIComponent(ticker)}&unit=${encodeURIComponent(ticker)}&positions=${encodeURIComponent(positions)}`;
    let ws: WebSocket | null = null;
    let closed = false;
    let reconnectTimer: number | null = null;

    const connectWs = () => {
      if (closed) return;
      try {
        ws = new WebSocket(wsUrl);
        ws.onmessage = (ev) => {
          try {
            const nextState = JSON.parse(ev.data) as DashboardState;
            setState(nextState);
          } catch {
            /* ignore malformed frame */
          }
        };
        ws.onclose = () => {
          if (!closed) {
            reconnectTimer = window.setTimeout(connectWs, 1500);
          }
        };
        ws.onerror = () => {
          ws?.close();
        };
      } catch {
        reconnectTimer = window.setTimeout(connectWs, 2500);
      }
    };
    connectWs();

    const fallbackPoll = window.setInterval(() => {
      if (!ws || ws.readyState !== WebSocket.OPEN) {
        void loadAll();
      }
    }, 3000);

    return () => {
      closed = true;
      window.clearInterval(id);
      window.clearInterval(fallbackPoll);
      if (reconnectTimer != null) window.clearTimeout(reconnectTimer);
      ws?.close();
    };
  }, [loadAll, sparkLive, ticker, sparkWin]);

  useEffect(() => {
    if (!zoomedPanel) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setZoomedPanel(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [zoomedPanel]);

  const handleLayoutChange = (next: Layout) => {
    setLayout(next);
    try {
      window.localStorage.setItem(LAYOUT_KEY, JSON.stringify(next));
    } catch {
      /* ignore */
    }
  };

  const panelStates = useMemo(() => {
    if (!state) return null;
    const cache: Record<string, DashboardState> = {};
    for (const key of PANEL_UNIT_KEYS) {
      cache[key] = convertDashboardState(state, getPanelUnit(key));
    }
    return cache;
  }, [state, getPanelUnit]);

  const renderPanelContent = (key: string) => {
    if (!state || !panelStates) return null;
    switch (key) {
      case "sparklines":
        return (
          <MacroSparklines
            data={sparklines}
            windowVal={sparkWin}
            liveMode={sparkLive}
            onChangeWindow={(w, live) => {
              setSparkWin(w);
              setSparkLive(live);
            }}
          />
        );
      case "risk_sectors":
        return <RiskSectorsMegacaps state={state} />;
      case "main_chart": {
        const u = getPanelUnit("main_chart");
        return (
          <NasdaqMainChart
            state={panelStates.main_chart}
            unit={u}
            unitOptions={unitOptions}
            onSelectUnit={(next) => setPanelUnit("main_chart", next)}
          />
        );
      }
      case "heatmap":
        return <NasdaqHeatmap state={state} />;
      case "iv_band": {
        const u = getPanelUnit("iv_band");
        return (
          <IvBandChart
            state={panelStates.iv_band}
            unit={u}
            unitOptions={unitOptions}
            onSelectUnit={(next) => setPanelUnit("iv_band", next)}
          />
        );
      }
      case "folego":
        return <FolegoPanel data={folego} />;
      case "ruler": {
        const u = getPanelUnit("ruler");
        return (
          <LevelRuler
            state={panelStates.ruler}
            unit={u}
            unitOptions={unitOptions}
            onSelectUnit={(next) => setPanelUnit("ruler", next)}
          />
        );
      }
      case "day_map": {
        const u = getPanelUnit("day_map");
        return (
          <DayMapZones
            state={panelStates.day_map}
            unit={u}
            unitOptions={unitOptions}
            onSelectUnit={(next) => setPanelUnit("day_map", next)}
          />
        );
      }
      case "footer": {
        const u = getPanelUnit("footer");
        return (
          <DashboardFooter
            state={panelStates.footer}
            unit={u}
            unitOptions={unitOptions}
            onSelectUnit={(next) => setPanelUnit("footer", next)}
          />
        );
      }
      case "expiry_matrix": {
        const u = getPanelUnit("expiry_matrix");
        return (
          <GexByExpiryMatrix
            state={panelStates.expiry_matrix}
            unit={u}
            unitOptions={unitOptions}
            onSelectUnit={(next) => setPanelUnit("expiry_matrix", next)}
          />
        );
      }
      case "beyond_gex": {
        const u = getPanelUnit("beyond_gex");
        return (
          <OptionsBeyondGex
            state={panelStates.beyond_gex}
            unit={u}
            unitOptions={unitOptions}
            onSelectUnit={(next) => setPanelUnit("beyond_gex", next)}
          />
        );
      }
      default:
        return null;
    }
  };

  const zoomBtn = (key: string) => (
    <button
      type="button"
      className="op-zoom-btn"
      title="Expandir painel (zoom)"
      onClick={() => setZoomedPanel(key)}
    >
      ⤢
    </button>
  );

  const livePriceView =
    globalUnit === "MNQ" || globalUnit === "NQ" || globalUnit === "MES" || globalUnit === "ES" ? "futures" : "index";

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <LiveMap
        initialTicker={ticker}
        onTicker={onTicker ?? (() => {})}
        priceView={livePriceView}
        onPriceViewChange={(pv) => {
          if (pv === "futures") {
            setAllPanelUnits(ticker === "SPY" || ticker === "SPX" ? "MES" : "MNQ");
          } else {
            setAllPanelUnits(ticker);
          }
        }}
      />
      <div className={`op-dashboard ${customizing ? "customizing" : ""}`} ref={containerRef as React.RefObject<HTMLDivElement>}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 8, flexWrap: "wrap" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
            {unitOptions.length > 1 && (
              <>
                <span className="op-muted" style={{ fontSize: 11 }}>Unidade (todos os painéis):</span>
                {unitOptions.map((u) => (
                  <button
                    key={u}
                    type="button"
                    className={`op-pill ${globalUnit === u ? "active" : ""}`}
                    onClick={() => setAllPanelUnits(u)}
                  >
                    {u}
                  </button>
                ))}
              </>
            )}
            <span className="op-muted" style={{ fontSize: 11, marginLeft: 8 }}>Base Walls:</span>
            <button
              type="button"
              className={`op-pill ${positions === "oi_vol" ? "active" : ""}`}
              onClick={() => setPositions("oi_vol")}
              title="Open Interest + Volume intradiário (0DTE / fluxo institucional)"
            >
              OI + Vol
            </button>
            <button
              type="button"
              className={`op-pill ${positions === "oi" ? "active" : ""}`}
              onClick={() => setPositions("oi")}
              title="Apenas Open Interest oficial do fechamento anterior"
            >
              OI
            </button>
          </div>
          <div style={{ display: "flex", gap: 6 }}>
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

        {!state || !panelStates ? (
          <div className="op-card" style={{ padding: 32, textAlign: "center", display: "flex", flexDirection: "column", alignItems: "center", gap: 10 }}>
            <div>{loadError ? `Erro ao carregar Painel Operacional: ${loadError}` : "Carregando Painel Operacional..."}</div>
            {loadError && (
              <button type="button" className="op-btn primary" onClick={() => void loadAll()}>
                Tentar novamente
              </button>
            )}
          </div>
        ) : (
          <>
            <KpiRibbon
              state={panelStates.kpi}
              unit={getPanelUnit("kpi")}
              unitOptions={unitOptions}
              onSelectUnit={(next) => setPanelUnit("kpi", next)}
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
            <div key="sparklines" className="op-panel-wrap">
              {zoomBtn("sparklines")}
              {renderPanelContent("sparklines")}
            </div>

            <div key="risk_sectors" className="op-panel-wrap">
              {zoomBtn("risk_sectors")}
              {renderPanelContent("risk_sectors")}
            </div>

            <div key="main_chart" className="op-panel-wrap">
              {zoomBtn("main_chart")}
              {renderPanelContent("main_chart")}
            </div>

            <div key="heatmap" className="op-panel-wrap">
              {zoomBtn("heatmap")}
              {renderPanelContent("heatmap")}
            </div>

            <div key="iv_band" className="op-panel-wrap">
              {zoomBtn("iv_band")}
              {renderPanelContent("iv_band")}
            </div>

            <div key="folego" className="op-panel-wrap">
              {zoomBtn("folego")}
              {renderPanelContent("folego")}
            </div>

            <div key="ruler" className="op-panel-wrap">
              {zoomBtn("ruler")}
              {renderPanelContent("ruler")}
            </div>

            <div key="day_map" className="op-panel-wrap">
              {zoomBtn("day_map")}
              {renderPanelContent("day_map")}
            </div>

            <div key="footer" className="op-panel-wrap">
              {zoomBtn("footer")}
              {renderPanelContent("footer")}
            </div>
          </ResponsiveGridLayout>
          <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 10 }}>
            <div className="op-panel-wrap">
              {zoomBtn("expiry_matrix")}
              {renderPanelContent("expiry_matrix")}
            </div>
            <div className="op-panel-wrap">
              {zoomBtn("beyond_gex")}
              {renderPanelContent("beyond_gex")}
            </div>
          </div>
          </>
        )}
      </div>

      {zoomedPanel && (
        <div
          className="op-zoom-modal"
          onClick={(e) => {
            if (e.target === e.currentTarget) setZoomedPanel(null);
          }}
        >
          <div className="op-zoom-modal-inner">
            <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 8 }}>
              <button type="button" className="op-btn primary" onClick={() => setZoomedPanel(null)}>
                ✕ Fechar zoom
              </button>
            </div>
            <div style={{ flex: 1, overflow: "auto", minHeight: 0 }}>
              {renderPanelContent(zoomedPanel)}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
