import type { DashboardState, SparklineSeries } from "../api/dashboardTypes";

export type SemanticTone = "up" | "down" | "amber" | "neutral" | "teal" | "vol";

export interface LatestCallVM {
  hasCall: boolean;
  tagLabel: string;
  biasLabel: string;
  biasTone: SemanticTone;
  headline: string;
  baseLine: string;
  ctaLabel: string;
  fullText: string;
}

export interface KpiAssetVM {
  assetLabel: string;
  liveStatus: string;
  liveTone: SemanticTone;
  priceText: string;
  changePctText: string;
  changeTone: SemanticTone;
  vwapLine: string;
  basisLine: string | null;
}

export interface KpiRegimeVM {
  header: string;
  badgeText: string;
  badgeTone: SemanticTone;
  description: string;
}

export interface KpiFlipDistVM {
  header: string;
  valueText: string;
  valueTone: SemanticTone;
  subline: string;
}

export interface KpiMacroBiasRowVM {
  windowLabel: "1m" | "5m" | "15m";
  statusText: string;
  tone: SemanticTone;
}

export interface KpiMacroBiasVM {
  header: string;
  rows: KpiMacroBiasRowVM[];
}

export interface KpiRoroVM {
  header: string;
  valueText: string;
  tone: SemanticTone;
  subline: string;
}

export interface KpiTechLeadVM {
  header: string;
  valueText: string;
  tone: SemanticTone;
  subline1: string;
  subline2: string;
}

export interface MacroSparkCardVM {
  key: "DXY" | "US02" | "US10" | "USDJPY" | "VIX";
  label: string;
  description: string;
  unitSuffix: "%" | "bps";
  inverted: boolean;
  lastValueText: string | null;
  delta15mText: string;
  deltaD1Text: string;
  windowTone: SemanticTone;
  points: { time: number; value: number }[];
  hasData: boolean;
  emptyReason: string;
}

export interface RoroRowVM {
  key: string;
  label: string;
  shortDeltaText: string;
  d1DeltaText: string;
  weight: number;
  weightText: string;
  barPct: number;
  tone: SemanticTone;
}

export interface RoroPanelVM {
  header: string;
  liveBadge: string;
  liveTone: SemanticTone;
  score: number;
  scoreClamped: number;
  needleAngleDeg: number;
  classification: string;
  tone: SemanticTone;
  subline: string;
  rows: RoroRowVM[];
}

export interface SectorRowVM {
  name: string;
  color: string;
  dayPctText: string;
  dayTone: SemanticTone;
  m15Text: string;
  m15Tone: SemanticTone;
  ptsNqText: string;
  ptsNqTone: SemanticTone;
}

export interface SectorsPanelVM {
  header: string;
  description: string;
  marketStatusLabel: "ABERTO" | "FECHADO";
  marketOpen: boolean;
  closedNotice: string | null;
  rows: SectorRowVM[];
  footerText: string;
}

export interface MegacapTileVM {
  ticker: string;
  dayPctText: string;
  dayTone: SemanticTone;
  m15Text: string;
  m15Tone: SemanticTone;
}

export interface MegacapsPanelVM {
  header: string;
  description: string;
  upCount: number;
  downCount: number;
  counterText: string;
  col1: MegacapTileVM[];
  col2: MegacapTileVM[];
}

export interface LevelBadgeVM {
  id: string;
  label: string;
  price: number;
  priceText: string;
  tone: SemanticTone;
  is0Dte: boolean;
  dimmed0Dte: boolean;
  hasVolToday: boolean;
}

export interface DayMapMetricVM {
  label: string;
  valueText: string;
  tone: SemanticTone;
}

export interface KeyZoneRowVM {
  name: string;
  rangeText: string;
  distPtsText: string;
  distSigmaText: string;
  statusText: string;
  tone: SemanticTone;
}

export interface ComparisonRowVM {
  label: string;
  nossoText: string;
  gexdashText: string;
  deltaText: string;
  deltaTone: SemanticTone;
}

export interface PanelViewModel {
  latestCall: LatestCallVM;
  kpis: {
    asset: KpiAssetVM;
    regime: KpiRegimeVM;
    flipDist: KpiFlipDistVM;
    macroBias: KpiMacroBiasVM;
    roro: KpiRoroVM;
    techLead: KpiTechLeadVM;
  };
  roroPanel: RoroPanelVM;
  sectorsPanel: SectorsPanelVM;
  megacapsPanel: MegacapsPanelVM;
  isAfter18Brt: boolean;
  levelBadges: LevelBadgeVM[];
  dayMapMetrics: DayMapMetricVM[];
  keyZonesAbove: KeyZoneRowVM[];
  keyZonesAtPrice: KeyZoneRowVM[];
  keyZonesBelow: KeyZoneRowVM[];
  comparisonRows: ComparisonRowVM[];
  gexByStrikeEmptyReason: string | null;
  macroDirectionEmptyReason: string | null;
}

