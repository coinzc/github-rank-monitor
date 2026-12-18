import type {
  ProjectedTrajectoryPoint,
  TrajectoryChartSeries,
} from "@github-rank-monitor/shared";
import { formatCompactNumber, formatGainCount } from "./format";

export type TrajectoryChartMetric = "stars" | "rank";

interface MetricDescriptor {
  readonly color: string;
  isFlat(series: TrajectoryChartSeries): boolean;
  axisLabels(series: TrajectoryChartSeries): { top: string; bottom: string };
  yRatio(point: ProjectedTrajectoryPoint): number;
  pointLabel(point: ProjectedTrajectoryPoint): string;
}

const METRIC_DESCRIPTORS: Readonly<
  Record<TrajectoryChartMetric, MetricDescriptor>
> = {
  stars: {
    color: "#0969da",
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
    color: "#1a7f37",
    isFlat: (series) => series.bestRank === series.worstRank,
    axisLabels: (series) => ({
      top: `#${series.bestRank}`,
      bottom: `#${series.worstRank}`,
    }),
    yRatio: (point) => point.rankYRatio,
    pointLabel: (point) => `#${point.bestRank}`,
  },
};

interface Canvas2DNode {
  width: number;
  height: number;
  getContext(type: "2d"): WechatMiniprogram.CanvasContext & {
    clearRect(x: number, y: number, w: number, h: number): void;
    beginPath(): void;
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
    strokeStyle: string;
    fillStyle: string;
    lineWidth: number;
    font: string;
    textAlign: string;
    textBaseline: string;
  };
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
  const paddingRight = 18;
  const paddingTop = 20;
  const paddingBottom = 28;
  const plotWidth = Math.max(width - paddingLeft - paddingRight, 1);
  const plotHeight = Math.max(height - paddingTop - paddingBottom, 1);

  ctx.strokeStyle = "#e6ebf1";
  ctx.lineWidth = 1;
  for (const ratio of [0, 0.5, 1]) {
    const y = paddingTop + ratio * plotHeight;
    ctx.beginPath();
    ctx.moveTo(paddingLeft, y);
    ctx.lineTo(width - paddingRight, y);
    ctx.stroke();
  }

  ctx.fillStyle = "#818b98";
  ctx.font = "11px sans-serif";
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";

  const labels = descriptor.axisLabels(series);
  if (descriptor.isFlat(series)) {
    ctx.fillText(labels.top, paddingLeft - 8, paddingTop + plotHeight * 0.5);
  } else {
    ctx.fillText(labels.top, paddingLeft - 8, paddingTop);
    ctx.fillText(labels.bottom, paddingLeft - 8, paddingTop + plotHeight);
  }

  const coords = series.points.map((point) => ({
    x: paddingLeft + point.xRatio * plotWidth,
    y: paddingTop + descriptor.yRatio(point) * plotHeight,
    dateLabel: point.dateLabel,
    valueLabel: descriptor.pointLabel(point),
  }));

  if (coords.length > 1) {
    ctx.strokeStyle = descriptor.color;
    ctx.lineWidth = 2;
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

  for (const coord of coords) {
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.arc(coord.x, coord.y, 4.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = descriptor.color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(coord.x, coord.y, 3.5, 0, Math.PI * 2);
    ctx.stroke();
  }

  if (coords.length === 1 && coords[0]) {
    ctx.fillStyle = descriptor.color;
    ctx.font = "12px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "bottom";
    ctx.fillText(coords[0].valueLabel, coords[0].x, coords[0].y - 10);
  }

  ctx.fillStyle = "#818b98";
  ctx.font = "11px sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  const labelIndices = new Set<number>([0, coords.length - 1]);
  if (coords.length >= 3) {
    labelIndices.add(Math.floor((coords.length - 1) / 2));
  }
  for (const idx of labelIndices) {
    const coord = coords[idx];
    if (coord) {
      ctx.fillText(coord.dateLabel, coord.x, paddingTop + plotHeight + 8);
    }
  }
}
