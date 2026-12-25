# 03: Board First-Screen Hierarchy, Sticky Controls & Stars-Weighted Observatory Pulse

**What to build:** Reclaim the Board's first screen for trending Repositories by clarifying the masthead positioning and twice-daily sync cadence, keeping the Language Scope strip and clearly separated filter/Sort Lens controls sticky during scroll, collapsing the Observatory Pulse into an expandable single-line summary bar whose expanded language bar is weighted by stars-gained contribution and whose standout beacons jump directly to Repository Detail, and preserving full Board view state when sharing.

**Blocked by:** 01: Dual Light/Dark Theme, Monochrome Icons, Typography Floor & Plain-Language System

**Status:** done

- [x] Parent spec: `.scratch/first-time-ux-and-fullstack-polish/spec.md`.
- [x] The Board masthead pairs "星标雷达" with the concise subtitle "GitHub 热门开源追踪", displays a lightweight twice-daily (`08:00` / `20:00` UTC+8) schedule explanation when tapping the scan timestamp, and shows a calm notice ("当前已是最新批次（每日 08:00 / 20:00 更新）") on pull-to-refresh when the Snapshot timestamp is unchanged.
- [x] The Language Scope horizontal strip includes a subtle right-edge fade mask and a pinned quick-settings icon button jumping straight to the Me tab's pinned-languages management section.
- [x] Both the Language Scope strip and the compact filter/Sort Lens bar stay sticky (`position: sticky`) during scrolling, clearly visually distinguishing multi-select boolean filters ("新上榜", "隐藏已读" with checked indicators) from the exclusive Sort Lens switcher ("官方热度", "涨星最多", "黑马倍率").
- [x] Shared Observatory Pulse projection computes each language's `sharePct` weighted by `starsGained` contribution across the active Snapshot (exposing `starsGained` alongside `count`), falling back cleanly to Rank Entry count share only when total stars gained is zero.
- [x] Observatory Pulse defaults to a collapsed single-line bar (~`72rpx`: "今日共涨 ★ +X · 涨星榜首 owner/name" with an expand toggle) so primary Rank Entries appear immediately above the fold; expanding reveals the stars-gained-weighted language bar with spacious tappable legend pills (switching Language Scope) and up to three monochrome-icon standout highlight cards ("涨星榜首", "跃升最快", "黑马倍率") whose tap action navigates directly to each Repository's detail page.
- [x] WeChat share links (`onShareAppMessage` and `onShareTimeline`) serialize `period`, `scope`, `sort`, and `date` parameters and restore the exact Board view on `onLoad`.
- [x] Automated Vitest coverage on the shared Board/Observatory Pulse seam passes alongside `pnpm build:shared`, shared npm sync, `pnpm typecheck`, `pnpm test`, and `pnpm audit:launch`.
