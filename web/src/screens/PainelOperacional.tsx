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

const LAYOUT_KEY = "gexlab.painel.layout.v8";
const PANEL_UNITS_KEY = "gexlab.painel.units.v1";
const VISIBILITY_KEY = "gexlab.painel.visibility.v1";

const PANEL_UNIT_KEYS = ["kpi", "main_chart", "iv_band", "ruler", "day_map", "footer", "expiry_matrix", "beyond_gex"] as const;

type PresetId = "completo" | "limpo" | "scalp" | "custom";

interface PanelMeta {
  key: string;
  label: string;
}

const PANEL_CATALOG: PanelMeta[] = [
  { key: "main_chart", label: "Gráfico M1 + GEX" },
  { key: "iv_band", label: "Banda IV (41 níveis)" },
  { key: "ruler", label: "Régua de Níveis" },
  { key: "risk_sectors", label: "Risco & Setores" },
  { key: "day_map", label: "Mapa do Dia" },
  { key: "sparklines", label: "Dólar, Juros e VIX" },
  { key: "heatmap", label: "Mapa de Calor (29)" },
  { key: "folego", label: "Medidor de Fôlego" },
  { key: "footer", label: "GEX Strike / Sessões" },
  { key: "expiry_matrix", label: "GEX por Vencimento" },
  { key: "beyond_gex", label: "Além do GEX" },
];

const DEFAULT_LAYOUT: LayoutItem[] = [
  { i: "sparklines", x: 0, y: 0, w: 12, h: 6, minW: 4, minH: 5 },
  { i: "risk_sectors", x: 0, y: 6, w: 12, h: 9, minW: 4, minH: 6 },
  { i: "main_chart", x: 0, y: 15, w: 8, h: 14, minW: 4, minH: 8 },
  { i: "heatmap", x: 8, y: 15, w: 4, h: 14, minW: 3, minH: 8 },
  { i: "iv_band", x: 0, y: 29, w: 12, h: 14, minW: 4, minH: 8 },
  { i: "folego", x: 0, y: 43, w: 12, h: 7, minW: 4, minH: 5 },
  { i: "ruler", x: 0, y: 50, w: 4, h: 10, minW: 3, minH: 6 },
  { i: "day_map", x: 4, y: 50, w: 8, h: 10, minW: 4, minH: 6 },
  { i: "footer", x: 0, y: 60, w: 12, h: 12, minW: 4, minH: 7 },
  { i: "expiry_matrix", x: 0, y: 72, w: 12, h: 9, minW: 4, minH: 6 },
  { i: "beyond_gex", x: 0, y: 81, w: 12, h: 11, minW: 4, minH: 7 },
];

const STACK_HEIGHTS_NARROW: Record<string, number> = {
  sparklines: 12,
  risk_sectors: 18,
  main_chart: 15,
  heatmap: 17,
  iv_band: 17,
  folego: 10,
  ruler: 10,
  day_map: 17,
  footer: 20,
  expiry_matrix: 10,
  beyond_gex: 22,
};

const STACK_HEIGHTS_TABLET: Record<string, number> = {
  sparklines: 9,
  risk_sectors: 12,
  main_chart: 14,
  heatmap: 13,
  iv_band: 15,
  folego: 7,
  ruler: 9,
  day_map: 13,
  footer: 15,
  expiry_matrix: 10,
  beyond_gex: 15,
};

function buildStackedLayout(items: Layout, cols: number): LayoutItem[] {
  const ordered = [...items].sort((a, b) => (a.y - b.y) || (a.x - b.x));
  const heights = cols <= 2 ? STACK_HEIGHTS_NARROW : STACK_HEIGHTS_TABLET;
  let yCursor = 0;
  return ordered.map((it) => {
    const h = heights[it.i] ?? Math.max(it.h, 10);
    const out: LayoutItem = {
      ...it,
      x: 0,
      y: yCursor,
      w: cols,
      h,
      minW: cols,
      minH: Math.min(it.minH ?? 5, h),
    };
    yCursor += h;
    return out;
  });
}

