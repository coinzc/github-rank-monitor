import { describe, expect, test } from "vitest";
import { buildSignalSpectrum } from "../miniprogram/utils/signal-spectrum";

describe("buildSignalSpectrum", () => {
  test("lights zero bars when gain or board maximum is zero", () => {
    const bars = buildSignalSpectrum(0, 1000, 10);
    expect(bars).toHaveLength(10);
    expect(bars.every((bar) => !bar.lit && !bar.isPeak)).toBe(true);
    expect(bars[0]?.heightPct).toBe(28);
    expect(bars[9]?.heightPct).toBe(100);
  });

  test("lights all bars and marks the rightmost bar as peak for the board leader", () => {
    const bars = buildSignalSpectrum(1369, 1369, 12);
    expect(bars).toHaveLength(12);
    expect(bars.every((bar) => bar.lit)).toBe(true);
    expect(bars.filter((bar) => bar.isPeak)).toHaveLength(1);
    expect(bars[11]?.isPeak).toBe(true);
    expect(bars[0]?.color).toBe("#3B8BFF");
    expect(bars[11]?.color).toBe("#FFD97D");
  });

  test("scales mid-tier and small positive gains with strictly ascending bar heights", () => {
    const midBars = buildSignalSpectrum(327, 1369, 8);
    const smallBars = buildSignalSpectrum(57, 1369, 10);

    const midLit = midBars.filter((bar) => bar.lit).length;
    const smallLit = smallBars.filter((bar) => bar.lit).length;

    expect(midLit).toBeGreaterThan(2);
    expect(midLit).toBeLessThan(8);
    expect(smallLit).toBeGreaterThanOrEqual(1);
    expect(smallLit).toBeLessThan(midLit);

    for (let i = 1; i < midBars.length; i += 1) {
      expect(midBars[i]!.heightPct).toBeGreaterThan(midBars[i - 1]!.heightPct);
    }
  });
});
