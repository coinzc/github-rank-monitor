# 01: Repository Age, Push Freshness, Homepage Copy & Notch-Safe Masthead

**What to build:** Propagate zero-cost Repository lifecycle metadata (`createdAt`, `pushedAt`, and sanitized `homepage`) already returned by GitHub's REST Repository endpoint all the way from the collection pipeline to the Mini Program UI so Readers can immediately spot newborn breakout Repositories (`✦ 建仓 N 天`, `<= 30` days old) on the Board, inspect creation age and recent push freshness (plus optional one-tap `homepage` clipboard copy) on the Repository Detail page, and enjoy notch-safe custom polar masthead alignment that never overlaps the system status bar clock across all custom-nav pages.

**Blocked by:** None (can start immediately)

**Status:** done

- [x] Parent spec: `.scratch/board-telemetry-and-watchlist/spec.md`.
- [x] The GitHub metadata adapter extracts `created_at`, `pushed_at`, and sanitized HTTP/HTTPS `homepage` (trimmed non-empty string or `null`) from the existing Repository metadata response without making any additional HTTP requests or LLM calls.
- [x] `runSyncCycle` persists `createdAt`, `pushedAt`, and `homepage` on `Repository` documents (preserving previously stored values if a later cycle's metadata request fails) and materializes `createdAt` onto every `RankEntry` written to `board_latest` and `snapshots`.
- [x] Shared pure domain helpers calculate Repository age in days relative to a reference timestamp (clamped to `>= 1` day for Repositories created within 24 hours, returning `null` for missing/invalid/future timestamps) and identify newborn Repositories (`0 <= ageDays <= 30`).
- [x] The Board displays a subtle gold newborn badge (`✦ 建仓 N 天`) on qualifying Rank Entries (on both `1+2` podium cards and telemetry stream cards) and cleanly omits it on older Repositories or legacy Snapshots lacking `createdAt`.
- [x] The Repository Detail page displays creation age and recent push freshness pills when present, and offers a compliant clipboard copy action for `homepage` when present (strictly `wx.setClipboardData`, zero `<web-view>`).
- [x] Custom navigation metrics refresh safely on page lifecycle entry (`onLoad` / `onShow`) with status-bar clearance (`navTopPx = Math.max(rect.top, statusBarHeightPx + 4)` when needed) so brand lockups align horizontally with the WeChat capsule on notch and non-notch devices.
- [x] Automated Vitest coverage on the `runSyncCycle` seam and shared domain seam passes alongside `pnpm typecheck` and `pnpm audit:launch`.
