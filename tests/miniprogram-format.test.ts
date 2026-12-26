import { describe, expect, test } from "vitest";
import {
  formatArchiveDateMeta,
  formatCompactNumber,
  formatExactNumber,
  formatGainCount,
} from "../miniprogram/utils/format";
import {
  formatReadCountSummary,
  groupDisplayReadMarkersByTimeBucket,
  toDisplayReadMarker,
} from "../miniprogram/utils/read-history-view";
import {
  buildSparklineSvgDataUri,
  computeGainMeterPct,
} from "../miniprogram/utils/sparkline-svg";

describe("miniprogram number formatting", () => {
  test("formatCompactNumber formats counts with clean .0 stripping, integer k above 99.95k, and M above 999.5k", () => {
    expect(formatCompactNumber(0)).toBe("0");
    expect(formatCompactNumber(-5)).toBe("0");
    expect(formatCompactNumber(Number.NaN)).toBe("0");
    expect(formatCompactNumber(842)).toBe("842");
    expect(formatCompactNumber(1000)).toBe("1k");
    expect(formatCompactNumber(1200)).toBe("1.2k");
    expect(formatCompactNumber(20000)).toBe("20k");
    expect(formatCompactNumber(99940)).toBe("99.9k");
    expect(formatCompactNumber(99950)).toBe("100k");
    expect(formatCompactNumber(128500)).toBe("129k");
    expect(formatCompactNumber(999499)).toBe("999k");
    expect(formatCompactNumber(999500)).toBe("1M");
    expect(formatCompactNumber(1250000)).toBe("1.3M");
    expect(formatCompactNumber(2000000)).toBe("2M");
  });

  test("formatGainCount uses comma separators below 10,000 and compact notation at or above 10,000", () => {
    expect(formatGainCount(0)).toBe("0");
    expect(formatGainCount(95)).toBe("95");
    expect(formatGainCount(1280)).toBe("1,280");
    expect(formatGainCount(9999)).toBe("9,999");
    expect(formatGainCount(10000)).toBe("10k");
    expect(formatGainCount(12450)).toBe("12.5k");
  });

  test("formatExactNumber always preserves comma-separated exact integers", () => {
    expect(formatExactNumber(0)).toBe("0");
    expect(formatExactNumber(128500)).toBe("128,500");
  });
});

describe("formatArchiveDateMeta", () => {
  test("produces month grouping keys, weekday labels, and relative yesterday/day-before hints", () => {
    // 2026-12-25 is Friday (周五)
    expect(formatArchiveDateMeta("2026-12-24", "2026-12-25")).toEqual({
      monthKey: "2026-12",
      monthLabel: "2026 年 12 月",
      dayLabel: "12-24",
      subLabel: "昨天 · 周四",
    });

    expect(formatArchiveDateMeta("2026-12-23", "2026-12-25")).toEqual({
      monthKey: "2026-12",
      monthLabel: "2026 年 12 月",
      dayLabel: "12-23",
      subLabel: "前天 · 周三",
    });

    expect(formatArchiveDateMeta("2026-11-30", "2026-12-25")).toEqual({
      monthKey: "2026-11",
      monthLabel: "2026 年 11 月",
      dayLabel: "11-30",
      subLabel: "周一",
    });
  });
});

