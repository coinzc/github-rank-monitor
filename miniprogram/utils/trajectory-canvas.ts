import type {
  ProjectedTrajectoryPoint,
  TrajectoryChartSeries,
} from "@github-rank-monitor/shared";
import { formatCompactNumber, formatGainCount } from "./format";

export type TrajectoryChartMetric = "stars" | "rank";

const CHART_THEME = {
  gridColor: "rgba(155, 190, 245, 0.16)",
  labelColor: "#768BAD",
  labelHighlightColor: "#FFC145",
  haloColor: "#0C1322",
  starMarkerColor: "#FFC145",
  starGlowColor: "rgba(255, 193, 69, 0.32)",
  cobaltStartColor: "#3B8BFF",
  cobaltEndColor: "#6CC7FF",
  starsFillTop: "rgba(255, 193, 69, 0.26)",
  starsFillBottom: "rgba(59, 139, 255, 0.0)",
  rankFillTop: "rgba(59, 139, 255, 0.22)",
  rankFillBottom: "rgba(59, 139, 255, 0.0)",
  axisFont:
    '600 11px "DIN Alternate", "Bahnschrift", "Segoe UI", "Roboto", sans-serif',
  calloutFont:
    '700 12px "DIN Alternate", "Bahnschrift", "Segoe UI", "Roboto", sans-serif',
} as const;

interface MetricDescriptor {
  readonly lineStartColor: string;
  readonly lineEndColor: string;
  readonly fillTop: string;
  readonly fillBottom: string;
  readonly pointColor: string;
  readonly terminalColor: string;
  isFlat(series: TrajectoryChartSeries): boolean;
  axisLabels(series: TrajectoryChartSeries): { top: string; bottom: string };
  yRatio(point: ProjectedTrajectoryPoint): number;
  pointLabel(point: ProjectedTrajectoryPoint): string;
}

const METRIC_DESCRIPTORS: Readonly<
  Record<TrajectoryChartMetric, MetricDescriptor>
> = {
  stars: {
    lineStartColor: CHART_THEME.cobaltStartColor,
    lineEndColor: CHART_THEME.starMarkerColor,
    fillTop: CHART_THEME.starsFillTop,
    fillBottom: CHART_THEME.starsFillBottom,
    pointColor: CHART_THEME.cobaltStartColor,
    terminalColor: CHART_THEME.starMarkerColor,
    isFlat: (series) => series.maxStars === series.minStars,
    axisLabels(series) {
      const compactTop = formatCompactNumber(series.maxStars);
      const compactBottom = formatCompactNumber(series.minStars);
      if (series.maxStars !== series.minStars && compactTop === compactBottom) {
        return {
          top: formatGainCount(series.maxStars),
          bottom: formatGainCount(series.minStars),
        };
      }
      return { top: compactTop, bottom: compactBottom };
    },
    yRatio: (point) => point.starsYRatio,
    pointLabel: (point) => formatCompactNumber(point.totalStars),
  },
  rank: {
    lineStartColor: CHART_THEME.cobaltStartColor,
    lineEndColor: CHART_THEME.cobaltEndColor,
    fillTop: CHART_THEME.rankFillTop,
    fillBottom: CHART_THEME.rankFillBottom,
    pointColor: CHART_THEME.cobaltStartColor,
    terminalColor: CHART_THEME.cobaltEndColor,
    isFlat: (series) => series.bestRank === series.worstRank,
    axisLabels: (series) => ({
      top: `#${series.bestRank}`,
      bottom: `#${series.worstRank}`,
    }),
    yRatio: (point) => point.rankYRatio,
    pointLabel: (point) => `#${point.bestRank}`,
  },
};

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
  scale(x: number, y: number): void;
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

