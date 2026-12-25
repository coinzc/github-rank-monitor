# 06: Protected Bookmarks, Concrete Active Rank Badges & Guided Empty State

**What to build:** Make the Bookmarks tab welcoming for first-time Readers, informative for active trackers, and safe against accidental deletion by introducing plain-language copy, a guided empty state with a Board CTA, concrete active Board rank badges derived from cycle-verified placements, and a 5-second deferred-delete Undo snackbar that preserves `initialStars` baselines on accidental removal.

**Blocked by:** 01: Dual Light/Dark Theme, Monochrome Icons, Typography Floor & Plain-Language System; 02: Pipeline Health Signals, Active Board Placements & Bounded Off-Board Bookmark Refresh

**Status:** done

- [x] Parent spec: `.scratch/first-time-ux-and-fullstack-polish/spec.md`.
- [x] Shared `EnrichedBookmark` exposes `topPlacementLabel` derived from cycle-verified `Repository.activePlacements` compared against `latestCycleCapturedAt` (e.g., `"日榜 #04"` or `"Python 周榜 #02"`, or empty string when not actively ranked in the latest cycle).
- [x] All Bookmarks page labels adopt plain-language copy ("我的收藏", "已收藏仓库", "当前在榜", "累计见证涨星", "收藏于 MM-DD") with monochrome vector shelf icons and dual Light/Dark theme parity.
- [x] When `totalCount === 0`, the empty state displays a three-point value preview (witnessed star growth tracking, automatic daily off-board star refreshes, and four-bucket follow-up grouping) alongside a primary "去逛逛今日榜单" button that switches directly to the Board tab.
- [x] Actively ranked Bookmark cards display their concrete `topPlacementLabel` (`● 日榜 #04`) instead of a vague "● 在榜" indicator.
- [x] Card removal and shelf controls have enlarged, well-separated touch targets; tapping "移除" hides the Bookmark immediately into a local 5-second `pendingRemoval` state with a bottom Undo snackbar ("已移除 owner/name · [撤销]"). Tapping "撤销" restores the Bookmark with zero loss of `initialStars` or `bookmarkedAt`; CloudBase deletion commits only after the 5-second timer expires or on page hide/unload.
- [x] Automated Vitest coverage on the shared Bookmarks seam verifies `topPlacementLabel` freshness and formatting alongside `pnpm build:shared`, shared npm sync, `pnpm typecheck`, `pnpm test`, and `pnpm audit:launch`.