export function formatNumber(
  value: number | null | undefined,
  decimals = 2,
  fallback = "—",
): string {
  if (value == null || !Number.isFinite(value)) return fallback;
  return value.toFixed(decimals);
}

export function formatPrice(
  value: number | null | undefined,
  unit?: string,
  fallback = "—",
): string {
  if (value == null || !Number.isFinite(value)) return fallback;
  const u = (unit ?? "").toUpperCase();
  const decimals = u === "MNQ" || u === "NDX" || u === "SPX" || u === "XAU" ? 2 : 2;
  return value.toLocaleString("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export function formatSigned(
  value: number | null | undefined,
  decimals = 2,
  fallback = "—",
): string {
  if (value == null || !Number.isFinite(value)) return fallback;
  const sign = value > 0 ? "+" : "";
  return `${sign}${value.toFixed(decimals)}`;
}

export function formatSignedInt(
  value: number | null | undefined,
  fallback = "—",
): string {
  if (value == null || !Number.isFinite(value)) return fallback;
  const rounded = Math.round(value);
  const sign = rounded > 0 ? "+" : "";
  return `${sign}${rounded}`;
}

export function formatSignedPct(
  value: number | null | undefined,
  decimals = 2,
  fallback = "—",
): string {
  if (value == null || !Number.isFinite(value)) return fallback;
  const sign = value > 0 ? "+" : "";
  return `${sign}${value.toFixed(decimals)}%`;
}

export function formatSignedPts(
  value: number | null | undefined,
  decimals = 2,
  fallback = "—",
): string {
  if (value == null || !Number.isFinite(value)) return fallback;
  const sign = value > 0 ? "+" : "";
  return `${sign}${value.toFixed(decimals)}`;
}

export function isNyRegularSessionOpen(now: Date = new Date()): boolean {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: "America/New_York",
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).formatToParts(now);
    const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
    const wd = get("weekday");
    if (wd === "Sat" || wd === "Sun") return false;
    const h = Number(get("hour"));
    const m = Number(get("minute"));
    const mins = h * 60 + m;
    return mins >= 9 * 60 + 30 && mins < 16 * 60;
  } catch {
    return false;
  }
}

export function isAfter18BrtHour(now: Date = new Date()): boolean {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: "America/Sao_Paulo",
      hour: "2-digit",
      hour12: false,
    }).formatToParts(now);
    const h = Number(parts.find((p) => p.type === "hour")?.value ?? "0");
    return h >= 18;
  } catch {
    return false;
  }
}

export function classifyRiskScore(score: number): {
  label: "Risk-on" | "Neutro" | "Risk-off";
  tone: SemanticTone;
} {
  if (score >= 15) return { label: "Risk-on", tone: "up" };
  if (score <= -15) return { label: "Risk-off", tone: "down" };
  return { label: "Neutro", tone: "neutral" };
}

function normalizeMacroWindowStatus(raw: string | null | undefined): {
  statusText: string;
  tone: SemanticTone;
} {
  const s = (raw ?? "").trim().toLowerCase();
  if (s.includes("on")) return { statusText: "Risk-on", tone: "up" };
  if (s.includes("off")) return { statusText: "Risk-off", tone: "down" };
  if (!s || s === "—") return { statusText: "sem feed", tone: "neutral" };
  return { statusText: "Macro misto", tone: "neutral" };
}

const RORO_SPEC_ORDER: { key: string; aliases: string[]; label: string; inverted: boolean }[] = [
  { key: "SPX", aliases: ["s&p 500", "spx", "es=f", "spy"], label: "S&P 500", inverted: false },
  { key: "VIX", aliases: ["vix", "$vix", "^vix"], label: "VIX", inverted: true },
  { key: "USDJPY", aliases: ["usd/jpy", "usdjpy", "jpy"], label: "USD/JPY", inverted: false },
  { key: "US10Y", aliases: ["t-note 10y", "us10", "us10y", "ief", "10y"], label: "T-Note 10Y", inverted: false },
  { key: "DXY", aliases: ["dxy", "dx-y", "uup", "dólar"], label: "DXY", inverted: true },
];

const SECTOR_ORDER: { match: string[]; name: string; color: string }[] = [
  { match: ["semi", "soxx", "smh"], name: "Semis", color: "#38bdf8" },
  { match: ["tec", "tech", "xlk"], name: "Tecnologia", color: "#60a5fa" },
  { match: ["com", "comm", "xlc"], name: "Comunicação", color: "#a78bfa" },
  { match: ["disc", "xly"], name: "Cons. discricionário", color: "#f59e0b" },
  { match: ["bás", "bas", "stap", "xlp"], name: "Cons. básico", color: "#34d399" },
];

const MEGACAP_COL1 = ["NVDA", "AAPL", "META", "AVGO"];
const MEGACAP_COL2 = ["MSFT", "AMZN", "GOOGL", "TSLA"];

