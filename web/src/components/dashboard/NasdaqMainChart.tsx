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

type ProfileMode = "calls_puts" | "net";
type ProfileAnchor = "open" | "live" | "right";

interface OverlayBar {
  strike: number;
  y: number;
  call_gex: number;
  put_gex: number;
  net_gex: number;
}

interface LevelPillItem {
  id: string;
  title: string;
  price: number;
  y: number;
  color: string;
}

interface OverlayLayout {
  bars: OverlayBar[];
  axisX: number;
  liveX: number | null;
  flipY: number | null;
  flipZoneTop: number | null;
  flipZoneBot: number | null;
  plotWidth: number;
  plotHeight: number;
  rightAxisWidth: number;
  levelPills: LevelPillItem[];
}

function getNyDateAndHm(utcSec: number): { date: string; hm: string } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(new Date(utcSec * 1000));
  const map: Record<string, string> = {};
  for (const p of parts) map[p.type] = p.value;
  return {
    date: `${map.year}-${map.month}-${map.day}`,
    hm: `${map.hour}:${map.minute}`,
  };
}

export default function NasdaqMainChart({ state, unit, unitOptions, onSelectUnit }: Props) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const syncOverlayRef = useRef<() => void>(() => {});
  const didFitRef = useRef<string>("");

  const [winLabel, setWinLabel] = useState("6h");
  const [showGexProfile, setShowGexProfile] = useState(true);
  const [profileMode, setProfileMode] = useState<ProfileMode>("calls_puts");
  const [profileAnchor, setProfileAnchor] = useState<ProfileAnchor>("right");
  const [showFolegoOverlay, setShowFolegoOverlay] = useState(false);
  const [soundAlert, setSoundAlert] = useState(false);
  const [hoverInfo, setHoverInfo] = useState<{
    time: string;
    open: number;
    high: number;
    low: number;
    close: number;
    strikeGex?: { strike: number; call_gex: number; put_gex: number; net_gex: number };
  } | null>(null);
  const [overlayLayout, setOverlayLayout] = useState<OverlayLayout>({
    bars: [],
    axisX: 500,
    liveX: null,
    flipY: null,
    flipZoneTop: null,
    flipZoneBot: null,
    plotWidth: 600,
    plotHeight: 340,
    rightAxisWidth: 66,
    levelPills: [],
  });
  const [activePills, setActivePills] = useState<Record<string, boolean>>({
    "★ Zonas-chave": false,
    GEX: true,
    "Ao vivo": true,
    EM: false,
    σ: false,
    Sessão: false,
    GexDash: false,
  });

  const togglePill = (p: string) => setActivePills((prev) => ({ ...prev, [p]: !prev[p] }));

  const allBars = state.candles_m1;

  const openAnchorTime = useMemo(() => {
    if (!allBars.length) return null;
    const lastNy = getNyDateAndHm(allBars[allBars.length - 1].time);
    for (const b of allBars) {
      const ny = getNyDateAndHm(b.time);
      if (ny.date === lastNy.date && ny.hm >= "09:30") {
        return b.time;
      }
    }
    return allBars[Math.floor(allBars.length * 0.5)]?.time ?? null;
  }, [allBars]);

  const gexStrikesRef = useRef(state.gex_by_strike);
  gexStrikesRef.current = state.gex_by_strike;
  const allBarsRef = useRef(allBars);
  allBarsRef.current = allBars;
  const winLabelRef = useRef(winLabel);
  winLabelRef.current = winLabel;
  const tickerUnitRef = useRef(`${state.ticker}:${state.unit}`);
  tickerUnitRef.current = `${state.ticker}:${state.unit}`;

  const applyWindowRange = (label: string) => {
    const chart = chartRef.current;
    const bars = allBarsRef.current;
    if (!chart || !bars.length) return;
    const w = WINDOWS.find((x) => x.label === label) ?? WINDOWS[2];
    const total = bars.length;
    const visible = Math.min(total, w.bars);
    const rightPad = Math.max(18, Math.round(visible * 0.24));
    const leftPad = Math.max(3, Math.round(visible * 0.02));
    if (w.bars >= total || total <= 12) {
      chart.timeScale().setVisibleLogicalRange({
        from: -leftPad,
        to: total + rightPad,
      });
    } else {
      chart.timeScale().setVisibleLogicalRange({
        from: Math.max(-leftPad, total - w.bars),
        to: total + rightPad,
      });
    }
  };
  const applyWindowRef = useRef(applyWindowRange);
  applyWindowRef.current = applyWindowRange;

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
      const chart = chartRef.current;
      const el = containerRef.current;
      if (!series || !chart || !el) return;

      const rightAxisWidth = Math.max(54, chart.priceScale("right").width() || 66);
      const plotWidth = Math.max(160, el.clientWidth - rightAxisWidth);
      const plotHeight = Math.max(120, el.clientHeight - 28);

      const mapped: OverlayBar[] = [];
      for (const g of state.gex_by_strike) {
        const y = series.priceToCoordinate(g.strike);
        if (y != null && Number.isFinite(y) && y >= 8 && y <= plotHeight - 16) {
          mapped.push({
            strike: g.strike,
            y,
            call_gex: g.call_gex ?? 0,
            put_gex: g.put_gex ?? 0,
            net_gex: g.net_gex,
          });
        }
      }

      const lastBarTime = allBars.length ? allBars[allBars.length - 1].time : null;
      const rawLiveX = lastBarTime != null ? chart.timeScale().timeToCoordinate(lastBarTime as UTCTimestamp) : null;
      const liveX =
        rawLiveX != null && Number.isFinite(rawLiveX) && rawLiveX >= 8 && rawLiveX <= plotWidth - 8
          ? Number(rawLiveX)
          : null;

      let axisX: number;
      if (profileAnchor === "right") {
        axisX = Math.max(120, plotWidth - 2);
      } else {
        const targetTime = profileAnchor === "open" ? openAnchorTime : lastBarTime;
        const rawX = targetTime != null ? chart.timeScale().timeToCoordinate(targetTime as UTCTimestamp) : null;
        const leftMargin = Math.min(165, plotWidth * 0.3);
        const rightMargin = Math.min(200, plotWidth * 0.32);
        if (rawX != null && Number.isFinite(rawX)) {
          axisX = Math.max(leftMargin, Math.min(plotWidth - rightMargin, Number(rawX)));
        } else {
          axisX = Math.round(plotWidth * 0.45);
        }
      }

      let flipY: number | null = null;
      if (state.levels.gamma_flip != null) {
        const rawFlipY = series.priceToCoordinate(state.levels.gamma_flip);
        if (rawFlipY != null && Number.isFinite(rawFlipY) && rawFlipY >= 4 && rawFlipY <= plotHeight - 4) {
          flipY = Number(rawFlipY);
        }
      }

      let flipZoneTop: number | null = null;
      let flipZoneBot: number | null = null;
      if (state.levels.flip_zone_high != null && state.levels.flip_zone_low != null && state.levels.flip_zone_high > state.levels.flip_zone_low) {
        const yHi = series.priceToCoordinate(state.levels.flip_zone_high);
        const yLo = series.priceToCoordinate(state.levels.flip_zone_low);
        if (yHi != null && yLo != null && Number.isFinite(yHi) && Number.isFinite(yLo)) {
          const top = Math.max(4, Math.min(Number(yHi), Number(yLo)));
          const bot = Math.min(plotHeight - 16, Math.max(Number(yHi), Number(yLo)));
          if (bot > top) {
            flipZoneTop = top;
            flipZoneBot = bot;
          }
        }
      }

      // Build collision-resolved level pills aligned to the right price axis: {Nome} {±GEX} {±σ}σ
      const spot = state.kpis.spot;
      const sigDay = Math.max(state.day_map.sigma_day, 0.05);
      const gexStrFor = (px: number | null | undefined, side: "call" | "put"): string => {
        if (px == null || !state.gex_by_strike.length) return "";
        let best = state.gex_by_strike[0];
        let bestD = Math.abs(best.strike - px);
        for (const g of state.gex_by_strike) {
          const d = Math.abs(g.strike - px);
          if (d < bestD) {
            bestD = d;
            best = g;
          }
        }
        const v = side === "call" ? best.call_gex ?? best.net_gex : best.put_gex ?? best.net_gex;
        return Math.abs(v) >= 1e3 ? ` ${fmtGexShort(v)}` : "";
      };

      const rawPills: Array<{ id: string; title: string; price: number; color: string }> = [];
      const pushPill = (id: string, title: string, price: number | null | undefined, color: string, gexStr = "") => {
        if (price == null || !Number.isFinite(price)) return;
        const z = ((price - spot) / sigDay).toFixed(1);
        const zStr = Number(z) >= 0 ? `+${z}` : z;
        rawPills.push({
          id,
          title: `${title}${gexStr} ${zStr}σ`,
          price,
          color,
        });
      };

      const explicitGex = (val: number | null | undefined, px: number | null | undefined, side: "call" | "put"): string => {
        if (val != null && Number.isFinite(val) && Math.abs(val) >= 1e3) {
          return ` ${fmtGexShort(val)}`;
        }
        return gexStrFor(px, side);
      };

      if (activePills.GEX) {
        const sameCw =
          state.levels.cw_0dte != null &&
          state.levels.cw_14d != null &&
          Math.abs(state.levels.cw_0dte - state.levels.cw_14d) < 1e-4;
        if (sameCw) {
          pushPill("cw", "Call wall 0DTE/14d", state.levels.cw_0dte, "#94a3b8", explicitGex(state.levels.cw_0dte_gex, state.levels.cw_0dte, "call"));
        } else {
          pushPill("cw14", "Call wall 14d", state.levels.cw_14d, "#94a3b8", explicitGex(state.levels.cw_14d_gex, state.levels.cw_14d, "call"));
          pushPill("cw0", "Call wall 0DTE", state.levels.cw_0dte, "#cbd5e1", explicitGex(state.levels.cw_0dte_gex, state.levels.cw_0dte, "call"));
        }
        pushPill("flip", "Gamma flip", state.levels.gamma_flip, "#f59e0b");
        pushPill("mp", "Max pain", state.levels.max_pain, "#a78bfa");
        const samePw =
          state.levels.pw_0dte != null &&
          state.levels.pw_14d != null &&
          Math.abs(state.levels.pw_0dte - state.levels.pw_14d) < 1e-4;
        if (samePw) {
          pushPill("pw", "Put wall 0DTE/14d", state.levels.pw_0dte, "#94a3b8", explicitGex(state.levels.pw_0dte_gex, state.levels.pw_0dte, "put"));
        } else {
          pushPill("pw0", "Put wall 0DTE", state.levels.pw_0dte, "#cbd5e1", explicitGex(state.levels.pw_0dte_gex, state.levels.pw_0dte, "put"));
          pushPill("pw14", "Put wall 14d", state.levels.pw_14d, "#94a3b8", explicitGex(state.levels.pw_14d_gex, state.levels.pw_14d, "put"));
        }
      }
      if (activePills["Ao vivo"]) {
        pushPill("vwap", "VWAP", state.kpis.vwap, "#7d8897");
      }
      if (activePills.EM && state.day_map.open && state.day_map.em_08) {
        pushPill("em_hi", "EM +0.8σ", state.day_map.open + state.day_map.em_08, "#94a3b8");
        pushPill("em_lo", "EM -0.8σ", state.day_map.open - state.day_map.em_08, "#94a3b8");
      }
      if (activePills["σ"] && state.day_map.open && state.day_map.sigma_day) {
        pushPill("sig_hi", "+1σ", state.day_map.open + state.day_map.sigma_day, "#64748b");
        pushPill("sig_lo", "-1σ", state.day_map.open - state.day_map.sigma_day, "#64748b");
      }
      if (activePills["★ Zonas-chave"]) {
        state.zones?.ACIMA?.slice(0, 1).forEach((z, idx) => pushPill(`za_${idx}`, "Zona acima", z.center, "#14b8a6"));
        state.zones?.ABAIXO?.slice(0, 1).forEach((z, idx) => pushPill(`zb_${idx}`, "Zona abaixo", z.center, "#818cf8"));
      }
      if (activePills.Sessão) {
        pushPill("open", "Abertura", state.day_map.open, "#7d8897");
        pushPill("onh", "ON High", state.day_map.overnight_high, "#64748b");
        pushPill("onl", "ON Low", state.day_map.overnight_low, "#64748b");
      }

      const mappedPills: LevelPillItem[] = rawPills
        .map((p) => {
          const y = series.priceToCoordinate(p.price);
          if (y == null || !Number.isFinite(y)) return null;
          const yn = Number(y);
          if (yn < -4 || yn > plotHeight + 4) return null;
          return { ...p, y: Math.max(8, Math.min(plotHeight - 10, yn)) };
        })
        .filter((x): x is LevelPillItem => x !== null)
        .sort((a, b) => a.y - b.y);

      const minGap = 15;
      for (let i = 1; i < mappedPills.length; i++) {
        if (mappedPills[i].y - mappedPills[i - 1].y < minGap) {
          mappedPills[i].y = mappedPills[i - 1].y + minGap;
        }
      }
      const maxPillY = plotHeight - 12;
      if (mappedPills.length && mappedPills[mappedPills.length - 1].y > maxPillY) {
        const overflow = mappedPills[mappedPills.length - 1].y - maxPillY;
        for (let i = 0; i < mappedPills.length; i++) mappedPills[i].y -= overflow;
        for (let i = mappedPills.length - 2; i >= 0; i--) {
          if (mappedPills[i + 1].y - mappedPills[i].y < minGap) {
            mappedPills[i].y = mappedPills[i + 1].y - minGap;
          }
        }
      }

      setOverlayLayout({
        bars: mapped,
        axisX,
        liveX,
        flipY,
        flipZoneTop,
        flipZoneBot,
        plotWidth,
        plotHeight,
        rightAxisWidth,
        levelPills: mappedPills,
      });
    };
  }, [state.gex_by_strike, state.levels, state.kpis.spot, state.kpis.vwap, state.day_map, state.zones, activePills, allBars, openAnchorTime, profileAnchor, profileMode]);

  syncOverlayRef.current = syncGexOverlay;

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
        background: { type: ColorType.Solid, color: "#0b0f14" },
        textColor: "#7d8897",
      },
      localization: {
        locale: "pt-BR",
        timeFormatter: (t: Time) => fmtBrt(Number(t), true),
      },
      grid: {
        vertLines: { color: "#1a202c" },
        horzLines: { color: "#1a202c" },
      },
      rightPriceScale: {
        borderColor: "#1a202c",
        alignLabels: true,
        scaleMargins: { top: 0.08, bottom: 0.08 },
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
      width: Math.max(el.clientWidth, 260),
      height: Math.max(el.clientHeight, 220),
      timeScale: {
        borderColor: "#1a202c",
        timeVisible: true,
        secondsVisible: false,
        rightOffset: 20,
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
      let strikeGex: { strike: number; call_gex: number; put_gex: number; net_gex: number } | undefined;
      if (param.point?.y != null) {
        const hoverPrice = series.coordinateToPrice(param.point.y);
        if (hoverPrice != null && gexStrikesRef.current.length) {
          let best = gexStrikesRef.current[0];
          let bestDiff = Math.abs(best.strike - hoverPrice);
          for (const g of gexStrikesRef.current) {
            const diff = Math.abs(g.strike - hoverPrice);
            if (diff < bestDiff) {
              bestDiff = diff;
              best = g;
            }
          }
          strikeGex = {
            strike: best.strike,
            call_gex: best.call_gex ?? 0,
            put_gex: best.put_gex ?? 0,
            net_gex: best.net_gex,
          };
        }
      }
      setHoverInfo({
        time: fmtBrt(Number(param.time), false),
        open: d.open,
        high: d.high,
        low: d.low,
        close: d.close,
        strikeGex,
      });
    });

    const ro = new ResizeObserver(() => {
      if (containerRef.current && chartRef.current) {
        const cw = containerRef.current.clientWidth;
        const ch = Math.max(containerRef.current.clientHeight, 220);
        if (cw >= 80) {
          chartRef.current.applyOptions({ width: cw, height: ch });
          const curBars = allBarsRef.current;
          const fitKey = `${tickerUnitRef.current}:${curBars.length >= 10 ? "full" : "thin"}`;
          if (curBars.length > 0 && didFitRef.current !== fitKey) {
            applyWindowRef.current(winLabelRef.current);
            didFitRef.current = fitKey;
          }
          requestAnimationFrame(() => syncOverlayRef.current());
        }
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

  const prevChartKeyRef = useRef<string>("");
  const prevBarsLenRef = useRef<number>(0);

  useEffect(() => {
    const series = seriesRef.current;
    const chart = chartRef.current;
    if (!series || !chart) return;

    const chartKey = `${state.ticker}:${state.unit}`;
    const canIncremental =
      prevChartKeyRef.current === chartKey &&
      prevBarsLenRef.current > 0 &&
      allBars.length >= prevBarsLenRef.current &&
      allBars.length - prevBarsLenRef.current <= 2;

    if (canIncremental) {
      const startIdx = Math.max(0, prevBarsLenRef.current - 1);
      for (let i = startIdx; i < allBars.length; i += 1) {
        const b = allBars[i];
        series.update({
          time: b.time as UTCTimestamp,
          open: b.open,
          high: b.high,
          low: b.low,
          close: b.close,
        });
      }
    } else {
      series.setData(
        allBars.map((b) => ({
          time: b.time as UTCTimestamp,
          open: b.open,
          high: b.high,
          low: b.low,
          close: b.close,
        }))
      );
    }
    prevChartKeyRef.current = chartKey;
    prevBarsLenRef.current = allBars.length;

    const cw = containerRef.current?.clientWidth ?? 0;
    const fitKey = `${state.ticker}:${state.unit}:${allBars.length >= 10 ? "full" : "thin"}`;
    if (allBars.length > 0 && cw >= 80 && didFitRef.current !== fitKey) {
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

    const addLine = (price: number | null, _title: string, color: string, dashed = false) => {
      if (price == null) return;
      lines.push(
        series.createPriceLine({
          price,
          color,
          lineWidth: 1,
          lineStyle: dashed ? 2 : 0,
          axisLabelVisible: true,
          title: "",
        })
      );
    };

    if (activePills.GEX) {
      const sameCw =
        state.levels.cw_0dte != null &&
        state.levels.cw_14d != null &&
        Math.abs(state.levels.cw_0dte - state.levels.cw_14d) < 1e-4;
      if (sameCw) {
        addLine(state.levels.cw_0dte, `Call wall 0DTE/14d${gexAtStrike(state.levels.cw_0dte, "call")}`, "#64748b", false);
      } else {
        addLine(state.levels.cw_14d, `Call wall +14d${gexAtStrike(state.levels.cw_14d, "call")}`, "#64748b", true);
        addLine(state.levels.cw_0dte, `Call wall 0DTE${gexAtStrike(state.levels.cw_0dte, "call")}`, "#94a3b8", false);
      }

      addLine(state.levels.gamma_flip, "Gamma flip", "#f59e0b", false);
      addLine(state.levels.max_pain, "Max pain 0DTE", "#818cf8", true);

      const samePw =
        state.levels.pw_0dte != null &&
        state.levels.pw_14d != null &&
        Math.abs(state.levels.pw_0dte - state.levels.pw_14d) < 1e-4;
      if (samePw) {
        addLine(state.levels.pw_0dte, `Put wall 0DTE/14d${gexAtStrike(state.levels.pw_0dte, "put")}`, "#64748b", false);
      } else {
        addLine(state.levels.pw_0dte, `Put wall 0DTE${gexAtStrike(state.levels.pw_0dte, "put")}`, "#94a3b8", false);
        addLine(state.levels.pw_14d, `Put wall 14d${gexAtStrike(state.levels.pw_14d, "put")}`, "#64748b", true);
      }
    }
    if (activePills["Ao vivo"]) {
      addLine(state.kpis.vwap, "VWAP", "#7d8897", true);
    }
    if (activePills.Sessão) {
      addLine(state.day_map.open, "Abertura", "#64748b", true);
      addLine(state.day_map.overnight_high, "ON High", "#475569", true);
      addLine(state.day_map.overnight_low, "ON Low", "#475569", true);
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

  const overlayBars = overlayLayout.bars;

  const maxAbsGex = useMemo(() => {
    if (!overlayBars.length) return 1;
    if (profileMode === "calls_puts") {
      return Math.max(
        ...overlayBars.map((g) => Math.max(Math.abs(g.call_gex), Math.abs(g.put_gex))),
        1
      );
    }
    return Math.max(...overlayBars.map((g) => Math.abs(g.net_gex)), 1);
  }, [overlayBars, profileMode]);

  const barHeight = useMemo(() => {
    if (overlayBars.length < 2) return 6;
    const ys = overlayBars.map((b) => b.y).sort((a, b) => a - b);
    let minGap = 14;
    for (let i = 1; i < ys.length; i++) {
      const gap = ys[i] - ys[i - 1];
      if (gap > 1 && gap < minGap) minGap = gap;
    }
    return Math.max(3, Math.min(7, Math.floor(minGap * 0.72)));
  }, [overlayBars]);

  const gexVisible = showGexProfile && activePills.GEX;
  const activeUnit = unit ?? state.unit ?? state.ticker;
  const cycleAnchor = () => {
    setProfileAnchor((prev) => (prev === "open" ? "live" : prev === "live" ? "right" : "open"));
  };
  const anchorLabel = profileAnchor === "open" ? "Abertura" : profileAnchor === "live" ? "Preço" : "Direita";

  const { axisX, liveX, flipY, flipZoneTop, flipZoneBot, plotWidth, plotHeight, rightAxisWidth, levelPills } = overlayLayout;
  const leftAvail = Math.max(40, axisX - 16);
  const rightAvail = Math.max(40, plotWidth - axisX - 16);
  const isRightAnchor = profileAnchor === "right";
  const rightBarSpan = Math.max(48, Math.min(120, Math.round(plotWidth * 0.18)));
  const leftSpan = isRightAnchor ? rightBarSpan : leftAvail;
  const rightSpan = isRightAnchor ? rightBarSpan : rightAvail;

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
          <span className="op-muted" style={{ fontSize: 9.5, fontWeight: 700, letterSpacing: "0.05em" }}>
            NÍVEIS:
          </span>
          {(["★ Zonas-chave", "GEX", "Ao vivo", "EM", "σ", "Sessão", "GexDash"] as const).map((p) => (
            <button
              key={p}
              type="button"
              className={`op-pill ${activePills[p] ? "active" : ""}`}
              onClick={() => togglePill(p)}
            >
              {p}
            </button>
          ))}
          {gexVisible && (
            <>
              <button
                type="button"
                className="op-pill active"
                title="Alternar entre Calls/Puts bilateral e Net GEX"
                onClick={() => setProfileMode((m) => (m === "calls_puts" ? "net" : "calls_puts"))}
              >
                {profileMode === "calls_puts" ? "Bilateral: Calls/Puts" : "Bilateral: Net"}
              </button>
              <button
                type="button"
                className="op-pill"
                title="Alternar âncora horizontal do histograma GEX"
                onClick={cycleAnchor}
              >
                Âncora: {anchorLabel}
              </button>
            </>
          )}
          <span className="op-tabular op-muted" style={{ fontSize: 9.5, marginLeft: 4 }}>
            mapa {state.published_label || "—"} BRT
          </span>
        </div>
        {hoverInfo && (
          <div style={{ fontSize: 10, fontFamily: "JetBrains Mono", color: "#9fb0c7" }}>
            {hoverInfo.time} · O <b style={{ color: "#e2e8f0" }}>{hoverInfo.open.toFixed(2)}</b> H{" "}
            <b style={{ color: "#22c55e" }}>{hoverInfo.high.toFixed(2)}</b> L{" "}
            <b style={{ color: "#ef4444" }}>{hoverInfo.low.toFixed(2)}</b> C{" "}
            <b style={{ color: "#38bdf8" }}>{hoverInfo.close.toFixed(2)}</b>
            {hoverInfo.strikeGex && (
              <>
                {" "}· Strike <b style={{ color: "#f8fafc" }}>{hoverInfo.strikeGex.strike.toFixed(0)}</b>{" "}
                <span style={{ color: "#22d3ee" }}>C {fmtGexShort(hoverInfo.strikeGex.call_gex)}</span>{" "}
                <span style={{ color: "#e879f9" }}>P {fmtGexShort(hoverInfo.strikeGex.put_gex)}</span>{" "}
                <span style={{ color: "#f59e0b" }}>Net {fmtGexShort(hoverInfo.strikeGex.net_gex)}</span>
              </>
            )}
          </div>
        )}
      </div>

      <div style={{ position: "relative", flex: 1, minHeight: 220 }}>
        <div ref={containerRef} style={{ width: "100%", height: "100%", minHeight: 220 }} />
        {gexVisible && overlayBars.length > 0 && (
          <svg
            width={plotWidth}
            height={plotHeight}
            viewBox={`0 0 ${plotWidth} ${plotHeight}`}
            style={{
              position: "absolute",
              top: 0,
              left: 0,
              width: plotWidth,
              height: plotHeight,
              pointerEvents: "none",
              zIndex: 4,
              overflow: "visible",
            }}
          >
            {flipZoneTop != null && flipZoneBot != null && flipZoneBot > flipZoneTop && (
              <rect
                x={0}
                y={flipZoneTop}
                width={plotWidth}
                height={Math.max(2, flipZoneBot - flipZoneTop)}
                fill="rgba(245, 158, 11, 0.10)"
              />
            )}

            {flipY != null && (
              <line
                x1={0}
                y1={flipY}
                x2={plotWidth}
                y2={flipY}
                stroke="rgba(248, 250, 252, 0.65)"
                strokeWidth={1.2}
                strokeDasharray="4,4"
              />
            )}

            {liveX != null && Math.abs(liveX - axisX) > 4 && (
              <line
                x1={liveX}
                y1={6}
                x2={liveX}
                y2={plotHeight - 16}
                stroke="rgba(241, 245, 249, 0.42)"
                strokeWidth={1}
                strokeDasharray="4,4"
              />
            )}

            <line
              x1={axisX}
              y1={6}
              x2={axisX}
              y2={plotHeight - 16}
              stroke="rgba(148, 163, 184, 0.55)"
              strokeWidth={1}
            />

            {overlayBars.map((g) => {
              const hovered = hoverInfo?.strikeGex?.strike === g.strike;
              const yTop = g.y - barHeight / 2;

              if (profileMode === "calls_puts") {
                const wPut = Math.abs(g.put_gex) > 0 ? Math.max(2, Math.pow(Math.abs(g.put_gex) / maxAbsGex, 0.72) * leftSpan) : 0;
                const wCall = Math.abs(g.call_gex) > 0 ? Math.max(2, Math.pow(Math.abs(g.call_gex) / maxAbsGex, 0.72) * rightSpan) : 0;
                return (
                  <g key={g.strike}>
                    {wPut > 0 && (
                      <rect
                        x={axisX - wPut}
                        y={yTop}
                        width={wPut}
                        height={barHeight}
                        rx={1.5}
                        fill={hovered ? "rgba(129, 140, 248, 0.55)" : "rgba(129, 140, 248, 0.28)"}
                        stroke={hovered ? "#c7d2fe" : "rgba(129, 140, 248, 0.4)"}
                        strokeWidth={hovered ? 1 : 0.35}
                      />
                    )}
                    {wCall > 0 && (
                      <rect
                        x={isRightAnchor ? axisX - wCall : axisX}
                        y={yTop}
                        width={wCall}
                        height={barHeight}
                        rx={1.5}
                        fill={hovered ? "rgba(20, 184, 166, 0.55)" : "rgba(20, 184, 166, 0.30)"}
                        stroke={hovered ? "#99f6e4" : "rgba(20, 184, 166, 0.45)"}
                        strokeWidth={hovered ? 1 : 0.35}
                      />
                    )}
                  </g>
                );
              }

              const pos = g.net_gex >= 0;
              const wNet = Math.max(2, Math.pow(Math.abs(g.net_gex) / maxAbsGex, 0.72) * (pos ? rightSpan : leftSpan));
              return (
                <rect
                  key={g.strike}
                  x={isRightAnchor ? axisX - wNet : pos ? axisX : axisX - wNet}
                  y={yTop}
                  width={wNet}
                  height={barHeight}
                  rx={1.5}
                  fill={
                    pos
                      ? hovered
                        ? "rgba(20, 184, 166, 0.55)"
                        : "rgba(20, 184, 166, 0.32)"
                      : hovered
                        ? "rgba(245, 158, 11, 0.55)"
                        : "rgba(245, 158, 11, 0.30)"
                  }
                  stroke={pos ? (hovered ? "#99f6e4" : "rgba(20, 184, 166, 0.45)") : hovered ? "#fde68a" : "rgba(245, 158, 11, 0.45)"}
                  strokeWidth={hovered ? 1 : 0.35}
                />
              );
            })}
          </svg>
        )}

        {/* Opaque, collision-resolved level pills aligned cleanly left of the right price axis */}
        {levelPills.length > 0 && (
          <div
            style={{
              position: "absolute",
              top: 0,
              left: 0,
              right: rightAxisWidth + 6,
              bottom: 0,
              pointerEvents: "none",
              zIndex: 10,
            }}
          >
            {levelPills.map((p) => (
              <div
                key={p.id}
                className="op-tabular"
                style={{
                  position: "absolute",
                  right: 0,
                  top: `${p.y}px`,
                  transform: "translateY(-50%)",
                  background: "#0e1218",
                  border: `1px solid ${p.color}`,
                  color: p.color,
                  fontSize: "9.5px",
                  fontWeight: 600,
                  lineHeight: 1.2,
                  padding: "1px 5px",
                  borderRadius: "3px",
                  whiteSpace: "nowrap",
                  boxShadow: "0 1px 3px rgba(0, 0, 0, 0.7)",
                }}
              >
                {p.title}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
