# 04: Watchlist Portfolio Delta Telemetry & Legacy Baseline Compatibility

**What to build:** Turn the passive Bookmarks list into a rewarding Watchlist Portfolio by preserving each Bookmark's baseline star count (`initialStars`) at bookmark time (with zero-migration fallback to stored `totalStars` on legacy Bookmarks), displaying a three-cell Portfolio Telemetry Deck at the top of the Bookmarks tab (`已锁定星标`, `今日在榜`, `累计见证涨星`), highlighting star gains since bookmark time on each card, and honestly labeling the last observed ranked date for unranked Repositories.

**Blocked by:** None (can start immediately)

**Status:** done

- [x] Parent spec: `.scratch/board-telemetry-and-watchlist/spec.md`.
- [x] Shared Bookmark types and enrichment extend `Bookmark` and `EnrichedBookmark` with backward-compatible portfolio delta fields (decision shape validated in the interactive prototype):
  ```ts
  export interface Bookmark {
    // existing fields preserved verbatim
    readonly initialStars?: number;
  }

  export interface EnrichedBookmark extends Bookmark {
    readonly isCurrentlyRanked: boolean;
    readonly initialStars: number;
    readonly starsDeltaSinceBookmark: number;
    readonly starsGrowthPct: number | null;
    readonly latestRankedAt: string | null;
  }
  ```
- [x] Newly created Bookmarks capture `initialStars = repository.totalStars`; legacy Bookmark documents lacking `initialStars` automatically treat their saved `bookmark.totalStars` as `initialStars` during enrichment without requiring database backfill.
- [x] `mergeBookmarksWithRepositories` computes `starsDeltaSinceBookmark = Math.max(0, latestStars - baselineStars)` (clamping minor unstar dips to zero), calculates `starsGrowthPct` when `baselineStars > 0`, propagates `latestRankedAt` from the merged `Repository`, and summarizes portfolio totals (`totalCount`, `rankedCount`, `totalWitnessedStarsDelta`).
- [x] Re-bookmarking a previously removed Repository starts a fresh baseline (`initialStars` and `bookmarkedAt`), while Bookmarks service caching preserves `initialStars` across hydration and optimistic overlays with zero extra CloudBase reads or schema/index changes.
- [x] The Bookmarks tab renders the three-cell recessed Portfolio Telemetry Deck in the masthead, displays clear gold growth badges (`自收藏 ▲ +X (+Y%)`) on cards with positive delta, and displays an honest `截至最近上榜 MM-DD` freshness label on unranked Bookmarks.
- [x] Automated Vitest tests in the shared Bookmarks seam verify new vs. legacy `initialStars` handling, negative-delta clamping, growth percentage formatting edge cases, and portfolio summary totals, passing alongside `pnpm typecheck` and `pnpm audit:launch`.
