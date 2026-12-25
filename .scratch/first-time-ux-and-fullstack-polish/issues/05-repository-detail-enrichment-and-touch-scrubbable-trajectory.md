# 05: Repository Detail Enrichment, Tag Navigation & Touch-Scrubbable 30-Day Trajectory

**What to build:** Upgrade Repository Detail into a complete, honest evaluation surface with repository health signals, cycle-verified active Board placements, tappable language and technology tags, side-by-side Chinese Brief and original English description, clean single-toast clipboard handoff, and a Light/Dark theme-aware 30-day Trajectory chart supporting calendar-proportional spacing, dashed unranked gap segments, touch-scrubbing inspection, and a compact single-day card state.

**Blocked by:** 01: Dual Light/Dark Theme, Monochrome Icons, Typography Floor & Plain-Language System; 02: Pipeline Health Signals, Active Board Placements & Bounded Off-Board Bookmark Refresh

**Status:** done

- [x] Parent spec: `.scratch/first-time-ux-and-fullstack-polish/spec.md`.
- [x] The top-left back capsule adapts to actual navigation stack depth ("‹ 返回" when navigated from inside the Mini Program, "首页榜单" on cold share entry), the primary Bookmark toggle uses plain "收藏 / 已收藏" copy, and first-time bookmarking surfaces an ergonomic Tactical Shelf selector chip ("当前分组：持续观察 ▾", height `>= 68rpx`).
- [x] When `isArchived === true`, an amber "已归档停更（Archived）" warning banner renders near the top; the metric deck expands to 4 cells (`总 Star`, `Forks`, `周期涨星`, `Open Issues`) and falls back cleanly to 3 cells when `openIssues` is absent on legacy records.
- [x] Whenever `activePlacements` is non-empty and matches the latest sync cycle watermark, clickable Active Placement pills (e.g., "日榜 #03 ›", "Python 日榜 #01 ›") navigate straight to the corresponding Board; tapping the primary language pill navigates to that Language Scope on the Board; tapping any technology tag inside "项目速览" opens Search pre-populated with that tag.
- [x] When a Repository has both a Chinese Brief ("项目速览") and an original English `description`, the author's original description is preserved underneath in an "原版简介（Original Description）" section (removing decorative "DOSSIER" labels and preserving ADR-0001 compliance).
- [x] The duplicate "复制官网" button is removed from the bottom action bar (keeping the domain-labeled homepage copy row in the page body and leaving "复制 GitHub 链接" + "转发给好友" in the bottom bar), and clipboard copy avoids double-Toast flicker by rendering a single 3-second inline confirmation banner ("链接已复制，请粘贴至系统浏览器打开") above the bottom bar.
- [x] Shared Trajectory projection computes calendar-proportional `xRatio` across UTC+8 dates and `gapDaysFromPrevious` between consecutive recorded points; the 2D Canvas renders dashed unshaded segments across unranked gaps (`gapDaysFromPrevious > 1`), adapts live to Light/Dark theme changes, supports `touchstart`/`touchmove` scrubbing with a vertical crosshair, highlighted node ring, and live readout bar (date, total stars, best rank, and unranked gap days when `> 1`), and replaces the tall canvas with a compact single-day summary card when `trajectoryPointCount === 1`.
- [x] Automated Vitest coverage on the shared Trajectory seam passes alongside `pnpm build:shared`, shared npm sync, `pnpm typecheck`, `pnpm test`, and `pnpm audit:launch`.
