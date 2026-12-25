# 08: Me Tab Drag-to-Reorder Languages, Rich Read History, Single-Item Unread & Feedback

**What to build:** Transform the Me tab into an effortless preference and reading-history workspace with plain-language copy, touch drag-to-reorder pinned Language Scopes, rich Read Marker history rows showing language and Brief context with per-item unread recovery and scroll pagination, and a compliant native WeChat feedback entry.

**Blocked by:** 01: Dual Light/Dark Theme, Monochrome Icons, Typography Floor & Plain-Language System; 04: Unified Full-Width Rank Entries, Quick Bookmark, Reversible Read & Real Archive Sheet

**Status:** ready-for-agent

- [ ] Parent spec: `.scratch/first-time-ux-and-fullstack-polish/spec.md`.
- [ ] The Me tab adopts plain-language copy ("偏好与记录", "自动绑定当前微信云端同步 · 清理缓存不丢失") with monochrome vector icons and full Light/Dark theme parity.
- [ ] Pinned Language Scope rows remove `CH.01` labels, provide a left `≡` touch drag-to-reorder handle with smooth live reordering and 400ms debounced CloudBase persistence, retain a quick "置顶" action for non-first entries, and isolate the right-hand "移除" button with a `>= 72×72rpx` touch target.
- [ ] Read Marker history items display primary language color dot, `owner/name`, one-line Chinese Brief positioning (using stored marker metadata for new records and batch-backfilling legacy markers per page from `repositories`), and reading timestamp.
- [ ] Each Read Marker row provides an independent ergonomic "恢复未读" button invoking `unmarkRepositoryAsRead(slug)` to restore unread status for that single Repository without clearing the rest of the Reader's history.
- [ ] Read Marker history implements `onReachBottom` automatic infinite pagination consistent with Search paging.
- [ ] The About card retains the `08:00` / `20:00` (UTC+8) automatic update schedule and adds a native WeChat `<button open-type="feedback">问题反馈与建议</button>` button (zero UGC storage, upholding ADR-0001).
- [ ] Full workspace automated verification passes cleanly (`pnpm build:shared`, shared npm sync, `pnpm typecheck`, `pnpm test`, and `pnpm audit:launch`).