export function drawTrajectoryChart(
  canvas: Canvas2DNode,
  width: number,
  height: number,
  dpr: number,
  series: TrajectoryChartSeries,
  metric: TrajectoryChartMetric,
): void {
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);

  const ctx = canvas.getContext("2d");
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, width, height);

  if (series.points.length === 0) {
    return;
  }

  const descriptor = METRIC_DESCRIPTORS[metric];
  const paddingLeft = 52;
  const paddingRight = 22;
  const paddingTop = 24;
  const paddingBottom = 28;
  const plotWidth = Math.max(width - paddingLeft - paddingRight, 1);
  const plotHeight = Math.max(height - paddingTop - paddingBottom, 1);
  const plotBottom = paddingTop + plotHeight;

  // Deep Astral dashed latitude reference lines
  ctx.strokeStyle = CHART_THEME.gridColor;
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
  ctx.fillStyle = CHART_THEME.labelColor;
  ctx.font = CHART_THEME.axisFont;
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";

  const labels = descriptor.axisLabels(series);
  if (descriptor.isFlat(series)) {
    ctx.fillText(labels.top, paddingLeft - 8, paddingTop + plotHeight * 0.5);
  } else {
    ctx.fillText(labels.top, paddingLeft - 8, paddingTop);
    ctx.fillText(labels.bottom, paddingLeft - 8, plotBottom);
  }

  const coords = series.points.map((point) => ({
    x: paddingLeft + point.xRatio * plotWidth,
    y: paddingTop + descriptor.yRatio(point) * plotHeight,
    dateLabel: point.dateLabel,
    valueLabel: descriptor.pointLabel(point),
  }));

  // Luminous under-glow area fill
  if (coords.length > 1) {
    const first = coords[0]!;
    const last = coords[coords.length - 1]!;
    const areaGradient = ctx.createLinearGradient(0, paddingTop, 0, plotBottom);
    areaGradient.addColorStop(0, descriptor.fillTop);
    areaGradient.addColorStop(1, descriptor.fillBottom);

    ctx.fillStyle = areaGradient;
    ctx.beginPath();
    ctx.moveTo(first.x, plotBottom);
    for (const coord of coords) {
      ctx.lineTo(coord.x, coord.y);
    }
    ctx.lineTo(last.x, plotBottom);
    ctx.closePath();
    ctx.fill();

    // Cobalt-to-Gold orbital trajectory stroke
    const strokeGradient = ctx.createLinearGradient(
      first.x,
      first.y,
      last.x,
      last.y,
    );
    strokeGradient.addColorStop(0, descriptor.lineStartColor);
    strokeGradient.addColorStop(1, descriptor.lineEndColor);

    ctx.strokeStyle = strokeGradient;
    ctx.lineWidth = 2.6;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.beginPath();
    coords.forEach((coord, index) => {
      if (index === 0) {
        ctx.moveTo(coord.x, coord.y);
      } else {
        ctx.lineTo(coord.x, coord.y);
      }
    });
    ctx.stroke();
  }

  // Intermediate orbital nodes + terminal glowing four-point star
  const lastIndex = coords.length - 1;
  coords.forEach((coord, index) => {
    if (index === lastIndex) {
      // Soft outer astral halo
      ctx.fillStyle =
        metric === "stars"
          ? CHART_THEME.starGlowColor
          : "rgba(124, 196, 255, 0.25)";
      ctx.beginPath();
      ctx.arc(coord.x, coord.y, 12.5, 0, Math.PI * 2);
      ctx.fill();

      traceFourPointStarPath(ctx, coord.x, coord.y, 8.5);
      ctx.strokeStyle = CHART_THEME.haloColor;
      ctx.lineWidth = 2.2;
      ctx.lineJoin = "round";
      ctx.stroke();
      ctx.fillStyle = descriptor.terminalColor;
      ctx.fill();
    } else {
      ctx.fillStyle = CHART_THEME.haloColor;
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
    ctx.font = CHART_THEME.calloutFont;
    ctx.textAlign = "center";
    ctx.textBaseline = "bottom";
    ctx.fillText(coords[0].valueLabel, coords[0].x, coords[0].y - 14);
  }

  // X-axis date labels (highlight latest point in Astral Gold/Cyan)
  ctx.font = CHART_THEME.axisFont;
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  const labelIndices = new Set<number>([0, coords.length - 1]);
  if (coords.length >= 3) {
    labelIndices.add(Math.floor((coords.length - 1) / 2));
  }
  for (const idx of labelIndices) {
    const coord = coords[idx];
    if (coord) {
      ctx.fillStyle =
        idx === lastIndex
          ? descriptor.terminalColor
          : CHART_THEME.labelColor;
      ctx.fillText(coord.dateLabel, coord.x, plotBottom + 9);
    }
  }
}
