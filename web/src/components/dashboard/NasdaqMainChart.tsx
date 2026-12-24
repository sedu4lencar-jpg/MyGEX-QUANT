import { useEffect, useMemo, useRef, useState } from "react";
import { createChart, ColorType, type IChartApi, type ISeriesApi, type SeriesMarker, type Time, type UTCTimestamp } from "lightweight-charts";
import type { DashboardState } from "../../api/dashboardTypes";

interface Props {
  state: DashboardState;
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

export default function NasdaqMainChart({ state }: Props) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<ISeriesApi<"Candlestick"> | null>(null);

  const [winLabel, setWinLabel] = useState("6h");
  const [showGexProfile, setShowGexProfile] = useState(true);
  const [showFolegoOverlay, setShowFolegoOverlay] = useState(false);
  const [soundAlert, setSoundAlert] = useState(false);
  const [overlayBars, setOverlayBars] = useState<Array<{ strike: number; y: number; net_gex: number }>>([]);
  const [activePills, setActivePills] = useState<Record<string, boolean>>({
    NIVEIS: true,
    "Zonas-chave": true,
    GEX: true,
    "Ao vivo": true,
    EM: true,
    σ: true,
    Sessão: false,
  });

  const togglePill = (p: string) => setActivePills((prev) => ({ ...prev, [p]: !prev[p] }));

  const visibleBars = useMemo(() => {
    const w = WINDOWS.find((x) => x.label === winLabel) ?? WINDOWS[2];
    return state.candles_m1.slice(-w.bars);
  }, [state.candles_m1, winLabel]);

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
    const chart = createChart(el, {
      layout: {
        background: { type: ColorType.Solid, color: "#0a0e17" },
        textColor: "#9fb0c7",
      },
      grid: {
        vertLines: { color: "#151d2b" },
        horzLines: { color: "#151d2b" },
      },
      width: el.clientWidth,
      height: Math.max(el.clientHeight, 320),
      timeScale: { timeVisible: true, secondsVisible: false },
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

    const ro = new ResizeObserver(() => {
      if (containerRef.current && chartRef.current) {
        chartRef.current.applyOptions({
          width: containerRef.current.clientWidth,
          height: Math.max(containerRef.current.clientHeight, 320),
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
      visibleBars.map((b) => ({
        time: b.time as UTCTimestamp,
        open: b.open,
        high: b.high,
        low: b.low,
        close: b.close,
      }))
    );

    if (showFolegoOverlay && visibleBars.length >= 10) {
      const markers: SeriesMarker<Time>[] = [];
      for (let i = 3; i < visibleBars.length - 3; i += 12) {
        const b = visibleBars[i];
        const isLocalHigh = b.high >= visibleBars[i - 1].high && b.high >= visibleBars[i + 1].high;
        const isLocalLow = b.low <= visibleBars[i - 1].low && b.low <= visibleBars[i + 1].low;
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

    const gexAtStrike = (px: number | null) => {
      if (px == null) return "";
      const row = state.gex_by_strike.find((g) => Math.abs(g.strike - px) < 0.6);
      return row ? ` ${fmtGexShort(row.net_gex)}` : "";
    };

    const lines: Array<ReturnType<typeof series.createPriceLine>> = [];
    const spot = state.kpis.spot;
    const sigDay = Math.max(state.day_map.sigma_day, 1);

    const addLine = (price: number | null, title: string, color: string, dashed = false) => {
      if (price == null) return;
      const z = ((price - spot) / sigDay).toFixed(1);
      const label = activePills["σ"] ? `${title} ${z}σ` : title;
      lines.push(
        series.createPriceLine({
          price,
          color,
          lineWidth: 1,
          lineStyle: dashed ? 2 : 0,
          axisLabelVisible: true,
          title: label,
        })
      );
    };

    if (activePills.NIVEIS) {
      addLine(state.levels.cw_14d, `Call wall +14d${gexAtStrike(state.levels.cw_14d)}`, "#16a34a", true);
      addLine(state.levels.cw_0dte, `Call wall 0DTE${gexAtStrike(state.levels.cw_0dte)}`, "#22c55e", false);
      addLine(state.levels.gamma_flip, "Flip pub.", "#f59e0b", false);
      addLine(state.levels.max_pain, "Max pain 0DTE", "#a855f7", true);
      addLine(state.levels.pw_0dte, `Put wall 0DTE${gexAtStrike(state.levels.pw_0dte)}`, "#ef4444", false);
      addLine(state.levels.pw_14d, `Put wall 14d${gexAtStrike(state.levels.pw_14d)}`, "#dc2626", true);
    }
    if (activePills["Zonas-chave"]) {
      const topZone = state.zones.ACIMA[0];
      const botZone = state.zones.ABAIXO[0];
      if (topZone) addLine(topZone.center, `Zona ★${topZone.score.toFixed(1)}`, "#4ade80", true);
      if (botZone) addLine(botZone.center, `Zona ★${botZone.score.toFixed(1)}`, "#f87171", true);
    }
    if (activePills["Ao vivo"]) {
      addLine(state.kpis.vwap, "VWAP", "#60a5fa", true);
    }
    if (activePills.EM) {
      addLine(spot + state.day_map.em_08, "EM +0.8σ", "#38bdf8", true);
      addLine(spot - state.day_map.em_08, "EM -0.8σ", "#38bdf8", true);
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
  }, [visibleBars, state, activePills, showFolegoOverlay, syncGexOverlay]);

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

  return (
    <div className="op-card">
      <div className="op-card-header">
        <span className="op-drag-handle">
          <span className="op-drag-dots">⋮⋮</span> {state.ticker} · M1
        </span>
        <div className="op-toolbar-group">
          {WINDOWS.map((w) => (
            <button
              key={w.label}
              type="button"
              className={`op-pill ${winLabel === w.label ? "active" : ""}`}
              onClick={() => setWinLabel(w.label)}
            >
              {w.label}
            </button>
          ))}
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

      <div className="op-toolbar-group" style={{ marginBottom: 6 }}>
        {Object.keys(activePills).map((p) => (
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

      <div style={{ position: "relative", flex: 1, minHeight: 320 }}>
        <div ref={containerRef} style={{ width: "100%", height: "100%", minHeight: 320 }} />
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