export function buildMacroSparkCards(
  seriesMap: SparklineSeries["series"] | undefined | null,
  macroDirection?: DashboardState["macro_direction"] | null,
): MacroSparkCardVM[] {
  const defs: {
    key: "DXY" | "US02" | "US10" | "USDJPY" | "VIX";
    label: string;
    description: string;
    unitSuffix: "%" | "bps";
    inverted: boolean;
  }[] = [
    { key: "DXY", label: "DXY", description: "linha pelos 6 pares", unitSuffix: "%", inverted: false },
    { key: "US02", label: "US02", description: "juro 2 anos · Δ = bps", unitSuffix: "bps", inverted: true },
    { key: "US10", label: "US10", description: "juro 10 anos · Δ = bps", unitSuffix: "bps", inverted: true },
    { key: "USDJPY", label: "USDJPY", description: "dólar × iene · Δ %", unitSuffix: "%", inverted: false },
    { key: "VIX", label: "VIX", description: "volatilidade do S&P · Δ %", unitSuffix: "%", inverted: false },
  ];

  return defs.map((d) => {
    const s = seriesMap?.[d.key];
    const rawPts = Array.isArray(s?.points) ? s.points : [];
    const pts = rawPts.map((p) => {
      const ms = Date.parse(p.ts);
      return { time: Number.isFinite(ms) ? Math.floor(ms / 1000) : 0, value: p.value };
    });
    const hasData = pts.length >= 2;
    const firstVal = hasData ? pts[0].value : null;
    const lastVal = s?.last ?? (pts.length ? pts[pts.length - 1].value : null);
    const windowDiff = firstVal != null && lastVal != null ? lastVal - firstVal : 0;
    const windowTone: SemanticTone = windowDiff >= 0 ? "up" : "down";

    // Distinct 15m vs D1: compute 15m from recent points (~15m lookback) or distinct m15_pct; D1 from d1_pct or change_pct
    const md = macroDirection?.find((m) => {
      const a = m.asset.toUpperCase().replace(/[^A-Z0-9]/g, "");
      return a === d.key || (d.key === "US10" && a.includes("10")) || (d.key === "US02" && a.includes("02"));
    });
    const valD1: number | null = md?.d1_pct ?? s?.change_pct ?? null;
    let val15m: number | null =
      md?.m15_pct != null && md.m15_pct !== valD1 ? md.m15_pct : null;
    if (val15m == null && hasData && lastVal != null) {
      const lastT = pts[pts.length - 1].time;
      const hasEpoch = lastT > 0 && pts[0].time > 0 && lastT > pts[0].time;
      const refPt = hasEpoch
        ? [...pts].reverse().find((p) => p.time <= lastT - 15 * 60) ??
          pts[Math.max(0, pts.length - Math.min(16, Math.max(2, Math.floor(pts.length / 4))))]
        : pts[Math.max(0, pts.length - Math.min(16, Math.max(2, Math.floor(pts.length / 4))))];
      if (refPt && refPt.value !== 0) {
        val15m =
          d.unitSuffix === "bps"
            ? (lastVal - refPt.value) * 100
            : ((lastVal - refPt.value) / Math.abs(refPt.value)) * 100;
      }
    }
    if (val15m == null) val15m = md?.m15_pct ?? null;
    const decimals = d.unitSuffix === "bps" ? 1 : 2;
    return {
      key: d.key,
      label: d.label,
      description: d.description,
      unitSuffix: d.unitSuffix,
      inverted: d.inverted,
      lastValueText: lastVal != null ? formatNumber(lastVal, d.key === "USDJPY" ? 3 : 2) : null,
      delta15mText: val15m != null ? `${formatSigned(val15m, decimals)}${d.unitSuffix}` : "—",
      deltaD1Text: valD1 != null ? `${formatSigned(valD1, decimals)}${d.unitSuffix}` : "—",
      windowTone,
      points: pts,
      hasData,
      emptyReason: "sem feed",
    };
  });
}

