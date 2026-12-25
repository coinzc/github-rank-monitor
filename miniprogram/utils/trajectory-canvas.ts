import {
  findNearestTrajectoryPointIndex,
  type ProjectedTrajectoryPoint,
  type TrajectoryChartSeries,
} from "@github-rank-monitor/shared";
import { formatCompactNumber, formatExactNumber } from "./format";
import type { AppTheme } from "./theme";

export type TrajectoryChartMetric = "stars" | "rank";

export interface DrawTrajectoryChartOptions {
  readonly theme?: AppTheme;
  readonly activeIndex?: number | null;
}

const CANVAS_PADDING = {
  minLeft: 48,
  right: 22,
  top: 24,
  bottom: 28,
} as const;

const MIN_MID_LABEL_GAP_PX = 44;

interface ChartPalette {
  readonly gridColor: string;
  readonly labelColor: string;
  readonly haloColor: string;
  readonly starLineStartColor: string;
  readonly starLineEndColor: string;
  readonly starPointColor: string;
  readonly starMarkerColor: string;
  readonly starGlowColor: string;
  readonly cobaltStartColor: string;
  readonly cobaltEndColor: string;
  readonly rankGlowColor: string;
  readonly starsFillTop: string;
  readonly starsFillBottom: string;
  readonly rankFillTop: string;
  readonly rankFillBottom: string;
  readonly gapStrokeColor: string;
  readonly crosshairColor: string;
}

const CHART_PALETTES: Readonly<Record<AppTheme, ChartPalette>> = {
  dark: {
    gridColor: "rgba(155, 190, 245, 0.16)",
    labelColor: "#95AACB",
    haloColor: "#0C1322",
    starLineStartColor: "#3B8BFF",
    starLineEndColor: "#FFC145",
    starPointColor: "#3B8BFF",
    starMarkerColor: "#FFC145",
    starGlowColor: "rgba(255, 193, 69, 0.34)",
    cobaltStartColor: "#3B8BFF",
    cobaltEndColor: "#6CC7FF",
    rankGlowColor: "rgba(108, 199, 255, 0.28)",
    starsFillTop: "rgba(255, 193, 69, 0.26)",
    starsFillBottom: "rgba(59, 139, 255, 0.0)",
    rankFillTop: "rgba(59, 139, 255, 0.22)",
    rankFillBottom: "rgba(59, 139, 255, 0.0)",
    gapStrokeColor: "rgba(149, 170, 203, 0.56)",
    crosshairColor: "rgba(242, 246, 255, 0.42)",
  },
  light: {
    gridColor: "rgba(20, 27, 38, 0.09)",
    labelColor: "#55647A",
    haloColor: "#FDFDFC",
    starLineStartColor: "#F59E0B",
    starLineEndColor: "#D97706",
    starPointColor: "#F59E0B",
    starMarkerColor: "#D97706",
    starGlowColor: "rgba(245, 158, 11, 0.28)",
    cobaltStartColor: "#1D5BD6",
    cobaltEndColor: "#0EA5E9",
    rankGlowColor: "rgba(29, 91, 214, 0.22)",
    starsFillTop: "rgba(245, 158, 11, 0.22)",
    starsFillBottom: "rgba(245, 158, 11, 0.0)",
    rankFillTop: "rgba(29, 91, 214, 0.18)",
    rankFillBottom: "rgba(29, 91, 214, 0.0)",
    gapStrokeColor: "rgba(85, 100, 122, 0.48)",
    crosshairColor: "rgba(20, 27, 38, 0.28)",
  },
};

const AXIS_FONT =
  '600 11px "DIN Alternate", "Bahnschrift", "Segoe UI", "Roboto", sans-serif';
const CALLOUT_FONT =
  '700 12px "DIN Alternate", "Bahnschrift", "Segoe UI", "Roboto", sans-serif';

