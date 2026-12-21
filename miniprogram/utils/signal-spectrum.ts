export interface SignalSpectrumBar {
  readonly heightPct: number;
  readonly lit: boolean;
  readonly color: string;
  readonly isPeak: boolean;
}

function resolveSpectrumColor(positionRatio: number): string {
  if (positionRatio < 0.36) {
    return "#3B8BFF";
  }
  if (positionRatio < 0.66) {
    return "#5EC4FF";
  }
  if (positionRatio < 0.88) {
    return "#FFC145";
  }
  return "#FFD97D";
}

export function buildSignalSpectrum(
  starsGained: number,
  maxStarsGained: number,
  barCount: number,
): SignalSpectrumBar[] {
  const safeCount = Math.max(1, Math.floor(barCount));
  const normalized =
    maxStarsGained > 0 && starsGained > 0
      ? Math.min(1, Math.sqrt(starsGained / maxStarsGained))
      : 0;
  const litCount =
    normalized > 0
      ? Math.max(1, Math.min(safeCount, Math.round(normalized * safeCount)))
      : 0;

  const bars: SignalSpectrumBar[] = [];
  for (let i = 0; i < safeCount; i += 1) {
    const ratio = safeCount > 1 ? i / (safeCount - 1) : 1;
    // Ascending astronomical magnitude curve: 28% -> 100%
    const heightPct = Math.round(28 + Math.pow(ratio, 1.15) * 72);
    const lit = i < litCount;
    bars.push({
      heightPct,
      lit,
      color: resolveSpectrumColor(ratio),
      isPeak: lit && i === litCount - 1,
    });
  }

  return bars;
}