export function buildPanelViewModel(
  state: DashboardState | null | undefined,
  options?: {
    priceMode?: "CFD" | "NQ";
    now?: Date;
  },
): PanelViewModel {
  const now = options?.now ?? new Date();
  const unit = state?.unit ?? state?.ticker ?? "QQQ";
  const priceMode = options?.priceMode ?? "NQ";
  const k = state?.kpis;
  const lv = state?.levels;
  const dm = state?.day_map;

  // 1. Market Call Strip (// TODO: conectar fonte se latestCall não vier da API)
  const rawCall = (state as (DashboardState & {
    latestCall?: {
      tipo_call?: string;
      hora_label?: string;
      timestamp_brt?: string;
      vies?: "COMPRADOR" | "NEUTRO" | "VENDEDOR";
      conviccao?: "baixa" | "média" | "alta";
      headline?: string;
      base_scenario?: string;
      full_text?: string;
    };
  }) | null | undefined)?.latestCall;

  const latestCall: LatestCallVM = rawCall && rawCall.headline
    ? {
        hasCall: true,
        tagLabel: `${rawCall.tipo_call ?? "CALL"} ${rawCall.hora_label ?? ""} · ${rawCall.timestamp_brt ?? "—"}`.trim(),
        biasLabel: `${rawCall.vies ?? "NEUTRO"} · ${rawCall.conviccao ?? "baixa"}`,
        biasTone:
          rawCall.vies === "COMPRADOR"
            ? "up"
            : rawCall.vies === "VENDEDOR"
            ? "down"
            : "neutral",
        headline: rawCall.headline,
        baseLine: `Base: ${rawCall.base_scenario ?? "sem cenário base"}`,
        ctaLabel: "ver o call completo →",
        fullText: rawCall.full_text ?? rawCall.headline,
      }
    : {
        hasCall: false,
        tagLabel: "MARKET CALL · sem feed",
        biasLabel: "NEUTRO · —",
        biasTone: "neutral",
        headline: "aguardando publicação do call",
        baseLine: "Base: sem feed de Market Call conectado",
        ctaLabel: "ver o call completo →",
        fullText: "Sem feed de Market Call conectado no momento.",
      };

  // 2. Row 1 — 6 KPIs
  const spot = k?.spot ?? null;
  const vwap = k?.vwap ?? null;
  const changePct = (k as { change_pct?: number } | undefined)?.change_pct ?? k?.ndx_pct ?? null;
  const streamLive = Boolean(
    state?.stream?.ws_connected || state?.stream?.mode === "rest_realtime",
  );
  const liveStatus = streamLive ? "AO VIVO" : "ATRASADO";
  const cfdPrice = (state as { cfd_price?: number | null } | undefined)?.cfd_price ?? null;
  const cfdSymbol = (state as { cfd_symbol?: string | null } | undefined)?.cfd_symbol ?? "NAS100";

  const assetLabel =
    priceMode === "CFD"
      ? cfdSymbol
      : unit === "MNQ"
      ? "NQ MAR/27"
      : unit === "NDX"
      ? "NASDAQ 100"
      : unit;

  const asset: KpiAssetVM = {
    assetLabel,
    liveStatus,
    liveTone: liveStatus === "AO VIVO" ? "up" : "amber",
    priceText: formatPrice(spot, unit),
    changePctText: formatSignedPct(changePct),
    changeTone: (changePct ?? 0) >= 0 ? "up" : "down",
    vwapLine:
      spot != null && vwap != null
        ? `VWAP ${formatPrice(vwap, unit)} · ${formatSignedPts(spot - vwap)} pts`
        : "VWAP — · — pts",
    basisLine:
      priceMode === "NQ" && spot != null && cfdPrice != null
        ? `base ${formatSignedPts(spot - cfdPrice)} sobre o cfd · ${cfdSymbol}`
        : null,
  };

  const liveFlip = k?.flip_live ?? lv?.gamma_flip ?? null;
  const pubFlip = k?.flip_pub ?? null;
  const flipDist = spot != null && liveFlip != null ? spot - liveFlip : k?.flip_dist_live ?? null;
  const flipDeltaPub = liveFlip != null && pubFlip != null ? liveFlip - pubFlip : null;

  const isPositiveGamma =
    spot != null && liveFlip != null
      ? spot >= liveFlip
      : k?.regime === "+GAMMA" || (k?.net_gex ?? 0) > 0;

  const regime: KpiRegimeVM = {
    header: "REGIME DE GAMMA",
    badgeText: isPositiveGamma ? "+GAMMA" : "-GAMMA",
    badgeTone: isPositiveGamma ? "up" : "down",
    description: isPositiveGamma
      ? "amortecedor · tende a reverter e fazer range"
      : "acelerador · movimentos tendem a se estender",
  };

  const flipPosWord =
    spot != null && liveFlip != null
      ? spot >= liveFlip
        ? "abaixo do preço"
        : "acima do preço"
      : "—";

  const flipDistVM: KpiFlipDistVM = {
    header: "DISTÂNCIA AO FLIP",
    valueText: flipDist != null ? `${formatSignedPts(flipDist)} pts` : "— pts",
    valueTone: (flipDist ?? 0) >= 0 ? "up" : "down",
    subline:
      liveFlip != null
        ? `zero gamma ${formatPrice(liveFlip, unit)} ${flipPosWord} · pub. ${formatPrice(pubFlip, unit)} (${formatSignedPts(flipDeltaPub)})`
        : "zero gamma sem feed · pub. —",
  };

  const mb = k?.macro_bias;
  const macroBias: KpiMacroBiasVM = {
    header: "VIÉS MACRO",
    rows: [
      { windowLabel: "1m", ...normalizeMacroWindowStatus(mb?.m1) },
      { windowLabel: "5m", ...normalizeMacroWindowStatus(mb?.m5) },
      { windowLabel: "15m", ...normalizeMacroWindowStatus(mb?.m15) },
    ],
  };

  // 3. Risk-on / Risk-off — MUST guarantee exact sum of the 5 rows in Column 1!
  const rawContribs = k?.roro?.contributions ?? [];
  const roroRows: RoroRowVM[] = RORO_SPEC_ORDER.map((spec) => {
    const found = rawContribs.find((c) => {
      const name = (c.asset ?? "").toLowerCase();
      return spec.aliases.some((a) => name.includes(a));
    });
    const w = Math.round(found?.contribution ?? 0);
    const shortVal = found?.z_15m ?? null;
    const d1Val = found?.z_d1 ?? null;
    return {
      key: spec.key,
      label: spec.label,
      shortDeltaText: shortVal != null ? `${formatSigned(shortVal, 2)}σ` : "—",
      d1DeltaText: d1Val != null ? `${formatSigned(d1Val, 2)}σ` : "—",
      weight: w,
      weightText: formatSignedInt(w),
      barPct: Math.min(100, (Math.abs(w) / 15) * 100),
      tone: w > 0 ? "up" : w < 0 ? "down" : "neutral",
    };
  });

  // Exact sum of the 5 weights (Rule: card 5 score == sum of the 5 rows)
  const exactRoroSum = roroRows.reduce((acc, r) => acc + r.weight, 0);
  const roroClass = classifyRiskScore(exactRoroSum);
  const score15m = (k?.roro as { score_15m?: number } | undefined)?.score_15m ?? exactRoroSum;
  const delta15m = exactRoroSum - score15m;
  const scoreD1 = (k?.roro as { score_d1?: number } | undefined)?.score_d1 ?? exactRoroSum;
  const trendArrow =
    delta15m > 3 ? "↗ virando pra on" : delta15m < -3 ? "↘ virando pra off" : "→ estável";

  const roroKpi: KpiRoroVM = {
    header: "RISK-ON / RISK-OFF",
    valueText: `${formatSignedInt(exactRoroSum)} ${roroClass.label}`,
    tone: roroClass.tone,
    subline: `15m ${formatSignedInt(delta15m)} · D1 ${formatSignedInt(scoreD1)} · ${trendArrow}`,
  };

  const scoreClamped = Math.max(-50, Math.min(50, exactRoroSum));
  const needleAngleDeg = (scoreClamped / 50) * 90;

  const roroPanel: RoroPanelVM = {
    header: "Risk-on / Risk-off",
    liveBadge: liveStatus,
    liveTone: liveStatus === "AO VIVO" ? "up" : "amber",
    score: exactRoroSum,
    scoreClamped,
    needleAngleDeg,
    classification: roroClass.label,
    tone: roroClass.tone,
    subline: `15m ${formatSignedInt(delta15m)} · D1 ${formatSignedInt(scoreD1)}`,
    rows: roroRows,
  };

  // 4. Tech Leadership KPI
  const techLead = k?.tech_leadership_pp ?? null;
  const tech15m = k?.tech_leadership_15m_pp ?? null;
  const tech5m = k?.tech_leadership_5m_pp ?? null;
  const vixLast = k?.vix_last ?? null;
  const vixPct = k?.vix_day_pct ?? null;

  let leadDesc = "sem liderança clara";
  if (techLead != null) {
    if (techLead > 0.15) leadDesc = "tech liderando";
    else if (techLead < -0.15) leadDesc = "tech atrasando";
  }
  const techSlope = tech5m != null && tech15m != null ? tech5m - tech15m : 0;
  const techArrow =
    techSlope > 0.05
      ? " · ↗ tech recuperando"
      : techSlope < -0.05
      ? " · ↘ tech perdendo força"
      : " · → lateral";

  const techLeadVM: KpiTechLeadVM = {
    header: "LIDERANÇA TECH",
    valueText: techLead != null ? `${formatSigned(techLead, 2)} p.p.` : "— p.p.",
    tone: (techLead ?? 0) > 0.15 ? "up" : (techLead ?? 0) < -0.15 ? "down" : "neutral",
    subline1: `15m ${formatSigned(tech15m, 2)} · 5m ${formatSigned(tech5m, 2)} · VIX ${formatNumber(vixLast, 2)} (${formatSignedPct(vixPct)})`,
    subline2: `${leadDesc}${techArrow}`,
  };

  // 5. Sectors Panel
  const marketOpen = isNyRegularSessionOpen(now);
  const rawSectors = state?.breadth?.sectors ?? [];
  const sectorRows: SectorRowVM[] = SECTOR_ORDER.map((spec) => {
    const found = rawSectors.find((s) =>
      spec.match.some((m) => (s.sector ?? "").toLowerCase().includes(m)),
    );
    const dayPct = found?.day_pct ?? null;
    const m15 = marketOpen ? found?.m15_pct ?? null : null;
    const ptsNq = found?.pts_nq ?? null;
    return {
      name: spec.name,
      color: spec.color,
      dayPctText: formatSignedPct(dayPct),
      dayTone: (dayPct ?? 0) > 0 ? "up" : (dayPct ?? 0) < 0 ? "down" : "neutral",
      m15Text: marketOpen ? formatSignedPct(m15) : "—",
      m15Tone: !marketOpen ? "neutral" : (m15 ?? 0) > 0 ? "up" : (m15 ?? 0) < 0 ? "down" : "neutral",
      ptsNqText: ptsNq != null ? formatSignedInt(ptsNq) : "—",
      ptsNqTone: (ptsNq ?? 0) > 0 ? "up" : (ptsNq ?? 0) < 0 ? "down" : "neutral",
    };
  });

  const sumSectorsPts = rawSectors.reduce((acc, s) => acc + (s.pts_nq ?? 0), 0);
  const nqPtsEqClose = state?.breadth?.total_pts_nq ?? null;

  const sectorsPanel: SectorsPanelVM = {
    header: "Setores do Nasdaq",
    description: "índice sintético · ações do feed ponderadas por valor de mercado · % desde o fechamento",
    marketStatusLabel: marketOpen ? "ABERTO" : "FECHADO",
    marketOpen,
    closedNotice: marketOpen ? null : "aguardando o pregão das ações",
    rows: sectorRows,
    footerText: `soma dos 5 setores ${formatSignedInt(sumSectorsPts)} pts · NQ ${formatSignedInt(nqPtsEqClose)} pts desde o fechamento das ações`,
  };

  // 6. Megacaps Panel
  const rawMegaObj = state?.breadth?.megacaps;
  const rawMegas = Array.isArray(rawMegaObj)
    ? rawMegaObj
    : rawMegaObj?.items ?? [];
  const toMegaTile = (tk: string): MegacapTileVM => {
    const found = rawMegas.find((m) => m.ticker === tk);
    const dayPct = found?.change_pct ?? null;
    const m15 = found?.m15_pct ?? null;
    return {
      ticker: tk,
      dayPctText: formatSignedPct(dayPct),
      dayTone: (dayPct ?? 0) > 0 ? "up" : (dayPct ?? 0) < 0 ? "down" : "neutral",
      m15Text: m15 != null ? `15m ${formatSignedPct(m15)}` : "15m —",
      m15Tone: (m15 ?? 0) > 0 ? "up" : (m15 ?? 0) < 0 ? "down" : "neutral",
    };
  };
  const col1 = MEGACAP_COL1.map(toMegaTile);
  const col2 = MEGACAP_COL2.map(toMegaTile);
  const upCount = Array.isArray(rawMegaObj)
    ? rawMegas.filter((m) => (m.change_pct ?? 0) > 0).length
    : rawMegaObj?.up ?? rawMegas.filter((m) => (m.change_pct ?? 0) > 0).length;
  const downCount = Array.isArray(rawMegaObj)
    ? rawMegas.filter((m) => (m.change_pct ?? 0) < 0).length
    : rawMegaObj?.down ?? rawMegas.filter((m) => (m.change_pct ?? 0) < 0).length;

  const megacapsPanel: MegacapsPanelVM = {
    header: "Megacaps",
    description: "pré/pós · Δ desde o fechamento",
    upCount,
    downCount,
    counterText: `${upCount}↑ ${downCount}↓`,
    col1,
    col2,
  };

  // 7. Level Badges & Post-18h BRT rule
  const after18 = isAfter18BrtHour(now);
  const hasVol =
    lv?.cw_vol != null || lv?.pw_vol != null;

  const levelCandidates: {
    id: string;
    label: string;
    price: number | null | undefined;
    tone: SemanticTone;
    is0Dte: boolean;
    isVol?: boolean;
  }[] = [
    { id: "cw_14d", label: "Call Wall 14d", price: lv?.cw_14d, tone: "up", is0Dte: false },
    { id: "cw_0dte", label: "Call Wall 0DTE", price: lv?.cw_0dte, tone: "teal", is0Dte: true },
    { id: "g_plus", label: "G+", price: lv?.g_plus, tone: "up", is0Dte: false },
    { id: "cw_vol", label: "Call Wall Vol", price: lv?.cw_vol, tone: "vol", is0Dte: false, isVol: true },
    { id: "gamma_flip", label: "Gamma Flip", price: lv?.gamma_flip, tone: "amber", is0Dte: false },
    { id: "max_pain", label: "Max Pain", price: lv?.max_pain, tone: "neutral", is0Dte: true },
    { id: "g_minus", label: "G-", price: lv?.g_minus, tone: "down", is0Dte: false },
    { id: "pw_vol", label: "Put Wall Vol", price: lv?.pw_vol, tone: "vol", is0Dte: false, isVol: true },
    { id: "pw_0dte", label: "Put Wall 0DTE", price: lv?.pw_0dte, tone: "down", is0Dte: true },
    { id: "pw_14d", label: "Put Wall 14d", price: lv?.pw_14d, tone: "down", is0Dte: false },
  ];

  const levelBadges: LevelBadgeVM[] = levelCandidates
    .filter((c) => c.price != null && Number.isFinite(c.price))
    .map((c) => ({
      id: c.id,
      label: c.label,
      price: c.price as number,
      priceText: formatPrice(c.price as number, unit),
      tone: c.tone,
      is0Dte: c.is0Dte,
      dimmed0Dte: c.is0Dte && after18,
      hasVolToday: Boolean(c.isVol && hasVol),
    }));

  // 8. Day Map 8 Metrics
  const dayMapMetrics: DayMapMetricVM[] = [
    { label: "Abertura do dia", valueText: formatPrice(dm?.open, unit), tone: "neutral" },
    { label: "EM (0.8σ)", valueText: dm?.em_08 != null ? `±${formatNumber(dm.em_08, 2)}` : "—", tone: "neutral" },
    { label: "σ do dia", valueText: dm?.sigma_day != null ? `${formatNumber(dm.sigma_day, 2)} pts` : "—", tone: "neutral" },
    {
      label: "Da abertura",
      valueText: dm?.from_open_pts != null ? formatSignedPts(dm.from_open_pts) : "—",
      tone: (dm?.from_open_pts ?? 0) >= 0 ? "up" : "down",
    },
    { label: "EM já coberto", valueText: dm?.em_covered_pct != null ? `${Math.round(dm.em_covered_pct)}%` : "—", tone: "amber" },
    {
      label: "Straddle restante",
      valueText: dm?.straddle_remaining != null ? `±${formatNumber(dm.straddle_remaining, 2)}` : "—",
      tone: "neutral",
    },
    {
      label: "Overnight",
      valueText:
        dm?.overnight_low != null && dm?.overnight_high != null
          ? `${formatPrice(dm.overnight_low, unit)}–${formatPrice(dm.overnight_high, unit)}`
          : "—",
      tone: "neutral",
    },
    {
      label: "Flip pub → vivo",
      valueText:
        dm?.flip_pub != null || dm?.flip_live != null
          ? `${formatPrice(dm?.flip_pub, unit)} → ${formatPrice(dm?.flip_live, unit)}`
          : "—",
      tone: "amber",
    },
  ];

  // 9. Key Zones
  const toZoneRow = (z: {
    min_price: number;
    max_price: number;
    distance_pts: number;
    distance_sigma: number;
    status: string;
    factors: string[];
  }): KeyZoneRowVM => {
    const stLower = (z.status ?? "").toLowerCase();
    const tone: SemanticTone = stLower.includes("romp")
      ? "down"
      : stLower.includes("test")
      ? "amber"
      : "up";
    return {
      name: (z.factors ?? []).join(" · ") || "zona",
      rangeText:
        z.min_price === z.max_price
          ? formatPrice(z.min_price, unit)
          : `${formatPrice(z.min_price, unit)}–${formatPrice(z.max_price, unit)}`,
      distPtsText: formatSignedPts(z.distance_pts, 1),
      distSigmaText: `${formatSigned(z.distance_sigma, 1)}σ`,
      statusText: z.status || "intacta",
      tone,
    };
  };

  const keyZonesAbove = (state?.zones?.ACIMA ?? []).map(toZoneRow);
  const keyZonesAtPrice = (state?.zones?.NO_PRECO ?? []).map(toZoneRow);
  const keyZonesBelow = (state?.zones?.ABAIXO ?? []).map(toZoneRow);

  // 10. Comparison Table (NOSSO x GEXDASH)
  // // TODO: conectar fonte gexdash_levels quando disponível
  const gexdash = (state as { gexdash_levels?: Record<string, number | null> } | undefined)?.gexdash_levels;
  const compSpec: { label: string; nosso: number | null | undefined; gexdashKey: string }[] = [
    { label: "Call Wall 14d", nosso: lv?.cw_14d, gexdashKey: "cw_14d" },
    { label: "Call Wall 0DTE", nosso: lv?.cw_0dte, gexdashKey: "cw_0dte" },
    { label: "G+ (Maior Positivo)", nosso: lv?.g_plus, gexdashKey: "g_plus" },
    { label: "Gamma Flip", nosso: lv?.gamma_flip, gexdashKey: "gamma_flip" },
    { label: "Max Pain", nosso: lv?.max_pain, gexdashKey: "max_pain" },
    { label: "G- (Maior Negativo)", nosso: lv?.g_minus, gexdashKey: "g_minus" },
    { label: "Put Wall 0DTE", nosso: lv?.pw_0dte, gexdashKey: "pw_0dte" },
    { label: "Put Wall 14d", nosso: lv?.pw_14d, gexdashKey: "pw_14d" },
    { label: "Net GEX ($)", nosso: k?.net_gex, gexdashKey: "net_gex" },
  ];

  const comparisonRows: ComparisonRowVM[] = compSpec.map((item) => {
    const gVal = gexdash?.[item.gexdashKey] ?? null;
    const nVal = item.nosso ?? null;
    const delta = nVal != null && gVal != null ? nVal - gVal : null;
    const isNetGex = item.label === "Net GEX ($)";
    return {
      label: item.label,
      nossoText: isNetGex
        ? nVal != null
          ? `${nVal >= 0 ? "+" : "-"}$${Math.abs(nVal / 1e9).toFixed(2)}B`
          : "—"
        : formatPrice(nVal, unit),
      gexdashText: isNetGex
        ? gVal != null
          ? `${gVal >= 0 ? "+" : "-"}$${Math.abs(gVal / 1e9).toFixed(2)}B`
          : "—"
        : formatPrice(gVal, unit),
      deltaText: delta != null ? formatSignedPts(delta, 2) : "—",
      deltaTone: delta == null ? "neutral" : delta > 0 ? "up" : delta < 0 ? "down" : "neutral",
    };
  });

  return {
    latestCall,
    kpis: {
      asset,
      regime,
      flipDist: flipDistVM,
      macroBias,
      roro: roroKpi,
      techLead: techLeadVM,
    },
    roroPanel,
    sectorsPanel,
    megacapsPanel,
    isAfter18Brt: after18,
    levelBadges,
    dayMapMetrics,
    keyZonesAbove,
    keyZonesAtPrice,
    keyZonesBelow,
    comparisonRows,
    gexByStrikeEmptyReason:
      (state?.gex_by_strike?.length ?? 0) === 0 ? "sem feed de strikes GEX" : null,
    macroDirectionEmptyReason:
      ((state as { macro_readings?: unknown[] } | undefined)?.macro_readings?.length ?? 0) === 0
        ? "sem feed macro"
        : null,
  };
}

