# 05: Zero-UGC Preset Tactical Shelves, Watchlist Sorting & Compliance Sign-Off

**What to build:** Enable Readers to classify Bookmarks into four built-in, zero-UGC preset Tactical Shelves (`⚡ 待试用`, `🛠 主力在用`, `📖 研读源码`, `✦ 持续观察`), filter and sort their Watchlist by shelf, star gain since bookmark, recency, or total stars, reclassify Bookmarks via a frosted 2×2 tap-only bottom action sheet (and a quick shelf chip on Repository Detail), and complete full-repo compliance, bundle budget, and glossary sign-off.

**Blocked by:** 04: Watchlist Portfolio Delta Telemetry & Legacy Baseline Compatibility

**Status:** done

- [x] Parent spec: `.scratch/board-telemetry-and-watchlist/spec.md`.
- [x] Shared Bookmark logic introduces the closed four-value enum `BookmarkShelf` (`"watch" | "try" | "in-use" | "study"`, defaulting to `"watch"` for new and legacy Bookmarks) and `BookmarkSortMode` (`"recent" | "delta" | "stars"`), alongside pure helpers for shelf counts in `BookmarkPortfolioSummary`, combined shelf + local keyword filtering, and deterministic three-way Bookmark sorting (decision shape validated in the interactive prototype).
- [x] The Bookmarks service adds single-document `_openid`-scoped `updateBookmarkShelf(slug, shelf)` persistence using `.doc(id).update({ data: { shelf } })` with optimistic local cache updates and rollback on error, strictly preserving `initialStars` and `bookmarkedAt` with zero new collections or indexes.
- [x] The Bookmarks tab adds horizontal preset shelf filter pills with live counts (`全部` + four shelves) that compose seamlessly with local keyword search, a three-way sort switcher (`按涨幅` / `按时间` / `总星标`), per-card shelf chips, and a frosted 2×2 tap-only Tactical Shelf bottom action sheet with zero free-text inputs or `<textarea>` elements.
- [x] When a Repository is bookmarked, the Repository Detail page displays its active Tactical Shelf chip and lets the Reader switch shelves in place without navigating back to the Bookmarks tab.
- [x] Full-repo automated verification passes cleanly (`pnpm typecheck`, `pnpm test`, and `pnpm audit:launch` confirming ADR-0001 zero-UGC/zero-`<web-view>`/zero-overt-AI compliance, unchanged 6-collection CloudBase manifests, and active main package size safely under 2 MB), and `GLOSSARY.md` is updated if needed for any newly adopted domain terms.
