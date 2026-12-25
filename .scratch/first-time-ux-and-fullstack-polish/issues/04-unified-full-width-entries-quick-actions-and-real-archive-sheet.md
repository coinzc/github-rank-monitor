# 04: Unified Full-Width Rank Entries, Quick Bookmark, Reversible Read & Real Archive Sheet

**What to build:** Eliminate truncated dual-column Board cards, misleading signal-spectrum graphics, blind archive date picking, and irreversible read dismissals so every Rank Entry renders full information at full width with one-tap bookmarking and reversible read controls (with a 5-second Undo snackbar when hiding read entries), while historical archive navigation lists only dates with real Snapshots and supports one-tap stepping across archived dates.

**Blocked by:** 03: Board First-Screen Hierarchy, Sticky Controls & Stars-Weighted Observatory Pulse

**Status:** done

- [x] Parent spec: `.scratch/first-time-ux-and-fullstack-polish/spec.md`.
- [x] The `1+2` dual-column Wingman layout is replaced by unified full-width Rank Entry cards across all ranks and Sort Lenses, showing complete Repository `owner/name`, full Chinese Brief one-line positioning, primary language, total stars, Period stars gained, and streak (distinguishing NO.01–03 via gold/silver/bronze rank badges and subtle top highlights, and keeping "建仓 X 天" clearly distinct from "新上榜").
- [x] The fabricated "星速频谱" signal-spectrum utility and its obsolete unit test are removed completely.
- [x] Shared Bookmark logic adds `createBookmarkFromRankEntry(entry, bookmarkedAt)` and the Bookmark service exposes `addBookmarkFromRankEntry(entry)` plus synchronous `isSlugBookmarkedInCache(slug)` so every Board Rank Entry provides an ergonomic inline "收藏 / 已收藏" toggle with zero extra reads.
- [x] Shared `ReadMarker` adds backward-compatible optional `primaryLanguage` and `summary` snapshot fields; the Read Marker service persists those fields on `markRepositoryAsRead` and adds `unmarkRepositoryAsRead(slug)` (deleting the `_openid`-scoped CloudBase record by `slugKey` and updating the optimistic cache immediately).
- [x] Every Board Rank Entry offers an ergonomic reversible "标为已读 / 已读" toggle; marking a Rank Entry as read while "隐藏已读" is active surfaces a 5-second bottom Undo snackbar ("已隐藏该仓库 · [撤销]") that immediately restores unread state when tapped.
- [x] The Board service adds `fetchAvailableArchiveDates(board, todayDateKey, limit)` backed by the existing `idx_snapshots_board_archive_date` index; tapping "历史归档" opens a bottom sheet displaying only real archived dates (with clear period-snapshot explanation on weekly/monthly Boards), and the active archive banner provides "‹ 前一期", "后一期 ›", and "返回最新" buttons.
- [x] Automated Vitest coverage on the shared Bookmark and Read Marker seams passes alongside `pnpm build:shared`, shared npm sync, `pnpm typecheck`, `pnpm test`, and `pnpm audit:launch`.
