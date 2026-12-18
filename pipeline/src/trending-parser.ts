import * as cheerio from "cheerio";
import { normalizeRepositorySlug } from "@github-rank-monitor/shared";

export interface ParsedTrendingEntry {
  readonly rank: number;
  readonly slug: string;
  readonly owner: string;
  readonly name: string;
  readonly description: string | null;
  readonly primaryLanguage: string | null;
  readonly totalStars: number;
  readonly forks: number;
  readonly starsGained: number;
}

function parseCompactCount(raw: string): number {
  const cleaned = raw.trim().toLowerCase().replace(/,/g, "");
  const match = cleaned.match(/(\d+(?:\.\d+)?)([km])?/);
  if (!match) {
    return 0;
  }

  const value = Number.parseFloat(match[1] ?? "0");
  if (Number.isNaN(value)) {
    return 0;
  }

  const suffix = match[2];
  if (suffix === "k") {
    return Math.round(value * 1_000);
  }
  if (suffix === "m") {
    return Math.round(value * 1_000_000);
  }
  return Math.round(value);
}

function normalizeText(raw: string): string | null {
  const collapsed = raw.replace(/\s+/g, " ").trim();
  return collapsed.length > 0 ? collapsed : null;
}

export function parseTrendingHtml(html: string): ParsedTrendingEntry[] {
  const $ = cheerio.load(html);
  const entries: ParsedTrendingEntry[] = [];

  $("article.Box-row").each((_index, element) => {
    const row = $(element);
    const href = row.find("h2 a").first().attr("href")?.trim();
    if (!href) {
      return;
    }

    const segments = href
      .split("/")
      .map((part) => part.trim())
      .filter((part) => part.length > 0);
    const owner = segments[0];
    const name = segments[1];
    if (!owner || !name) {
      return;
    }

    const description = normalizeText(row.find("p").first().text());
    const primaryLanguage = normalizeText(
      row.find('[itemprop="programmingLanguage"]').first().text(),
    );

    const totalStarsText = row.find('a[href$="/stargazers"]').first().text();
    const forksText = row.find('a[href$="/forks"]').first().text();
    const starsGainedText = row.find("span.float-sm-right").first().text();

    entries.push({
      rank: entries.length + 1,
      slug: normalizeRepositorySlug(owner, name),
      owner,
      name,
      description,
      primaryLanguage,
      totalStars: parseCompactCount(totalStarsText),
      forks: parseCompactCount(forksText),
      starsGained: parseCompactCount(starsGainedText),
    });
  });

  return entries;
}