const PRESET_LAYOUTS: Record<Exclude<PresetId, "custom">, {
  hidden: string[];
  showLiveMap: boolean;
  showKpiRibbon: boolean;
  layout: LayoutItem[];
}> = {
  completo: {
    hidden: [],
    showLiveMap: false,
    showKpiRibbon: true,
    layout: DEFAULT_LAYOUT,
  },
  limpo: {
    hidden: ["sparklines", "heatmap", "folego", "footer", "expiry_matrix", "beyond_gex"],
    showLiveMap: false,
    showKpiRibbon: true,
    layout: [
      { i: "main_chart", x: 0, y: 0, w: 8, h: 14, minW: 4, minH: 8 },
      { i: "ruler", x: 8, y: 0, w: 4, h: 14, minW: 3, minH: 6 },
      { i: "iv_band", x: 0, y: 14, w: 12, h: 14, minW: 4, minH: 8 },
      { i: "risk_sectors", x: 0, y: 28, w: 12, h: 9, minW: 4, minH: 6 },
      { i: "day_map", x: 0, y: 37, w: 12, h: 10, minW: 4, minH: 6 },
      ...DEFAULT_LAYOUT.filter((it) => ["sparklines", "heatmap", "folego", "footer", "expiry_matrix", "beyond_gex"].includes(it.i)),
    ],
  },
  scalp: {
    hidden: ["sparklines", "risk_sectors", "heatmap", "folego", "day_map", "footer", "expiry_matrix", "beyond_gex"],
    showLiveMap: false,
    showKpiRibbon: true,
    layout: [
      { i: "main_chart", x: 0, y: 0, w: 9, h: 15, minW: 4, minH: 8 },
      { i: "ruler", x: 9, y: 0, w: 3, h: 15, minW: 3, minH: 6 },
      { i: "iv_band", x: 0, y: 15, w: 12, h: 14, minW: 4, minH: 8 },
      ...DEFAULT_LAYOUT.filter((it) => !["main_chart", "ruler", "iv_band"].includes(it.i)),
    ],
  },
};

interface VisibilityState {
  hidden: string[];
  showLiveMap: boolean;
  showKpiRibbon: boolean;
  preset: PresetId;
}

function readVisibility(): VisibilityState {
  try {
    const raw = window.localStorage.getItem(VISIBILITY_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<VisibilityState>;
      return {
        hidden: Array.isArray(parsed.hidden) ? parsed.hidden : [],
        showLiveMap: parsed.showLiveMap ?? true,
        showKpiRibbon: parsed.showKpiRibbon ?? true,
        preset: parsed.preset ?? "completo",
      };
    }
  } catch {
    /* ignore storage error */
  }
  return { hidden: [], showLiveMap: true, showKpiRibbon: true, preset: "completo" };
}