interface MetricDescriptor {
  readonly lineStartColor: string;
  readonly lineEndColor: string;
  readonly fillTop: string;
  readonly fillBottom: string;
  readonly pointColor: string;
  readonly terminalColor: string;
  readonly glowColor: string;
  isFlat(series: TrajectoryChartSeries): boolean;
  axisLabels(series: TrajectoryChartSeries): { top: string; bottom: string };
  yRatio(point: ProjectedTrajectoryPoint): number;
  pointLabel(point: ProjectedTrajectoryPoint): string;
}

function getMetricDescriptor(
  metric: TrajectoryChartMetric,
  palette: ChartPalette,
): MetricDescriptor {
  if (metric === "stars") {
    return {
      lineStartColor: palette.starLineStartColor,
      lineEndColor: palette.starLineEndColor,
      fillTop: palette.starsFillTop,
      fillBottom: palette.starsFillBottom,
      pointColor: palette.starPointColor,
      terminalColor: palette.starMarkerColor,
      glowColor: palette.starGlowColor,
      isFlat: (series) => series.maxStars === series.minStars,
      axisLabels(series) {
        const compactTop = formatCompactNumber(series.maxStars);
        const compactBottom = formatCompactNumber(series.minStars);
        if (series.maxStars !== series.minStars && compactTop === compactBottom) {
          return {
            top: formatExactNumber(series.maxStars),
            bottom: formatExactNumber(series.minStars),
          };
        }
        return { top: compactTop, bottom: compactBottom };
      },
      yRatio: (point) => point.starsYRatio,
      pointLabel: (point) => formatCompactNumber(point.totalStars),
    };
  }

  return {
    lineStartColor: palette.cobaltStartColor,
    lineEndColor: palette.cobaltEndColor,
    fillTop: palette.rankFillTop,
    fillBottom: palette.rankFillBottom,
    pointColor: palette.cobaltStartColor,
    terminalColor: palette.cobaltEndColor,
    glowColor: palette.rankGlowColor,
    isFlat: (series) => series.bestRank === series.worstRank,
    axisLabels: (series) => ({
      top: `#${series.bestRank}`,
      bottom: `#${series.worstRank}`,
    }),
    yRatio: (point) => point.rankYRatio,
    pointLabel: (point) => `#${point.bestRank}`,
  };
}

interface CanvasGradient2D {
  addColorStop(offset: number, color: string): void;
}

interface Canvas2DContext {
  clearRect(x: number, y: number, w: number, h: number): void;
  beginPath(): void;
  closePath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  stroke(): void;
  fill(): void;
  arc(
    x: number,
    y: number,
    r: number,
    startAngle: number,
    endAngle: number,
  ): void;
  fillText(text: string, x: number, y: number): void;
  measureText?(text: string): { width: number };
  scale(x: number, y: number): void;
  setTransform?(
    a: number,
    b: number,
    c: number,
    d: number,
    e: number,
    f: number,
  ): void;
  setLineDash(segments: number[]): void;
  createLinearGradient(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
  ): CanvasGradient2D;
  strokeStyle: string | CanvasGradient2D;
  fillStyle: string | CanvasGradient2D;
  lineWidth: number;
  lineJoin: "bevel" | "round" | "miter";
  lineCap: "butt" | "round" | "square";
  font: string;
  textAlign: "left" | "right" | "center" | "start" | "end";
  textBaseline:
    | "top"
    | "hanging"
    | "middle"
    | "alphabetic"
    | "ideographic"
    | "bottom";
}

export interface Canvas2DNode {
  width: number;
  height: number;
  getContext(type: "2d"): Canvas2DContext;
}

interface PlotCoord {
  readonly x: number;
  readonly y: number;
  readonly dateLabel: string;
  readonly valueLabel: string;
  readonly gapDaysFromPrevious: number;
}

