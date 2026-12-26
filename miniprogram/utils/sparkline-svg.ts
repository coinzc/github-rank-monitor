export type SparklineTheme = "light" | "dark";

export const MIN_SPARKLINE_POINTS = 3;

const SVG_WIDTH = 76;
const SVG_HEIGHT = 24;
const PAD_X = 4;
const PAD_Y = 4;
const AREA_BOTTOM_Y = SVG_HEIGHT - 1;

interface SparklinePalette {
  readonly strokeStart: string;
  readonly strokeEnd: string;
  readonly areaTopColor: string;
  readonly areaTopOpacity: string;
  readonly areaBottomColor: string;
  readonly dotFill: string;
  readonly dotHalo: string;
}

const SPARKLINE_PALETTES: Readonly<Record<SparklineTheme, SparklinePalette>> = {
  dark: {
    strokeStart: "#3B8BFF",
    strokeEnd: "#FFC145",
    areaTopColor: "#FFC145",
    areaTopOpacity: "0.28",
    areaBottomColor: "#3B8BFF",
    dotFill: "#FFC145",
    dotHalo: "#0C1322",
  },
  light: {
    strokeStart: "#1D5BD6",
    strokeEnd: "#D97706",
    areaTopColor: "#D97706",
    areaTopOpacity: "0.22",
    areaBottomColor: "#1D5BD6",
    dotFill: "#D97706",
    dotHalo: "#FDFDFC",
  },
};

function encodeCssSafeSvg(svg: string): string {
  // encodeURIComponent leaves ! ' ( ) * unescaped; raw parens break CSS url(...)
  return encodeURIComponent(svg).replace(
    /[!'()*]/g,
    (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

export function computeGainMeterPct(
  starsGained: number,
  maxBoardStarsGained: number,
): number {
  if (
    !Number.isFinite(starsGained) ||
    !Number.isFinite(maxBoardStarsGained) ||
    starsGained <= 0 ||
    maxBoardStarsGained <= 0
  ) {
    return 0;
  }
  const ratio = Math.min(1, starsGained / maxBoardStarsGained);
  const scaled = Math.round(Math.sqrt(ratio) * 100);
  return Math.max(12, Math.min(100, scaled));
}

export function buildSparklineSvgDataUri(
  rawPoints: readonly number[] | undefined,
  theme: SparklineTheme = "dark",
): string {
  if (!Array.isArray(rawPoints)) {
    return "";
  }
  const points = rawPoints.filter(
    (value): value is number =>
      typeof value === "number" && Number.isFinite(value) && value >= 0,
  );
  if (points.length < MIN_SPARKLINE_POINTS) {
    return "";
  }

  let min = points[0]!;
  let max = points[0]!;
  for (const value of points) {
    if (value < min) min = value;
    if (value > max) max = value;
  }
  const span = max - min;
  const plotWidth = SVG_WIDTH - PAD_X * 2;
  const plotHeight = SVG_HEIGHT - PAD_Y * 2;
  const count = points.length;

  const coords = points.map((value, index) => {
    const x = PAD_X + (index / (count - 1)) * plotWidth;
    const y =
      span === 0
        ? PAD_Y + plotHeight * 0.5
        : PAD_Y + (1 - (value - min) / span) * plotHeight;
    return {
      x: Number(x.toFixed(1)),
      y: Number(y.toFixed(1)),
    };
  });

  const first = coords[0]!;
  const last = coords[coords.length - 1]!;
  const linePath = coords
    .map((point, index) => `${index === 0 ? "M" : "L"}${point.x},${point.y}`)
    .join(" ");
  const areaPath = `${linePath} L${last.x},${AREA_BOTTOM_Y} L${first.x},${AREA_BOTTOM_Y} Z`;

  const palette = SPARKLINE_PALETTES[theme === "light" ? "light" : "dark"];
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${SVG_WIDTH}" height="${SVG_HEIGHT}" viewBox="0 0 ${SVG_WIDTH} ${SVG_HEIGHT}" preserveAspectRatio="none">` +
    `<defs>` +
    `<linearGradient id="s" gradientUnits="userSpaceOnUse" x1="${PAD_X}" y1="0" x2="${SVG_WIDTH - PAD_X}" y2="0">` +
    `<stop offset="0%" stop-color="${palette.strokeStart}"/>` +
    `<stop offset="100%" stop-color="${palette.strokeEnd}"/>` +
    `</linearGradient>` +
    `<linearGradient id="a" gradientUnits="userSpaceOnUse" x1="0" y1="${PAD_Y}" x2="0" y2="${AREA_BOTTOM_Y}">` +
    `<stop offset="0%" stop-color="${palette.areaTopColor}" stop-opacity="${palette.areaTopOpacity}"/>` +
    `<stop offset="100%" stop-color="${palette.areaBottomColor}" stop-opacity="0"/>` +
    `</linearGradient>` +
    `</defs>` +
    `<path d="${areaPath}" fill="url(#a)"/>` +
    `<path d="${linePath}" fill="none" stroke="url(#s)" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/>` +
    `<circle cx="${last.x}" cy="${last.y}" r="2.7" fill="${palette.dotFill}" stroke="${palette.dotHalo}" stroke-width="1.2"/>` +
    `</svg>`;

  return `data:image/svg+xml,${encodeCssSafeSvg(svg)}`;
}
