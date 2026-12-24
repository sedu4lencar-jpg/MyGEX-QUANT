import { useEffect, useMemo, useRef, useState } from "react";
import { createChart, ColorType, type IChartApi, type ISeriesApi, type SeriesMarker, type Time, type UTCTimestamp } from "lightweight-charts";
import type { DashboardState } from "../../api/dashboardTypes";

interface Props {
  state: DashboardState;
  unit?: string;
  unitOptions?: string[];
  onSelectUnit?: (u: string) => void;
}

const WINDOWS: Array<{ label: string; bars: number }> = [
  { label: "1h", bars: 60 },
  { label: "3h", bars: 180 },
  { label: "6h", bars: 360 },
  { label: "12h", bars: 720 },
  { label: "Tudo", bars: 99999 },
];

function fmtGexShort(v: number): string {
  const a = Math.abs(v);
  const s = v >= 0 ? "+" : "-";
  if (a >= 1e9) return `${s}${(a / 1e9).toFixed(1)}B`;
  if (a >= 1e6) return `${s}${(a / 1e6).toFixed(0)}M`;
  if (a >= 1e3) return `${s}${(a / 1e3).toFixed(0)}K`;
  return `${s}${a.toFixed(0)}`;
}

export default function NasdaqMainChart({ state, unit, unitOptions, onSelectUnit }: Props) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const didFitRef = useRef<string>("");

  const [winLabel, setWinLabel] = useState("6h");
  const [showGexProfile, setShowGexProfile] = useState(true);
  const [showFolegoOverlay, setShowFolegoOverlay] = useState(false);
  const [soundAlert, setSoundAlert] = useState(false);
  const [hoverInfo, setHoverInfo] = useState<{
    time: string;
    open: number;
    high: number;
    low: number;
    close: number;
  } | null>(null);
  const [overlayBars, setOverlayBars] = useState<Array<{ strike: number; y: number; net_gex: number }>>([]);
  const [activePills, setActivePills] = useState<Record<string, boolean>>({
    GEX: true,
    "Ao vivo": true,
    Sessão: false,
  });

  const togglePill = (p: string) => setActivePills((prev) => ({ ...prev, [p]: !prev[p] }));

  const allBars = state.candles_m1;

  const applyWindowRange = (label: string) => {
    const chart = chartRef.current;
    if (!chart || !allBars.length) return;
    const w = WINDOWS.find((x) => x.label === label) ?? WINDOWS[2];
    const total = allBars.length;
    if (w.bars >= total) {
      chart.timeScale().fitContent();
    } else {
      chart.timeScale().setVisibleLogicalRange({
        from: Math.max(0, total - w.bars),
        to: total + 6,
      });
    }
  };

  const handleSelectWindow = (label: string) => {
    setWinLabel(label);
    applyWindowRange(label);
  };

  const handleZoom = (factor: number) => {
    const chart = chartRef.current;
    if (!chart) return;
    const range = chart.timeScale().getVisibleLogicalRange();
    if (!range) return;
    const span = range.to - range.from;
    const newSpan = Math.max(15, Math.min(allBars.length + 20, span * factor));
    const center = (range.from + range.to) / 2;
    chart.timeScale().setVisibleLogicalRange({
      from: center - newSpan / 2,
      to: center + newSpan / 2,
    });
  };

  const syncGexOverlay = useMemo(() => {
    return () => {
      const series = seriesRef.current;
      if (!series) return;
      const mapped: Array<{ strike: number; y: number; net_gex: number }> = [];
      for (const g of state.gex_by_strike) {
        const y = series.priceToCoordinate(g.strike);
        if (y != null && Number.isFinite(y) && y >= 8 && y <= 460) {
          mapped.push({ strike: g.strike, y, net_gex: g.net_gex });
        }
      }
      setOverlayBars(mapped);
    };
  }, [state.gex_by_strike]);

  useEffect(() => {
    if (!containerRef.current) return;
    const el = containerRef.current;
    const fmtBrt = (utcSec: number, withDate = false) =>
      new Date(utcSec * 1000).toLocaleTimeString("pt-BR", {
        timeZone: "America/Sao_Paulo",
        hour: "2-digit",
        minute: "2-digit",
        ...(withDate ? { day: "2-digit", month: "2-digit" } : {}),
      });

    const chart = createChart(el, {
      layout: {
        background: { type: ColorType.Solid, color: "#0a0e17" },
        textColor: "#9fb0c7",
      },
      localization: {
        locale: "pt-BR",
        timeFormatter: (t: Time) => fmtBrt(Number(t), true),
      },
      grid: {
        vertLines: { color: "#151d2b" },
        horzLines: { color: "#151d2b" },
      },
      crosshair: {
        mode: 0,
      },
      handleScroll: {
        mouseWheel: true,
        pressedMouseMove: true,
        horzTouchDrag: true,
        vertTouchDrag: true,
      },
      handleScale: {
        axisPressedMouseMove: { time: true, price: true },
        mouseWheel: true,
        pinch: true,
      },
      width: el.clientWidth,
      height: Math.max(el.clientHeight, 340),
      timeScale: {
        timeVisible: true,
        secondsVisible: false,
        rightOffset: 6,
        tickMarkFormatter: (t: Time, markType: number) => fmtBrt(Number(t), markType <= 2),
      },
    });
    const series = chart.addCandlestickSeries({
      upColor: "#22c55e",
      downColor: "#ef4444",
      borderVisible: false,
      wickUpColor: "#22c55e",
      wickDownColor: "#ef4444",
    });
    chartRef.current = chart;
    seriesRef.current = series;

    chart.subscribeCrosshairMove((param) => {
      if (!param.time || !param.seriesData) {
        setHoverInfo(null);
        return;
      }
      const d = param.seriesData.get(series) as { open: number; high: number; low: number; close: number } | undefined;
      if (!d) {
        setHoverInfo(null);
        return;
      }
      setHoverInfo({
        time: fmtBrt(Number(param.time), false),
        open: d.open,
        high: d.high,
        low: d.low,
        close: d.close,
      });
    });

    const ro = new ResizeObserver(() => {
      if (containerRef.current && chartRef.current) {
        chartRef.current.applyOptions({
          width: containerRef.current.clientWidth,
          height: Math.max(containerRef.current.clientHeight, 340),
        });
      }
    });
    ro.observe(el);

    return () => {
      ro.disconnect();
      chart.remove();
      chartRef.current = null;
      seriesRef.current = null;
    };
  }, []);

  useEffect(() => {
    const series = seriesRef.current;
    const chart = chartRef.current;
    if (!series || !chart) return;
    series.setData(
      allBars.map((b) => ({
        time: b.time as UTCTimestamp,
        open: b.open,
        high: b.high,
        low: b.low,
        close: b.close,
      }))
    );

    const fitKey = `${state.ticker}:${state.unit}`;
    if (allBars.length > 0 && didFitRef.current !== fitKey) {
      applyWindowRange(winLabel);
      didFitRef.current = fitKey;
    }

    if (showFolegoOverlay && allBars.length >= 10) {
      const markers: SeriesMarker<Time>[] = [];
      for (let i = 3; i < allBars.length - 3; i += 12) {
        const b = allBars[i];
        const isLocalHigh = b.high >= allBars[i - 1].high && b.high >= allBars[i + 1].high;
        const isLocalLow = b.low <= allBars[i - 1].low && b.low <= allBars[i + 1].low;
        if (isLocalHigh) {
          markers.push({ time: b.time as UTCTimestamp, position: "aboveBar", color: "#f59e0b", shape: "arrowDown", text: "Ex" });
        } else if (isLocalLow) {
          markers.push({ time: b.time as UTCTimestamp, position: "belowBar", color: "#38bdf8", shape: "arrowUp", text: "Ex" });
        }
      }
      series.setMarkers(markers);
    } else {
      series.setMarkers([]);
    }

    const gexAtStrike = (px: number | null, side: "call" | "put" | "net" = "net") => {
      if (px == null) return "";
      const maxTol = Math.max(0.6, state.kpis.spot * 0.0025);
      let bestDiff = maxTol;
      let row: (typeof state.gex_by_strike)[number] | undefined;
      for (const g of state.gex_by_strike) {
        const diff = Math.abs(g.strike - px);
        if (diff <= bestDiff) {
          bestDiff = diff;
          row = g;
        }
      }
      if (!row) return "";
      const val = side === "call" ? row.call_gex : side === "put" ? row.put_gex : row.net_gex;
      return ` ${fmtGexShort(val)}`;
    };

    const lines: Array<ReturnType<typeof series.createPriceLine>> = [];
    const spot = state.kpis.spot;
    const sigDay = Math.max(state.day_map.sigma_day, 0.05);

    const addLine = (price: number | null, title: string, color: string, dashed = false) => {
      if (price == null) return;
      const z = ((price - spot) / sigDay).toFixed(1);
      lines.push(
        series.createPriceLine({
          price,
          color,
          lineWidth: 1,
          lineStyle: dashed ? 2 : 0,
          axisLabelVisible: true,
          title: `${title} ${Number(z) >= 0 ? `+${z}` : z}σ`,
        })
      );
    };

    if (activePills.GEX) {
      const sameCw =
        state.levels.cw_0dte != null &&
        state.levels.cw_14d != null &&
        Math.abs(state.levels.cw_0dte - state.levels.cw_14d) < 1e-4;
      if (sameCw) {
        addLine(state.levels.cw_0dte, `Call wall 0DTE/14d${gexAtStrike(state.levels.cw_0dte, "call")}`, "#22c55e", false);
      } else {
        addLine(state.levels.cw_14d, `Call wall +14d${gexAtStrike(state.levels.cw_14d, "call")}`, "#16a34a", true);
        addLine(state.levels.cw_0dte, `Call wall 0DTE${gexAtStrike(state.levels.cw_0dte, "call")}`, "#22c55e", false);
      }

      addLine(state.levels.gamma_flip, "Flip pub.", "#f59e0b", false);
      addLine(state.levels.max_pain, "Max pain 0DTE", "#a855f7", true);

      const samePw =
        state.levels.pw_0dte != null &&
        state.levels.pw_14d != null &&
        Math.abs(state.levels.pw_0dte - state.levels.pw_14d) < 1e-4;
      if (samePw) {
        addLine(state.levels.pw_0dte, `Put wall 0DTE/14d${gexAtStrike(state.levels.pw_0dte, "put")}`, "#ef4444", false);
      } else {
        addLine(state.levels.pw_0dte, `Put wall 0DTE${gexAtStrike(state.levels.pw_0dte, "put")}`, "#ef4444", false);
        addLine(state.levels.pw_14d, `Put wall 14d${gexAtStrike(state.levels.pw_14d, "put")}`, "#dc2626", true);
      }
    }
    if (activePills["Ao vivo"]) {
      addLine(state.kpis.vwap, "VWAP", "#60a5fa", true);
    }
    if (activePills.Sessão) {
      addLine(state.day_map.open, "Abertura", "#94a3b8", true);
      addLine(state.day_map.overnight_high, "ON High", "#64748b", true);
      addLine(state.day_map.overnight_low, "ON Low", "#64748b", true);
    }

    const raf = requestAnimationFrame(syncGexOverlay);
    const onRangeChange = () => syncGexOverlay();
    chart.timeScale().subscribeVisibleLogicalRangeChange(onRangeChange);

    return () => {
      cancelAnimationFrame(raf);
      chart.timeScale().unsubscribeVisibleLogicalRangeChange(onRangeChange);
      lines.forEach((l) => series.removePriceLine(l));
    };
  }, [allBars, state, activePills, showFolegoOverlay, syncGexOverlay, winLabel]);

  useEffect(() => {
    if (!soundAlert || state.kpis.flip_dist_live == null) return;
    if (Math.abs(state.kpis.flip_dist_live) <= 5.0) {
      try {
        const ctx = new AudioContext();
        const osc = ctx.createOscillator();
        osc.frequency.value = 660;
        osc.connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + 0.08);
      } catch {
        /* ignore audio autoplay blocks */
      }
    }
  }, [soundAlert, state.kpis.flip_dist_live]);

  const maxAbsGex = Math.max(...overlayBars.map((g) => Math.abs(g.net_gex)), 1);
  const gexVisible = showGexProfile && activePills.GEX;
  const activeUnit = unit ?? state.unit ?? state.ticker;

  return (
    <div className="op-card">
      <div className="op-card-header">
        <span className="op-drag-handle" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          <span className="op-drag-dots">⋮⋮</span> {activeUnit} · M1
          {unitOptions && unitOptions.length > 1 && onSelectUnit && (
            <span style={{ display: "inline-flex", gap: 3, marginLeft: 4 }}>
              {unitOptions.map((u) => (
                <button
                  key={u}
                  type="button"
                  className={`op-pill ${activeUnit === u ? "active" : ""}`}
                  style={{ padding: "1px 6px", fontSize: 10 }}
                  onClick={() => onSelectUnit(u)}
                >
                  {u}
                </button>
              ))}
            </span>
          )}
        </span>
        <div className="op-toolbar-group">
          {WINDOWS.map((w) => (
            <button
              key={w.label}
              type="button"
              className={`op-pill ${winLabel === w.label ? "active" : ""}`}
              onClick={() => handleSelectWindow(w.label)}
            >
              {w.label}
            </button>
          ))}
          <button type="button" className="op-pill" title="Zoom in" onClick={() => handleZoom(0.65)}>+</button>
          <button type="button" className="op-pill" title="Zoom out" onClick={() => handleZoom(1.5)}>−</button>
          <button type="button" className="op-pill" title="Resetar zoom" onClick={() => applyWindowRange(winLabel)}>Reset</button>
          <button
            type="button"
            className={`op-pill ${showGexProfile ? "active" : ""}`}
            onClick={() => setShowGexProfile((v) => !v)}
          >
            Perfil GEX: {showGexProfile ? "ligado" : "desligado"}
          </button>
          <button
            type="button"
            className={`op-pill ${showFolegoOverlay ? "active" : ""}`}
            onClick={() => setShowFolegoOverlay((v) => !v)}
          >
            Fôlego: {showFolegoOverlay ? "ligado" : "desligado"}
          </button>
          <button
            type="button"
            className={`op-pill ${soundAlert ? "active" : ""}`}
            onClick={() => setSoundAlert((v) => !v)}
          >
            Alerta sonoro: {soundAlert ? "ligado" : "desligado"}
          </button>
        </div>
      </div>

      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6, gap: 8, flexWrap: "wrap" }}>
        <div className="op-toolbar-group">
          {(["GEX", "Ao vivo", "Sessão"] as const).map((p) => (
            <button
              key={p}
              type="button"
              className={`op-pill ${activePills[p] ? "active" : ""}`}
              onClick={() => togglePill(p)}
            >
              {p}
            </button>
          ))}
        </div>
        {hoverInfo && (
          <div style={{ fontSize: 10, fontFamily: "JetBrains Mono", color: "#9fb0c7" }}>
            {hoverInfo.time} · O <b style={{ color: "#e2e8f0" }}>{hoverInfo.open.toFixed(2)}</b> H{" "}
            <b style={{ color: "#22c55e" }}>{hoverInfo.high.toFixed(2)}</b> L{" "}
            <b style={{ color: "#ef4444" }}>{hoverInfo.low.toFixed(2)}</b> C{" "}
            <b style={{ color: "#38bdf8" }}>{hoverInfo.close.toFixed(2)}</b>
          </div>
        )}
      </div>

      <div style={{ position: "relative", flex: 1, minHeight: 340 }}>
        <div ref={containerRef} style={{ width: "100%", height: "100%", minHeight: 340 }} />
        {gexVisible && overlayBars.length > 0 && (
          <svg
            style={{
              position: "absolute",
              top: 0,
              right: 68,
              width: 110,
              height: "100%",
              pointerEvents: "none",
              zIndex: 4,
            }}
          >
            {overlayBars.map((g) => {
              const w = Math.max(4, (Math.abs(g.net_gex) / maxAbsGex) * 92);
              const pos = g.net_gex >= 0;
              return (
                <rect
                  key={g.strike}
                  x={110 - w}
                  y={g.y - 3}
                  width={w}
                  height={6}
                  rx={1.5}
                  fill={pos ? "rgba(34, 197, 94, 0.55)" : "rgba(239, 68, 68, 0.55)"}
                  stroke={pos ? "#22c55e" : "#ef4444"}
                  strokeWidth={0.5}
                />
              );
            })}
          </svg>
        )}
      </div>
    </div>
  );
}