function resolveDynamicPaddingLeft(
  ctx: Canvas2DContext,
  labels: { top: string; bottom: string },
  width: number,
): number {
  let maxTextWidth = Math.max(labels.top.length, labels.bottom.length) * 7;
  if (typeof ctx.measureText === "function") {
    try {
      const topWidth = ctx.measureText(labels.top)?.width ?? 0;
      const bottomWidth = ctx.measureText(labels.bottom)?.width ?? 0;
      maxTextWidth = Math.max(topWidth, bottomWidth, maxTextWidth);
    } catch {
      // Fallback to character estimate if measureText throws on older runtime
    }
  }
  const desired = Math.max(CANVAS_PADDING.minLeft, Math.ceil(maxTextWidth) + 14);
  const maxAllowed = Math.max(CANVAS_PADDING.minLeft, Math.floor(width * 0.32));
  return Math.min(desired, maxAllowed);
}

export function resolveTrajectoryTouchPointIndex(
  series: TrajectoryChartSeries,
  touchX: number,
  width: number,
  paddingLeft: number = CANVAS_PADDING.minLeft,
): number {
  if (
    series.points.length === 0 ||
    !Number.isFinite(touchX) ||
    !Number.isFinite(width) ||
    width <= 0
  ) {
    return -1;
  }
  const safeLeft = Math.max(CANVAS_PADDING.minLeft, paddingLeft);
  const plotWidth = Math.max(width - safeLeft - CANVAS_PADDING.right, 1);
  const ratio = (touchX - safeLeft) / plotWidth;
  return findNearestTrajectoryPointIndex(series.points, ratio);
}

function traceFourPointStarPath(
  ctx: Canvas2DContext,
  cx: number,
  cy: number,
  outerRadius: number,
): void {
  const innerRadius = outerRadius * 0.38;
  ctx.beginPath();
  for (let i = 0; i < 8; i += 1) {
    const radius = i % 2 === 0 ? outerRadius : innerRadius;
    const angle = (Math.PI / 4) * i - Math.PI / 2;
    const x = cx + radius * Math.cos(angle);
    const y = cy + radius * Math.sin(angle);
    if (i === 0) {
      ctx.moveTo(x, y);
    } else {
      ctx.lineTo(x, y);
    }
  }
  ctx.closePath();
}

function splitIntoContiguousRuns(coords: readonly PlotCoord[]): PlotCoord[][] {
  const runs: PlotCoord[][] = [];
  let currentRun: PlotCoord[] = [];

  for (const coord of coords) {
    if (currentRun.length > 0 && coord.gapDaysFromPrevious > 1) {
      runs.push(currentRun);
      currentRun = [coord];
    } else {
      currentRun.push(coord);
    }
  }
  if (currentRun.length > 0) {
    runs.push(currentRun);
  }
  return runs;
}

