import type {
  ProjectedTrajectoryPoint,
  TrajectoryChartSeries,
} from "@github-rank-monitor/shared";
import { formatCompactNumber, formatGainCount } from "./format";

export type TrajectoryChartMetric = "stars" | "rank";

const CHART_THEME = {
  gridColor: "#DCE2EA",
  labelColor: "#687384",
  haloColor: "#FFFFFF",
  starMarkerColor: "#E89A1C",
  starsLineColor: "#E89A1C",
  starsFillTop: "rgba(232, 154, 28, 0.22)",
  starsFillBottom: "rgba(232, 154, 28, 0.0)",
  rankLineColor: "#1A5CFF",
  axisFont:
    '600 11px "DIN Alternate", "Bahnschrift", "Segoe UI", "Roboto", sans-serif',
  calloutFont:
    '700 12px "DIN Alternate", "Bahnschrift", "Segoe UI", "Roboto", sans-serif',
} as const;

interface MetricDescriptor {
  readonly color: string;
  readonly showAreaFill: boolean;
  isFlat(series: TrajectoryChartSeries): boolean;
  axisLabels(series: TrajectoryChartSeries): { top: string; bottom: string };
  yRatio(point: ProjectedTrajectoryPoint): number;
  pointLabel(point: ProjectedTrajectoryPoint): string;
}

const METRIC_DESCRIPTORS: Readonly<
  Record<TrajectoryChartMetric, MetricDescriptor>
> = {
  stars: {
    color: CHART_THEME.starsLineColor,
    showAreaFill: true,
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
    color: CHART_THEME.rankLineColor,
    showAreaFill: false,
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
  strokeStyle: string;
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
  const paddingRight = 20;
  const paddingTop = 22;
  const paddingBottom = 28;
  const plotWidth = Math.max(width - paddingLeft - paddingRight, 1);
  const plotHeight = Math.max(height - paddingTop - paddingBottom, 1);
  const plotBottom = paddingTop + plotHeight;

  // Dashed horizontal reference lines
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

  // Optional amber gradient fill under Star trajectory
  if (descriptor.showAreaFill && coords.length > 1) {
    const first = coords[0]!;
    const last = coords[coords.length - 1]!;
    const gradient = ctx.createLinearGradient(0, paddingTop, 0, plotBottom);
    gradient.addColorStop(0, CHART_THEME.starsFillTop);
    gradient.addColorStop(1, CHART_THEME.starsFillBottom);

    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.moveTo(first.x, plotBottom);
    for (const coord of coords) {
      ctx.lineTo(coord.x, coord.y);
    }
    ctx.lineTo(last.x, plotBottom);
    ctx.closePath();
    ctx.fill();
  }

  // Trajectory polyline
  if (coords.length > 1) {
    ctx.strokeStyle = descriptor.color;
    ctx.lineWidth = 2.2;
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

  // Intermediate data points + terminal four-point amber star
  const lastIndex = coords.length - 1;
  coords.forEach((coord, index) => {
    if (index === lastIndex) {
      traceFourPointStarPath(ctx, coord.x, coord.y, 8);
      ctx.strokeStyle = CHART_THEME.haloColor;
      ctx.lineWidth = 2.5;
      ctx.lineJoin = "round";
      ctx.stroke();
      ctx.fillStyle = CHART_THEME.starMarkerColor;
      ctx.fill();
    } else {
      ctx.fillStyle = CHART_THEME.haloColor;
      ctx.beginPath();
      ctx.arc(coord.x, coord.y, 4.2, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = descriptor.color;
      ctx.beginPath();
      ctx.arc(coord.x, coord.y, 2.8, 0, Math.PI * 2);
      ctx.fill();
    }
  });

  if (coords.length === 1 && coords[0]) {
    ctx.fillStyle = descriptor.color;
    ctx.font = CHART_THEME.calloutFont;
    ctx.textAlign = "center";
    ctx.textBaseline = "bottom";
    ctx.fillText(coords[0].valueLabel, coords[0].x, coords[0].y - 12);
  }

  // X-axis date labels
  ctx.fillStyle = CHART_THEME.labelColor;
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
      ctx.fillText(coord.dateLabel, coord.x, plotBottom + 8);
    }
  }
}
