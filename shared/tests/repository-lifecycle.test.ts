import { describe, expect, test } from "vitest";
import {
  NEWBORN_REPOSITORY_MAX_AGE_DAYS,
  computeRepositoryAgeDays,
  isNewbornRepository,
  normalizeIsoTimestamp,
  sanitizeHomepageUrl,
} from "../src/index";

describe("Repository lifecycle metadata helpers", () => {
  test("computes integer age in days relative to a reference timestamp, clamping sub-24h Repositories to 1 day", () => {
    const referenceTime = new Date("2026-12-18T17:00:00.000Z"); // 2026-12-19 01:00 UTC+8

    expect(
      computeRepositoryAgeDays("2026-12-18T17:00:00.000Z", referenceTime),
    ).toBe(1);
    expect(
      computeRepositoryAgeDays("2026-12-18T15:00:00.000Z", referenceTime),
    ).toBe(1);
    expect(
      computeRepositoryAgeDays("2026-12-17T17:01:00.000Z", referenceTime),
    ).toBe(1);
    expect(
      computeRepositoryAgeDays("2026-12-17T17:00:00.000Z", referenceTime),
    ).toBe(1);
    expect(
      computeRepositoryAgeDays("2026-12-16T17:00:00.000Z", referenceTime),
    ).toBe(2);
    expect(
      computeRepositoryAgeDays("2026-11-18T05:00:00.000Z", referenceTime),
    ).toBe(30);
    expect(
      computeRepositoryAgeDays(
        "2026-11-17T17:00:00.000Z",
        "2026-12-18T17:00:00.000Z",
      ),
    ).toBe(31);
  });

  test("returns null for missing, blank, invalid, or future-skewed timestamps", () => {
    const referenceTime = new Date("2026-12-18T12:00:00.000Z");

    expect(computeRepositoryAgeDays(undefined, referenceTime)).toBeNull();
    expect(computeRepositoryAgeDays(null, referenceTime)).toBeNull();
    expect(computeRepositoryAgeDays("", referenceTime)).toBeNull();
    expect(computeRepositoryAgeDays("   ", referenceTime)).toBeNull();
    expect(computeRepositoryAgeDays("not-a-date", referenceTime)).toBeNull();
    expect(
      computeRepositoryAgeDays("2026-12-18T12:00:01.000Z", referenceTime),
    ).toBeNull();
    expect(
      computeRepositoryAgeDays("2026-12-18T00:00:00.000Z", "invalid-ref"),
    ).toBeNull();

    expect(normalizeIsoTimestamp("  2026-12-18T12:00:00Z  ")).toBe(
      "2026-12-18T12:00:00Z",
    );
    expect(normalizeIsoTimestamp("")).toBeNull();
    expect(normalizeIsoTimestamp("not-a-date")).toBeNull();
  });

  test("identifies newborn Repositories within the 30-day threshold and excludes older or invalid timestamps", () => {
    const referenceTime = new Date("2026-12-18T12:00:00.000Z");

    expect(NEWBORN_REPOSITORY_MAX_AGE_DAYS).toBe(30);
    expect(
      isNewbornRepository("2026-12-18T11:30:00.000Z", referenceTime),
    ).toBe(true);
    expect(
      isNewbornRepository("2026-11-18T12:00:00.000Z", referenceTime),
    ).toBe(true);
    expect(
      isNewbornRepository("2026-11-17T12:00:00.000Z", referenceTime),
    ).toBe(false);
    expect(isNewbornRepository(null, referenceTime)).toBe(false);
    expect(isNewbornRepository(undefined, referenceTime)).toBe(false);
    expect(
      isNewbornRepository("2026-12-19T00:00:00.000Z", referenceTime),
    ).toBe(false);
  });

  test("sanitizes optional HTTP/HTTPS homepage URLs and rejects unsafe or malformed authorities", () => {
    expect(sanitizeHomepageUrl("  https://nextjs.org  ")).toBe(
      "https://nextjs.org",
    );
    expect(sanitizeHomepageUrl("http://example.com:8080/docs?v=1#top")).toBe(
      "http://example.com:8080/docs?v=1#top",
    );
    expect(sanitizeHomepageUrl("HTTPS://docs.astral.sh/ruff/")).toBe(
      "HTTPS://docs.astral.sh/ruff/",
    );
    expect(sanitizeHomepageUrl("http://[::1]:3000/status")).toBe(
      "http://[::1]:3000/status",
    );

    expect(sanitizeHomepageUrl("")).toBeNull();
    expect(sanitizeHomepageUrl("   ")).toBeNull();
    expect(sanitizeHomepageUrl(null)).toBeNull();
    expect(sanitizeHomepageUrl(undefined)).toBeNull();
    expect(sanitizeHomepageUrl("nextjs.org")).toBeNull();
    expect(sanitizeHomepageUrl("javascript:alert(1)")).toBeNull();
    expect(sanitizeHomepageUrl("ftp://files.example.com")).toBeNull();
    expect(sanitizeHomepageUrl("https://")).toBeNull();
    expect(sanitizeHomepageUrl("https://example.com/with space")).toBeNull();
    expect(sanitizeHomepageUrl("https://user:pass@example.com")).toBeNull();
    expect(sanitizeHomepageUrl("https://http://example.com")).toBeNull();
    expect(sanitizeHomepageUrl("https://example.com:")).toBeNull();
    expect(sanitizeHomepageUrl("https://example.com:abc")).toBeNull();
    expect(sanitizeHomepageUrl("https://example.com:99999")).toBeNull();
    expect(sanitizeHomepageUrl("https://example.com:0")).toBeNull();
    expect(sanitizeHomepageUrl("https://foo\\bar")).toBeNull();
    expect(sanitizeHomepageUrl("https://foo<bar>")).toBeNull();
  });
});