function readLayout(): Layout {
  try {
    const raw = window.localStorage.getItem(LAYOUT_KEY);
    if (raw) {
      const saved = JSON.parse(raw) as LayoutItem[];
      const map = new Map(saved.map((it) => [it.i, it]));
      return DEFAULT_LAYOUT.map((def) => ({ ...def, ...(map.get(def.i) ?? {}) }));
    }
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
  const [visibility, setVisibility] = useState<VisibilityState>(readVisibility);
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
            setState((prev) => {
              if (!nextState.candles_m1 && nextState.candles_m1_delta && prev?.candles_m1) {
                const merged = [...prev.candles_m1];
                for (const db of nextState.candles_m1_delta) {
                  if (merged.length && merged[merged.length - 1].time === db.time) {
                    merged[merged.length - 1] = db;
                  } else if (!merged.length || db.time > merged[merged.length - 1].time) {
                    merged.push(db);
                  }
                }
                return { ...nextState, candles_m1: merged };
              }
              return nextState;
            });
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

  const saveVisibility = useCallback((next: VisibilityState) => {
    setVisibility(next);
    try {
      window.localStorage.setItem(VISIBILITY_KEY, JSON.stringify(next));
    } catch {
      /* ignore */
    }
  }, []);

  const [activeBp, setActiveBp] = useState<string>("lg");

  const handleLayoutChange = (nextVisible: Layout) => {
    if ((activeBp !== "lg" && activeBp !== "md") || width < 996) return;
    const nextMap = new Map(nextVisible.map((it) => [it.i, it]));
    setLayout((prev) => {
      const merged = prev.map((it) => nextMap.get(it.i) ?? it);
      try {
        window.localStorage.setItem(LAYOUT_KEY, JSON.stringify(merged));
      } catch {
        /* ignore */
      }
      return merged;
    });
  };

  const applyPreset = (presetId: Exclude<PresetId, "custom">) => {
    const p = PRESET_LAYOUTS[presetId];
    setLayout(p.layout);
    try {
      window.localStorage.setItem(LAYOUT_KEY, JSON.stringify(p.layout));
    } catch {
      /* ignore */
    }
    saveVisibility({
      hidden: p.hidden,
      showLiveMap: p.showLiveMap,
      showKpiRibbon: p.showKpiRibbon,
      preset: presetId,
    });
  };

  const togglePanelVisible = (panelKey: string) => {
    const isHidden = visibility.hidden.includes(panelKey);
    const nextHidden = isHidden
      ? visibility.hidden.filter((k) => k !== panelKey)
      : [...visibility.hidden, panelKey];
    saveVisibility({ ...visibility, hidden: nextHidden, preset: "custom" });
  };

  const visibleLayout = useMemo(() => {
    const hiddenSet = new Set(visibility.hidden);
    return layout.filter((it) => !hiddenSet.has(it.i));
  }, [layout, visibility.hidden]);

  const smLayout = useMemo(() => buildStackedLayout(visibleLayout, 6), [visibleLayout]);
  const xsLayout = useMemo(() => buildStackedLayout(visibleLayout, 4), [visibleLayout]);
  const xxsLayout = useMemo(() => buildStackedLayout(visibleLayout, 2), [visibleLayout]);

  const visiblePanelKeys = useMemo(() => {
    const hiddenSet = new Set(visibility.hidden);
    return PANEL_CATALOG.map((p) => p.key).filter((k) => !hiddenSet.has(k));
  }, [visibility.hidden]);

  const panelStates = useMemo(() => {
    if (!state) return null;
    const byUnit: Record<string, DashboardState> = {};
    const cache: Record<string, DashboardState> = {};
    for (const key of PANEL_UNIT_KEYS) {
      const u = getPanelUnit(key);
      if (!byUnit[u]) {
        byUnit[u] = convertDashboardState(state, u);
      }
      cache[key] = byUnit[u];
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
            positions={positions}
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

  const hideBtn = (key: string) =>
    customizing ? (
      <button
        type="button"
        className="op-hide-btn"
        title="Ocultar painel"
        onClick={() => togglePanelVisible(key)}
      >
        ×
      </button>
    ) : null;

  const livePriceView =
    globalUnit === "MNQ" || globalUnit === "NQ" || globalUnit === "MES" || globalUnit === "ES" ? "futures" : "index";

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      {visibility.showLiveMap && (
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
      )}
      <div className={`op-dashboard ${customizing ? "customizing" : ""}`} ref={containerRef as React.RefObject<HTMLDivElement>}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 8, flexWrap: "wrap" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
            {!visibility.showLiveMap && onTicker && (
              <>
                <span className="op-muted" style={{ fontSize: 11 }}>Ativo:</span>
                {(["SPY", "QQQ", "SPX", "NDX"] as const).map((tk) => (
                  <button
                    key={tk}
                    type="button"
                    className={`op-pill ${ticker === tk ? "active" : ""}`}
                    onClick={() => onTicker(tk)}
                  >
                    {tk}
                  </button>
                ))}
              </>
            )}
            {unitOptions.length > 1 && (
              <>
                <span className="op-muted" style={{ fontSize: 11, marginLeft: !visibility.showLiveMap ? 6 : 0 }}>Unidade:</span>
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
            {panelStates?.beyond_gex?.data_quality && (() => {
              const dq = panelStates.beyond_gex.data_quality;
              const ok = dq.status === "ok";
              return (
                <span
                  className="op-pill"
                  style={{
                    cursor: "default",
                    marginLeft: 4,
                    borderColor: ok ? "rgba(0, 212, 166, 0.35)" : "rgba(245, 185, 66, 0.45)",
                    color: ok ? "var(--op-green, #00d4a6)" : "var(--op-amber, #f5b942)",
                  }}
                  title={
                    dq.warnings.length
                      ? dq.warnings.join(" · ")
                      : `Cadeia válida: ${dq.valid_contracts}/${dq.total_contracts}`
                  }
                >
                  {ok
                    ? `Confiável · ${dq.valid_pct.toFixed(0)}% cadeia (${dq.valid_contracts})`
                    : `Atenção (${dq.warnings.length}) · ${dq.valid_pct.toFixed(0)}% cadeia (${dq.valid_contracts})`}
                </span>
              );
            })()}
            {panelStates?.beyond_gex?.mex_execution && (() => {
              const mx = panelStates.beyond_gex.mex_execution;
              const wallMap: Record<string, string> = {
                rejeicao: "Rejeição",
                rompimento: "Rompimento",
                aceitacao: "Aceitação",
                testando: "Testando",
                intacta: "Intacta",
              };
              const wallLbl = wallMap[mx.active_wall_state] ?? mx.active_wall_state;
              return (
                <>
                  <span
                    className="op-pill"
                    style={{ cursor: "default", borderColor: "rgba(56, 189, 248, 0.35)", color: "#38bdf8" }}
                    title={`Perfil macro: ${mx.macro_profile.toUpperCase()} · EM via ${mx.em_source}${mx.disable_0dte ? " · 0DTE desativado (>18h BRT)" : ""}`}
                  >
                    Wall: {wallLbl}
                  </span>
                  <span
                    className="op-pill"
                    style={{
                      cursor: "default",
                      borderColor: mx.window_blocked ? "rgba(245, 185, 66, 0.45)" : "rgba(0, 212, 166, 0.3)",
                      color: mx.window_blocked ? "var(--op-amber, #f5b942)" : "var(--op-green, #00d4a6)",
                    }}
                    title={mx.blocked_reasons.length ? mx.blocked_reasons.join(" · ") : `Horário BRT ${mx.brt_time} liberado`}
                  >
                    {mx.window_blocked ? `Pausa (${mx.blocked_reasons[0]})` : `Janela OK (${mx.brt_time})`}
                  </span>
                  {mx.exit_on_macro_flip && (
                    <span
                      className="op-pill"
                      style={{ cursor: "default", borderColor: "rgba(239, 68, 68, 0.55)", color: "#ef4444", fontWeight: 700 }}
                      title="Gestão ativa MEX: tese macro inverteu ou acelerou contra"
                    >
                      SAÍDA: Macro inverteu
                    </span>
                  )}
                </>
              );
            })()}
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
            <span className="op-muted" style={{ fontSize: 11 }}>Visão:</span>
            {(
              [
                ["completo", "Completo"],
                ["limpo", "Operacional Limpo"],
                ["scalp", "Scalp M1"],
              ] as const
            ).map(([pid, label]) => (
              <button
                key={pid}
                type="button"
                className={`op-pill ${visibility.preset === pid ? "active" : ""}`}
                onClick={() => applyPreset(pid)}
              >
                {label}
              </button>
            ))}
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
                onClick={() => applyPreset("completo")}
              >
                Resetar
              </button>
            )}
          </div>
        </div>

        {customizing && (
          <div className="op-custom-bar">
            <span className="op-muted" style={{ fontSize: 11, fontWeight: 600 }}>Painéis ativos (arraste por ⋮⋮ e redimensione pelo canto):</span>
            <button
              type="button"
              className={`op-pill ${visibility.showLiveMap ? "active" : ""}`}
              onClick={() => saveVisibility({ ...visibility, showLiveMap: !visibility.showLiveMap, preset: "custom" })}
            >
              {visibility.showLiveMap ? "✓" : "+"} Live Map
            </button>
            <button
              type="button"
              className={`op-pill ${visibility.showKpiRibbon ? "active" : ""}`}
              onClick={() => saveVisibility({ ...visibility, showKpiRibbon: !visibility.showKpiRibbon, preset: "custom" })}
            >
              {visibility.showKpiRibbon ? "✓" : "+"} Barra KPIs
            </button>
            {PANEL_CATALOG.map((p) => {
              const on = !visibility.hidden.includes(p.key);
              return (
                <button
                  key={p.key}
                  type="button"
                  className={`op-pill ${on ? "active" : ""}`}
                  onClick={() => togglePanelVisible(p.key)}
                >
                  {on ? "✓" : "+"} {p.label}
                </button>
              );
            })}
          </div>
        )}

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
            {visibility.showKpiRibbon && (
              <KpiRibbon
                state={panelStates.kpi}
                unit={getPanelUnit("kpi")}
                unitOptions={unitOptions}
                onSelectUnit={(next) => setPanelUnit("kpi", next)}
              />
            )}

            <ResponsiveGridLayout
              className="layout"
              width={width}
              layouts={{
                lg: visibleLayout,
                md: visibleLayout,
                sm: smLayout,
                xs: xsLayout,
                xxs: xxsLayout,
              }}
              breakpoints={{ lg: 1200, md: 996, sm: 768, xs: 480, xxs: 0 }}
              cols={{ lg: 12, md: 12, sm: 6, xs: 4, xxs: 2 }}
              rowHeight={38}
              margin={width < 640 ? [8, 8] : [10, 10]}
              dragConfig={{ enabled: customizing && (activeBp === "lg" || activeBp === "md"), handle: ".op-drag-handle" }}
              resizeConfig={{ enabled: customizing && (activeBp === "lg" || activeBp === "md") }}
              onBreakpointChange={(bp: string) => setActiveBp(bp)}
              onLayoutChange={(cur: Layout) => handleLayoutChange(cur)}
            >
              {visiblePanelKeys.map((key) => (
                <div key={key} className="op-panel-wrap">
                  {hideBtn(key)}
                  {zoomBtn(key)}
                  {renderPanelContent(key)}
                </div>
              ))}
            </ResponsiveGridLayout>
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