export function drawTrajectoryChart(
  canvas: Canvas2DNode,
  width: number,
  height: number,
  dpr: number,
  series: TrajectoryChartSeries,
  metric: TrajectoryChartMetric,
  options: DrawTrajectoryChartOptions = {},
): number {
  const targetPixelWidth = Math.round(width * dpr);
  const targetPixelHeight = Math.round(height * dpr);
  const ctx = canvas.getContext("2d");

  if (
    canvas.width !== targetPixelWidth ||
    canvas.height !== targetPixelHeight
  ) {
    canvas.width = targetPixelWidth;
    canvas.height = targetPixelHeight;
    ctx.scale(dpr, dpr);
  } else if (typeof ctx.setTransform === "function") {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  } else {
    canvas.width = targetPixelWidth;
    canvas.height = targetPixelHeight;
    ctx.scale(dpr, dpr);
  }
  ctx.clearRect(0, 0, width, height);

  if (series.points.length === 0) {
    return CANVAS_PADDING.minLeft;
  }

  const theme: AppTheme = options.theme === "light" ? "light" : "dark";
  const palette = CHART_PALETTES[theme];
  const descriptor = getMetricDescriptor(metric, palette);

  ctx.font = AXIS_FONT;
  const labels = descriptor.axisLabels(series);
  const paddingLeft = resolveDynamicPaddingLeft(ctx, labels, width);
  const { right: paddingRight, top: paddingTop, bottom: paddingBottom } =
    CANVAS_PADDING;
  const plotWidth = Math.max(width - paddingLeft - paddingRight, 1);
  const plotHeight = Math.max(height - paddingTop - paddingBottom, 1);
  const plotBottom = paddingTop + plotHeight;

  // Dashed horizontal reference lines
  ctx.strokeStyle = palette.gridColor;
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 4]);
  for (const ratio of [0, 0.5, 1]) {
    const y = paddingTop + ratio * plotHeight;
    ctx.beginPath();
    ctx.moveTo(paddingLeft, y);
    ctx.lineTo(width - paddingRight, y);
    ctx.stroke();
  }
  ctx.setLineDash([]);

  // Y-axis tabular labels
  ctx.fillStyle = palette.labelColor;
  ctx.font = AXIS_FONT;
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";

  if (descriptor.isFlat(series)) {
    ctx.fillText(labels.top, paddingLeft - 8, paddingTop + plotHeight * 0.5);
  } else {
    ctx.fillText(labels.top, paddingLeft - 8, paddingTop);
    ctx.fillText(labels.bottom, paddingLeft - 8, plotBottom);
  }

  const coords: PlotCoord[] = series.points.map((point) => ({
    x: paddingLeft + point.xRatio * plotWidth,
    y: paddingTop + descriptor.yRatio(point) * plotHeight,
    dateLabel: point.dateLabel,
    valueLabel: descriptor.pointLabel(point),
    gapDaysFromPrevious: point.gapDaysFromPrevious,
  }));

  // Draw contiguous runs (area fill + solid stroke) and dashed unshaded gap connectors
  if (coords.length > 1) {
    const first = coords[0]!;
    const last = coords[coords.length - 1]!;
    const areaGradient = ctx.createLinearGradient(0, paddingTop, 0, plotBottom);
    areaGradient.addColorStop(0, descriptor.fillTop);
    areaGradient.addColorStop(1, descriptor.fillBottom);

    const strokeGradient = ctx.createLinearGradient(
      first.x,
      first.y,
      last.x,
      last.y,
    );
    strokeGradient.addColorStop(0, descriptor.lineStartColor);
    strokeGradient.addColorStop(1, descriptor.lineEndColor);

    const runs = splitIntoContiguousRuns(coords);
    for (const run of runs) {
      if (run.length < 2) {
        continue;
      }
      const runFirst = run[0]!;
      const runLast = run[run.length - 1]!;

      ctx.fillStyle = areaGradient;
      ctx.beginPath();
      ctx.moveTo(runFirst.x, plotBottom);
      for (const coord of run) {
        ctx.lineTo(coord.x, coord.y);
      }
      ctx.lineTo(runLast.x, plotBottom);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = strokeGradient;
      ctx.lineWidth = 2.6;
      ctx.lineJoin = "round";
      ctx.lineCap = "round";
      ctx.setLineDash([]);
      ctx.beginPath();
      run.forEach((coord, idx) => {
        if (idx === 0) {
          ctx.moveTo(coord.x, coord.y);
        } else {
          ctx.lineTo(coord.x, coord.y);
        }
      });
      ctx.stroke();
    }

    // Unranked gaps (gapDaysFromPrevious > 1): dashed unshaded line segments
    ctx.strokeStyle = palette.gapStrokeColor;
    ctx.lineWidth = 1.6;
    ctx.lineCap = "butt";
    ctx.setLineDash([5, 4]);
    for (let index = 1; index < coords.length; index += 1) {
      const current = coords[index]!;
      if (current.gapDaysFromPrevious <= 1) {
        continue;
      }
      const previous = coords[index - 1]!;
      ctx.beginPath();
      ctx.moveTo(previous.x, previous.y);
      ctx.lineTo(current.x, current.y);
      ctx.stroke();
    }
    ctx.setLineDash([]);
  }

  // Optional vertical touch-scrubbing crosshair behind active node
  const activeIndex =
    typeof options.activeIndex === "number" &&
    options.activeIndex >= 0 &&
    options.activeIndex < coords.length
      ? options.activeIndex
      : null;

  if (activeIndex !== null) {
    const activeCoord = coords[activeIndex]!;
    ctx.strokeStyle = palette.crosshairColor;
    ctx.lineWidth = 1.2;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(activeCoord.x, paddingTop);
    ctx.lineTo(activeCoord.x, plotBottom);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // Nodes + terminal four-point star + active highlighted ring
  const lastIndex = coords.length - 1;
  coords.forEach((coord, index) => {
    if (index === activeIndex) {
      ctx.fillStyle = descriptor.glowColor;
      ctx.beginPath();
      ctx.arc(coord.x, coord.y, 12, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = palette.haloColor;
      ctx.beginPath();
      ctx.arc(coord.x, coord.y, 7.2, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = descriptor.terminalColor;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(coord.x, coord.y, 6, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = descriptor.terminalColor;
      ctx.beginPath();
      ctx.arc(coord.x, coord.y, 3, 0, Math.PI * 2);
      ctx.fill();
      return;
    }

    if (index === lastIndex) {
      ctx.fillStyle = descriptor.glowColor;
      ctx.beginPath();
      ctx.arc(coord.x, coord.y, 11.5, 0, Math.PI * 2);
      ctx.fill();

      traceFourPointStarPath(ctx, coord.x, coord.y, 8);
      ctx.strokeStyle = palette.haloColor;
      ctx.lineWidth = 2;
      ctx.lineJoin = "round";
      ctx.stroke();
      ctx.fillStyle = descriptor.terminalColor;
      ctx.fill();
    } else {
      ctx.fillStyle = palette.haloColor;
      ctx.beginPath();
      ctx.arc(coord.x, coord.y, 4.4, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = descriptor.pointColor;
      ctx.beginPath();
      ctx.arc(coord.x, coord.y, 2.8, 0, Math.PI * 2);
      ctx.fill();
    }
  });

  if (coords.length === 1 && coords[0]) {
    ctx.fillStyle = descriptor.terminalColor;
    ctx.font = CALLOUT_FONT;
    ctx.textAlign = "center";
    ctx.textBaseline = "bottom";
    ctx.fillText(coords[0].valueLabel, coords[0].x, coords[0].y - 14);
  }

  // X-axis date labels (prevent collisions on uneven calendar spans)
  ctx.font = AXIS_FONT;
  ctx.textAlign = "center";
  ctx.textBaseline = "top";

  const labelIndices = new Set<number>([0, lastIndex]);
  if (coords.length >= 3) {
    const midIndex = findNearestTrajectoryPointIndex(series.points, 0.5);
    if (midIndex > 0 && midIndex < lastIndex) {
      const firstCoord = coords[0]!;
      const midCoord = coords[midIndex]!;
      const lastCoord = coords[lastIndex]!;
      if (
        midCoord.x - firstCoord.x >= MIN_MID_LABEL_GAP_PX &&
        lastCoord.x - midCoord.x >= MIN_MID_LABEL_GAP_PX
      ) {
        labelIndices.add(midIndex);
      }
    }
  }

  for (const idx of labelIndices) {
    const coord = coords[idx];
    if (coord) {
      ctx.fillStyle =
        idx === (activeIndex ?? lastIndex)
          ? descriptor.terminalColor
          : palette.labelColor;
      ctx.fillText(coord.dateLabel, coord.x, plotBottom + 9);
    }
  }

  return paddingLeft;
}
