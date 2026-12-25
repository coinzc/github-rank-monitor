# 02: Pipeline Health Signals, Active Board Placements & Bounded Off-Board Bookmark Refresh

**What to build:** Enrich the scheduled collection pipeline and shared Repository domain contract so every synced Repository captures zero-extra-cost GitHub health signals (`openIssues`, `isArchived`) and cycle-verified active Board placements (`activePlacements`, `activePlacementsCapturedAt`), and so off-board Bookmarked Repositories continue receiving bounded periodic star and health refreshes after leaving trending Boards without polluting their 30-day Trajectory.

**Blocked by:** None (can start immediately)

**Status:** done

- [x] Parent spec: `.scratch/first-time-ux-and-fullstack-polish/spec.md`.
- [x] The shared `Repository` domain contract defines backward-compatible optional fields `openIssues`, `isArchived`, `activePlacements` (ordered list of `ActiveBoardPlacement` with `boardKey`, `period`, `languageScope`, and `rank`), and `activePlacementsCapturedAt`, plus freshness helpers that validate active placements against the latest sync cycle watermark.
- [x] The GitHub metadata port and HTTP adapter extract `open_issues_count` and `archived` directly from the existing GitHub REST Repository metadata response with zero additional HTTP requests during Board collection.
- [x] `runSyncCycle` aggregates every synced Board placement per Repository across the cycle, sorts placements deterministically (`daily` → `weekly` → `monthly`, `all` before single-language scopes, then `rank` ascending), and persists `activePlacements` and `activePlacementsCapturedAt` onto each ranked Repository document.
- [x] The `RankingStore` port and CloudBase Admin SDK adapter implement `listDistinctBookmarkedSlugs()` by scanning and deduplicating `slug` values across `reader_bookmarks` (with zero CloudBase cloud functions and zero new collections, upholding ADR-0002 and ADR-0004).
- [x] After all Boards finish syncing, `runSyncCycle` executes a bounded `refreshOffBoardBookmarkedRepositories` pass that excludes Repositories already refreshed on-board in the current cycle, orders remaining off-board bookmarked Repositories by stalest `updatedAt` ascending, refreshes up to `maxBookmarkRefreshesPerCycle` (default `150`) via GitHub metadata, updates `totalStars`, `forks`, `openIssues`, `isArchived`, `pushedAt`, and `updatedAt`, clears stale `activePlacements: []`, tolerates individual fetch failures gracefully, and leaves `Trajectory` completely unmodified.
- [x] Automated Vitest coverage on the `runSyncCycle` seam and shared domain seam verifies all new fields, placement sorting, quota clamping, staleness ordering, failure isolation, and untouched Trajectory invariants alongside `pnpm build:shared`, `pnpm typecheck`, `pnpm test`, and `pnpm audit:launch`.