describe("board sparkline SVG and momentum meter", () => {
  test("buildSparklineSvgDataUri requires at least 3 valid points and returns CSS-safe theme-aware data URIs", () => {
    expect(buildSparklineSvgDataUri(undefined, "dark")).toBe("");
    expect(buildSparklineSvgDataUri([1200], "dark")).toBe("");
    expect(buildSparklineSvgDataUri([1200, 1450], "light")).toBe("");
    expect(buildSparklineSvgDataUri([1200, Number.NaN, 1500], "dark")).toBe("");

    const darkUri = buildSparklineSvgDataUri([1000, 1400, 2100, 2850], "dark");
    expect(darkUri.startsWith("data:image/svg+xml,")).toBe(true);
    // Must escape parens, quotes, hashes, semicolons, and whitespace so CSS url(...) & WXML style never break
    expect(darkUri).not.toMatch(/[\s"'#<>()!;]/);
    const decodedDark = decodeURIComponent(
      darkUri.slice("data:image/svg+xml,".length),
    );
    expect(decodedDark).toContain("#FFC145");
    expect(decodedDark).toContain('gradientUnits="userSpaceOnUse"');
    expect(decodedDark).toContain('stop-opacity="0.28"');
    expect(decodedDark).toContain("<path d=\"M4,20 ");
    expect(decodedDark).not.toContain("NaN");

    const lightUri = buildSparklineSvgDataUri([500, 500, 500], "light");
    expect(lightUri.startsWith("data:image/svg+xml,")).toBe(true);
    expect(lightUri).not.toMatch(/[\s"'#<>()!;]/);
    const decodedLight = decodeURIComponent(
      lightUri.slice("data:image/svg+xml,".length),
    );
    expect(decodedLight).toContain("#D97706");
    expect(decodedLight).toContain("#FDFDFC");
    expect(decodedLight).toContain("M4,12 L38,12 L72,12");
    expect(decodedLight).not.toContain("NaN");
  });

  test("computeGainMeterPct applies perceptual square-root scaling with a 12% visual floor", () => {
    expect(computeGainMeterPct(0, 1000)).toBe(0);
    expect(computeGainMeterPct(-5, 1000)).toBe(0);
    expect(computeGainMeterPct(500, 0)).toBe(0);
    expect(computeGainMeterPct(1000, 1000)).toBe(100);
    expect(computeGainMeterPct(250, 1000)).toBe(50);
    expect(computeGainMeterPct(1, 10000)).toBe(12);
  });
});

describe("read history view helpers", () => {
  test("formatReadCountSummary keeps masthead metric, card subtitle, and view-all CTA consistent for exact vs truncated counts", () => {
    expect(formatReadCountSummary(0, false)).toEqual({
      countText: "0",
      shortMetric: "0 条已读",
      cardSubtitle: "共 0 条已读记录",
      viewAllLabel: "查看全部已读记录（共 0 条）",
    });

    expect(formatReadCountSummary(42, false)).toEqual({
      countText: "42",
      shortMetric: "42 条已读",
      cardSubtitle: "共 42 条已读记录",
      viewAllLabel: "查看全部已读记录（共 42 条）",
    });

    expect(formatReadCountSummary(400, true)).toEqual({
      countText: "400+",
      shortMetric: "400+ 条已读",
      cardSubtitle: "最近 400+ 条已读记录",
      viewAllLabel: "查看全部已读记录（400+ 条）",
    });
  });

  test("toDisplayReadMarker merges backfilled metadata and builds highlighted segments for active keywords", () => {
    const backfilled = new Map([
      [
        "astral-sh__uv",
        {
          primaryLanguage: "Rust",
          summary: "极速 Python 包管理工具",
        },
      ],
    ]);

    const item = toDisplayReadMarker(
      {
        slug: "astral-sh/uv",
        lastReadAt: "2026-12-25T10:00:00.000Z",
      },
      backfilled,
      "uv python",
    );

    expect(item.owner).toBe("astral-sh");
    expect(item.name).toBe("uv");
    expect(item.primaryLanguage).toBe("Rust");
    expect(item.languageColor).toBeTruthy();
    expect(item.summary).toBe("极速 Python 包管理工具");
    expect(item.lastReadAtLabel).toBe("12-25 18:00");
    expect(item.nameSegments.some((seg) => seg.matched && seg.text === "uv")).toBe(
      true,
    );
    expect(
      item.summarySegments.some((seg) => seg.matched && seg.text === "Python"),
    ).toBe(true);
  });

  test("groupDisplayReadMarkersByTimeBucket groups items into UTC+8 buckets omitting empty groups", () => {
    const ref = new Date("2026-12-25T10:00:00.000Z"); // 2026-12-25 18:00 UTC+8
    const items = [
      toDisplayReadMarker({
        slug: "org/today-repo",
        lastReadAt: "2026-12-25T09:00:00.000Z",
      }),
      toDisplayReadMarker({
        slug: "org/within-week-repo",
        lastReadAt: "2026-12-20T09:00:00.000Z",
      }),
      toDisplayReadMarker({
        slug: "org/older-repo",
        lastReadAt: "2026-12-10T09:00:00.000Z",
      }),
    ];

    const groups = groupDisplayReadMarkersByTimeBucket(items, ref);
    expect(groups.map((group) => ({ bucket: group.bucket, count: group.count }))).toEqual([
      { bucket: "today", count: 1 },
      { bucket: "within7Days", count: 1 },
      { bucket: "olderThan7Days", count: 1 },
    ]);
    expect(groups[2]?.hint).toContain("恢复未读");
  });
});