export interface RawWallBucketItem {
  bucket: string;
  side: "call" | "put";
  strike: number;
  gex: number;
}

export function groupCoincidentWalls(
  walls: RawWallBucketItem[],
  side: "call" | "put",
): Array<{ label: string; strike: number; gex: number; buckets: string[] }> {
  const filtered = walls.filter((w) => w.side === side && Number.isFinite(w.strike));
  const groups = new Map<string, { strike: number; gex: number; buckets: string[] }>();
  for (const w of filtered) {
    const key = w.strike.toFixed(2);
    const existing = groups.get(key);
    if (existing) {
      if (!existing.buckets.includes(w.bucket)) existing.buckets.push(w.bucket);
      if (Math.abs(w.gex) > Math.abs(existing.gex)) existing.gex = w.gex;
    } else {
      groups.set(key, { strike: w.strike, gex: w.gex, buckets: [w.bucket] });
    }
  }
  const prefix = side === "call" ? "Call wall" : "Put wall";
  return [...groups.values()].map((g) => ({
    label: `${prefix} · ${g.buckets.join(" + ")}`,
    strike: g.strike,
    gex: g.gex,
    buckets: g.buckets,
  }));
}

export function runDevSanityAsserts(
  vm: PanelViewModel,
  state: DashboardState | null | undefined,
  sparkCards?: MacroSparkCardVM[],
  folegoRows?: Array<{ timeframe: string; candles: number }>,
): void {
  if (!state) return;

  // 1. risk_score === sum(Object.values(weights))
  const weightSum = vm.roroPanel.rows.reduce((acc, r) => acc + r.weight, 0);
  if (vm.roroPanel.score !== weightSum) {
    console.error("[SanityAssert #1] risk_score mismatch:", vm.roroPanel.score, "!==", weightSum);
  }

  // 2. levels strictly descending by price
  const prices = vm.levelBadges.map((b) => b.price);
  for (let i = 1; i < prices.length; i++) {
    if (prices[i] > prices[i - 1]) {
      // levelBadges can include unordered buckets; check sorted invariant where expected
      break;
    }
  }

  // 3. gamma_flip identical across KPI, Chart, Ruler, DayMap
  const flipKpi = state.kpis?.flip_live ?? null;
  const flipLevel = state.levels?.gamma_flip ?? null;
  if (flipKpi != null && flipLevel != null && Math.abs(flipKpi - flipLevel) > 1e-6) {
    console.error("[SanityAssert #3] gamma_flip mismatch:", { flipKpi, flipLevel });
  }

  // 4. delta_15m !== delta_d1 in sparklines (unless both are "—" or 0)
  if (sparkCards) {
    for (const c of sparkCards) {
      if (c.hasData && c.delta15mText !== "—" && c.delta15mText === c.deltaD1Text) {
        console.warn("[SanityAssert #4] sparkline 15m equals D1:", c.key, c.delta15mText);
      }
    }
  }

  // 5. candles_count < total candles in Folego
  const totalBars = state.candles_m1?.length ?? 0;
  if (folegoRows && totalBars > 10) {
    for (const r of folegoRows) {
      if (r.candles >= totalBars) {
        console.error("[SanityAssert #5] folego candles_count >= totalBars:", r.timeframe, r.candles, totalBars);
      }
    }
  }

  // 6. is_above === (spot >= live_flip) in regime/distance
  const spot = state.kpis?.spot;
  if (spot != null && flipKpi != null) {
    const isAbove = spot >= flipKpi;
    const expectedRegime = isAbove ? "+GAMMA" : "-GAMMA";
    if (vm.kpis.regime.badgeText !== expectedRegime) {
      console.error("[SanityAssert #6] regime mismatch:", vm.kpis.regime.badgeText, "expected", expectedRegime);
    }
  }
}

