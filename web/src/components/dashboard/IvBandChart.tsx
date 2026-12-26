import { useEffect, useMemo, useRef, useState } from "react";
import { createChart, ColorType, type IChartApi, type ISeriesApi, type UTCTimestamp } from "lightweight-charts";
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

export default function IvBandChart({ state, unit, unitOptions, onSelectUnit }: Props) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const didFitRef = useRef<string>("");

  const [winLabel, setWinLabel] = useState("6h");
  const [ivSourceMode, setIvSourceMode] = useState<"30d" | "0dte" | "manual">("30d");
  const [manualIvPct, setManualIvPct] = useState<string>("18.00");
  const [anchorMode, setAnchorMode] = useState<"Fechamento D-1" | "Abertura do dia">("Abertura do dia");
  const [horizonteMin, setHorizonteMin] = useState<number>(1440);
  const [minutosDia] = useState<number>(1440);
  const [diasUteis] = useState<number>(252);
  const [zStep, setZStep] = useState<number>(0.2);
  const [usarCarry, setUsarCarry] = useState<boolean>(false);
  const [carrySpreadPct, setCarrySpreadPct] = useState<number>(0.0);
  const [showGrid, setShowGrid] = useState<boolean>(true);
  const [copiedIv, setCopiedIv] = useState<boolean>(false);

  const [hoverInfo, setHoverInfo] = useState<{
    time: string;
    open: number;
    high: number;
    low: number;
    close: number;
  } | null>(null);

  const ivBand = state.iv_band;
  const live30dPct = ivBand?.iv_atm_30d_pct ?? state.beyond_gex?.kpis.iv_atm_pct ?? 18.0;
  const live0dtePct = ivBand?.iv_atm_0dte_pct ?? state.beyond_gex?.kpis.iv_atm_pct ?? 18.0;

  const parsedManual = Number.parseFloat(manualIvPct.replace(",", "."));
  const ivAtmPct =
    ivSourceMode === "30d"
      ? live30dPct
      : ivSourceMode === "0dte"
      ? live0dtePct
      : Number.isFinite(parsedManual) && parsedManual > 0.01
      ? parsedManual
      : live30dPct;

  const pBase = useMemo(() => {
    if (anchorMode === "Fechamento D-1") {
      return ivBand?.prev_close || state.day_map.prev_close || state.kpis.spot;
    }
    return ivBand?.open || state.day_map.open || state.kpis.spot;
  }, [anchorMode, ivBand, state.day_map, state.kpis.spot]);

  // Exact Black-Scholes log-normal 41-level calculation matching Pine Script BS IV 41
  const bsMath = useMemo(() => {
    const ivAnual = Math.max(ivAtmPct, 0.01) / 100.0;
    const T = horizonteMin / (diasUteis * minutosDia);
    const sigmaH = ivAnual * Math.sqrt(T);
    const carryAnual = usarCarry ? carrySpreadPct / 100.0 : 0.0;
    const muH = (carryAnual - 0.5 * ivAnual * ivAnual) * T;
    const stepLog = zStep * sigmaH;
    const dec = pBase >= 1000 ? 2 : 2;
    const levels: Array<{ index: number; label: string; price: number; isCenter: boolean }> = [];
    for (let i = 0; i <= 40; i++) {
      const offset = i - 20;
      const px = Number((pBase * Math.exp(muH + offset * stepLog)).toFixed(dec));
      const lbl = offset === 0 ? "Centro" : offset > 0 ? `R${offset}` : `S${Math.abs(offset)}`;
      levels.push({ index: i, label: lbl, price: px, isCenter: offset === 0 });
    }
    return { sigmaH, stepLog, muH, levels, center: levels[20]?.price ?? pBase };
  }, [ivAtmPct, horizonteMin, diasUteis, minutosDia, usarCarry, carrySpreadPct, zStep, pBase]);

  const allBars = state.candles_m1;
  const allBarsRef = useRef(allBars);
  allBarsRef.current = allBars;
  const winLabelRef = useRef(winLabel);
  winLabelRef.current = winLabel;
  const tickerUnitRef = useRef(`ivband:${state.ticker}:${state.unit}`);
  tickerUnitRef.current = `ivband:${state.ticker}:${state.unit}`;

  const applyWindowRange = (label: string) => {
    const chart = chartRef.current;
    const bars = allBarsRef.current;
    if (!chart || !bars.length) return;
    const w = WINDOWS.find((x) => x.label === label) ?? WINDOWS[2];
    const total = bars.length;
    if (w.bars >= total || total <= 12) {
      chart.timeScale().fitContent();
    } else {
      chart.timeScale().setVisibleLogicalRange({
        from: Math.max(0, total - w.bars),
        to: total + 6,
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
        timeFormatter: (t: unknown) => fmtBrt(Number(t), true),
      },
      grid: {
        vertLines: { color: "#151d2b" },
        horzLines: { color: "#151d2b" },
      },
      crosshair: { mode: 0 },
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
        timeVisible: true,
        secondsVisible: false,
        rightOffset: 6,
        tickMarkFormatter: (t: unknown, markType: number) => fmtBrt(Number(t), markType <= 2),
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

    const cw = containerRef.current?.clientWidth ?? 0;
    const fitKey = `ivband:${state.ticker}:${state.unit}:${allBars.length >= 10 ? "full" : "thin"}`;
    if (allBars.length > 0 && cw >= 80 && didFitRef.current !== fitKey) {
      applyWindowRange(winLabel);
      didFitRef.current = fitKey;
    }

    const lines: Array<ReturnType<typeof series.createPriceLine>> = [];
    if (showGrid) {
      const spot = state.kpis.spot;
      // Draw all 41 levels, highlighting visible ±20% bands with clean axis labels on multiples of 5 and ±1..±2
      for (const lv of bsMath.levels) {
        if (Math.abs(lv.price - spot) > spot * 0.25) continue;
        const offset = lv.index - 20;
        const isMajor = offset === 0 || offset % 5 === 0 || Math.abs(offset) === 1;
        lines.push(
          series.createPriceLine({
            price: lv.price,
            color: lv.isCenter ? "#ffffff" : "rgba(224, 64, 251, 0.68)",
            lineWidth: lv.isCenter ? 2 : 1,
            lineStyle: lv.isCenter ? 0 : offset % 5 === 0 ? 0 : 2,
            axisLabelVisible: isMajor,
            title: isMajor ? `${lv.label}` : "",
          })
        );
      }
    }

    return () => {
      lines.forEach((l) => series.removePriceLine(l));
    };
  }, [allBars, state.ticker, state.unit, state.kpis.spot, bsMath, showGrid, winLabel]);

  const ivHist = ivBand?.iv_history ?? [];
  const activeUnit = unit ?? state.unit ?? state.ticker;

  const handleCopyIv = async () => {
    try {
      await navigator.clipboard.writeText(ivAtmPct.toFixed(2));
      setCopiedIv(true);
      window.setTimeout(() => setCopiedIv(false), 2000);
    } catch {
      /* ignore clipboard block */
    }
  };

  return (
    <div className="op-card">
      <div className="op-card-header" style={{ flexWrap: "wrap", gap: 6 }}>
        <span className="op-drag-handle" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          <span className="op-drag-dots">⋮⋮</span> Banda Black-Scholes IV ATM · 41 Níveis ({activeUnit})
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
            className={`op-pill ${showGrid ? "active" : ""}`}
            onClick={() => setShowGrid((v) => !v)}
          >
            Grade 41: {showGrid ? "ON" : "OFF"}
          </button>
        </div>
      </div>

      {/* Controls row: IV source (Auto 30D Schwab / Auto 0DTE / Manual), Anchor, Horizon, Step, Carry */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 6, marginBottom: 6 }}>
        <div className="op-toolbar-group" style={{ fontSize: 10 }}>
          <button
            type="button"
            className={`op-pill ${ivSourceMode === "30d" ? "active" : ""}`}
            onClick={() => setIvSourceMode("30d")}
            title="IV ATM interpolada para 30 dias direto da cadeia Schwab"
          >
            IV 30D Auto: {live30dPct.toFixed(2)}%
          </button>
          <button
            type="button"
            className={`op-pill ${ivSourceMode === "0dte" ? "active" : ""}`}
            onClick={() => setIvSourceMode("0dte")}
            title="IV ATM do vencimento 0DTE / mais próximo"
          >
            IV 0DTE Auto: {live0dtePct.toFixed(2)}%
          </button>
          <button
            type="button"
            className={`op-pill ${ivSourceMode === "manual" ? "active" : ""}`}
            onClick={() => {
              setManualIvPct(ivAtmPct.toFixed(2));
              setIvSourceMode("manual");
            }}
          >
            Manual
          </button>
          {ivSourceMode === "manual" && (
            <input
              type="text"
              value={manualIvPct}
              onChange={(e) => setManualIvPct(e.target.value)}
              style={{
                width: 54,
                background: "#0a0e17",
                color: "#e2e8f0",
                border: "1px solid #2b384e",
                borderRadius: 4,
                padding: "2px 5px",
                fontSize: 10,
                fontFamily: "JetBrains Mono",
              }}
            />
          )}
          <span style={{ color: "#334155" }}>|</span>
          {(["Fechamento D-1", "Abertura do dia"] as const).map((a) => (
            <button
              key={a}
              type="button"
              className={`op-pill ${anchorMode === a ? "active" : ""}`}
              onClick={() => setAnchorMode(a)}
            >
              {a}
            </button>
          ))}
          <span style={{ color: "#334155" }}>|</span>
          {[
            { label: "1440m", val: 1440 },
            { label: "60m", val: 60 },
            { label: "30m", val: 30 },
          ].map((h) => (
            <button
              key={h.val}
              type="button"
              className={`op-pill ${horizonteMin === h.val ? "active" : ""}`}
              onClick={() => setHorizonteMin(h.val)}
            >
              {h.label}
            </button>
          ))}
          <span style={{ color: "#334155" }}>|</span>
          {[0.1, 0.2, 0.5].map((z) => (
            <button
              key={z}
              type="button"
              className={`op-pill ${Math.abs(zStep - z) < 1e-6 ? "active" : ""}`}
              onClick={() => setZStep(z)}
            >
              {z.toFixed(1)}σ
            </button>
          ))}
          <button
            type="button"
            className={`op-pill ${usarCarry ? "active" : ""}`}
            onClick={() => setUsarCarry((c) => !c)}
          >
            Carry: {usarCarry ? "ON" : "OFF"}
          </button>
          {usarCarry && (
            <input
              type="number"
              step="0.1"
              value={carrySpreadPct}
              onChange={(e) => setCarrySpreadPct(Number(e.target.value) || 0)}
              style={{
                width: 48,
                background: "#0a0e17",
                color: "#e2e8f0",
                border: "1px solid #2b384e",
                borderRadius: 4,
                padding: "2px 4px",
                fontSize: 10,
                fontFamily: "JetBrains Mono",
              }}
              title="Diferencial anualizado (%)"
            />
          )}
          <button type="button" className="op-btn" onClick={handleCopyIv}>
            {copiedIv ? "IV Copiada!" : "Copiar IV p/ TV"}
          </button>
        </div>

        {/* Pine Script style HUD */}
        <div
          style={{
            background: "rgba(24, 26, 32, 0.9)",
            border: "1px solid #363c4e",
            borderRadius: 4,
            padding: "3px 8px",
            fontSize: 10,
            fontFamily: "JetBrains Mono",
            color: "#e2e8f0",
          }}
        >
          IV ATM: <b style={{ color: "#e040fb" }}>{ivAtmPct.toFixed(2)}%</b> | σ H:{" "}
          <b>{(bsMath.sigmaH * 100).toFixed(4)}%</b> | H: <b>{horizonteMin}m</b> | passo:{" "}
          <b>{(bsMath.stepLog * 100).toFixed(4)}%</b> | Base: <b>{pBase.toFixed(2)}</b> | carry:{" "}
          <b>{usarCarry ? `${carrySpreadPct.toFixed(2)}%` : "OFF"}</b>
        </div>
      </div>

      {hoverInfo && (
        <div style={{ fontSize: 10, fontFamily: "JetBrains Mono", color: "#9fb0c7", marginBottom: 4 }}>
          {hoverInfo.time} · O <b style={{ color: "#e2e8f0" }}>{hoverInfo.open.toFixed(2)}</b> H{" "}
          <b style={{ color: "#22c55e" }}>{hoverInfo.high.toFixed(2)}</b> L{" "}
          <b style={{ color: "#ef4444" }}>{hoverInfo.low.toFixed(2)}</b> C{" "}
          <b style={{ color: "#38bdf8" }}>{hoverInfo.close.toFixed(2)}</b>
        </div>
      )}

      <div style={{ position: "relative", flex: 1, minHeight: 220 }}>
        <div ref={containerRef} style={{ width: "100%", height: "100%", minHeight: 220 }} />
      </div>

      {/* Bottom 30-day & intraday IV ATM curve strip */}
      {ivHist.length >= 2 && (
        <div
          style={{
            marginTop: 8,
            padding: "6px 10px",
            background: "#0a0f19",
            border: "1px solid #182131",
            borderRadius: 6,
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 8,
          }}
        >
          <div style={{ fontSize: 10, fontFamily: "JetBrains Mono", minWidth: 140 }}>
            <div className="op-muted" style={{ fontSize: 9 }}>
              TENDÊNCIA IV 30D ({state.ticker})
            </div>
            <div>
              <b style={{ color: "#e040fb" }}>{ivHist[0].iv_30d_pct.toFixed(2)}%</b>
              <span className="op-muted"> → </span>
              <b style={{ color: "#38bdf8" }}>{ivHist[ivHist.length - 1].iv_30d_pct.toFixed(2)}%</b>
              <span
                className={ivHist[ivHist.length - 1].iv_30d_pct >= ivHist[0].iv_30d_pct ? "op-neg" : "op-pos"}
                style={{ marginLeft: 6 }}
              >
                ({(ivHist[ivHist.length - 1].iv_30d_pct - ivHist[0].iv_30d_pct).toFixed(2)} p.p.)
              </span>
            </div>
          </div>
          {(() => {
            const vals = ivHist.map((p) => p.iv_30d_pct);
            const mn = Math.min(...vals);
            const mx = Math.max(...vals);
            const sp = Math.max(mx - mn, 0.25);
            const w = 360;
            const h = 28;
            const pts = vals
              .map((v, idx) => {
                const x = (idx / Math.max(vals.length - 1, 1)) * w;
                const y = h - 3 - ((v - mn) / sp) * (h - 6);
                return `${idx === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
              })
              .join(" ");
            return (
              <svg width="100%" height={h} viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" style={{ flex: 1, minWidth: 110 }}>
                <path d={pts} fill="none" stroke="#e040fb" strokeWidth="1.6" />
              </svg>
            );
          })()}
          <div style={{ fontSize: 10, fontFamily: "JetBrains Mono", textAlign: "right", minWidth: 105 }}>
            <div className="op-muted" style={{ fontSize: 9 }}>FAIXA ±1σ (5 NÍVEIS)</div>
            <div>
              {bsMath.levels[15]?.price.toFixed(1)} – {bsMath.levels[25]?.price.toFixed(1)}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
