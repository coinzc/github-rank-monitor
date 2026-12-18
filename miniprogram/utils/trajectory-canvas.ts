import type { TrajectoryChartSeries } from "@github-rank-monitor/shared";
import { formatCompactNumber } from "./format";

export type TrajectoryChartMetric = "stars" | "rank";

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

  const paddingLeft = 48;
  const paddingRight = 18;
  const paddingTop = 20;
  const paddingBottom = 28;
  const plotWidth = Math.max(width - paddingLeft - paddingRight, 1);
  const plotHeight = Math.max(height - paddingTop - paddingBottom, 1);

  // Subtle horizontal guide lines
  ctx.strokeStyle = "#e6ebf1";
  ctx.lineWidth = 1;
  for (const ratio of [0, 0.5, 1]) {
    const y = paddingTop + ratio * plotHeight;
    ctx.beginPath();
    ctx.moveTo(paddingLeft, y);
    ctx.lineTo(width - paddingRight, y);
    ctx.stroke();
  }

  // Y-axis top & bottom labels
  ctx.fillStyle = "#818b98";
  ctx.font = "11px sans-serif";
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";

  const topLabel =
    metric === "stars"
      ? formatCompactNumber(series.maxStars)
      : `#${series.bestRank}`;
  const bottomLabel =
    metric === "stars"
      ? formatCompactNumber(series.minStars)
      : `#${series.worstRank}`;

  ctx.fillText(topLabel, paddingLeft - 8, paddingTop);
  if (bottomLabel !== topLabel) {
    ctx.fillText(bottomLabel, paddingLeft - 8, paddingTop + plotHeight);
  }

  const coords = series.points.map((point) => {
    const yRatio = metric === "stars" ? point.starsYRatio : point.rankYRatio;
    return {
      x: paddingLeft + point.xRatio * plotWidth,
      y: paddingTop + yRatio * plotHeight,
      dateLabel: point.dateLabel,
      valueLabel:
        metric === "stars"
          ? formatCompactNumber(point.totalStars)
          : `#${point.bestRank}`,
    };
  });

  const strokeColor = metric === "stars" ? "#0969da" : "#1a7f37";

  if (coords.length > 1) {
    ctx.strokeStyle = strokeColor;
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

  // Data point markers
  for (const coord of coords) {
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.arc(coord.x, coord.y, 4.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(coord.x, coord.y, 3.5, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Single-point value callout so 1-day histories read clearly
  if (coords.length === 1 && coords[0]) {
    ctx.fillStyle = strokeColor;
    ctx.font = "12px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "bottom";
    ctx.fillText(coords[0].valueLabel, coords[0].x, coords[0].y - 10);
  }

  // X-axis date labels (first, middle if >= 3, last)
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
