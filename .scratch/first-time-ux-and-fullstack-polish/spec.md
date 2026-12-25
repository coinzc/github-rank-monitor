# First-Time Reader Experience and Full-Stack Polish

Status: ready-for-agent

## Problem Statement

Evaluated through the eyes of a first-time **Reader** opening GitHub Rank Monitor ("星标雷达"), the Mini Program suffers from compounding cognitive, visual, interaction, and data-continuity friction across every tab:

1. **High cognitive overhead and opaque domain jargon**: New Readers are greeted with sci-fi and radio-themed labels ("收藏星标 / 已锁定", "战术货架", "星标收藏舱", "雷达校准台", "全频段信号检索", "天体档案", "星轨电报流", `FREQ.01`, `CH.01`, `DOSSIER`) without a concise product positioning subtitle explaining what the app tracks or how often data refreshes.
2. **Dark-only theme, sub-legible typography, low contrast, and mismatched Emojis**: Locking the UI to a dark navy palette causes severe glare in bright daylight; multiple metadata labels shrink below `22rpx` and fail WCAG AA contrast; interactive controls have cramped touch targets; and colorful system Emojis (`⚡`, `🚀`, `🔥`, `🛠`, `📖`) clash with the precision-instrument visual identity.
3. **Overcrowded Board first screen and distorted cards**: On initial load, the masthead, Period tabs, Language Scope strip, filter/Sort Lens bar, and expanded **Observatory Pulse** push primary Repositories down the viewport. The Language Scope strip and filter controls scroll away instead of staying reachable; the **Observatory Pulse** language bar computes share by Rank Entry count next to a total-stars-gained headline (creating metric mismatch); the `1+2` dual-column Wingman layout truncates NO.02/03 Repository names and Briefs while hiding total stars and streaks; the fabricated "星速频谱" bars mislead Readers into seeing fake time-series telemetry; and the Historical Snapshot date picker lets Readers blind-pick empty dates with no archive guidance.
4. **Incomplete Repository evaluation and non-interactive Trajectory chart**: Repository Detail hides the author's original English description whenever a Chinese **Brief** exists, omits `openIssues` and `archived` repository health signals, does not show which **Board**s the Repository currently ranks on, leaves language and technology tags non-interactive, duplicates the homepage copy button in the bottom bar with double-Toast clipboard flicker, and renders a static 30-day **Trajectory** canvas that cannot be inspected by touch and draws misleading continuous lines across multi-week unranked gaps.
5. **Fragile Bookmark tracking and frozen off-board stars**: Removing a **Bookmark** deletes it immediately with no undo—permanently destroying the Reader's `initialStars` witnessed-growth baseline on a single mis-tap. Bookmarks that drop off trending **Board**s freeze their star counts indefinitely, while active Bookmarks only show a vague "在榜" dot without naming the Board or rank. New Readers landing on an empty Bookmarks tab see no value explanation or clear call to action.
6. **Fragmented Search and cumbersome Me management**: Search breaks visual consistency with a native header, offers no recent search history, only sorts by total stars (preventing discovery of recently trending Repositories), does not highlight matched terms, and hides Read Marker / Bookmark state. The Me tab requires repetitive single-step taps to reorder pinned **Language Scope**s, displays bare slugs in Read Marker history without language or Brief context, forces full-history wipe instead of single-item unread recovery, lacks scroll-to-bottom pagination, and has no feedback channel.

## Solution

Deliver a cohesive full-stack experience upgrade across the shared domain layer, the scheduled GitHub Actions collection pipeline, and all five Mini Program pages—strictly preserving personal Mini Program compliance boundaries (ADR-0001) and CloudBase pre-aggregated architecture (ADR-0002, ADR-0003, ADR-0004):

1. **Plain-language tool vocabulary and dual Light/Dark instrument design system**: Retain the "星标雷达" brand name while translating all UI copy into clear, approachable tool language; introduce automatic WeChat Light/Dark dual themes (including theme-aware 2D Canvas rendering); replace all colored system Emojis with monochrome inline-SVG CSS mask icons; enforce a `22rpx` minimum typography floor (`28rpx` body), WCAG AA text contrast (`>= 4.5:1`), and generous touch targets (`>= 72–88rpx`).
2. **Board information hierarchy, sticky controls, full-width Rank Entries, and verified archives**: Collapse **Observatory Pulse** into a single expandable summary bar (whose expanded language bar reflects stars-gained contribution and whose standout beacons navigate straight to Repository Detail); make the Language Scope strip and compact filter/Sort Lens bar sticky; unify all ranks into full-width Rank Entry layout while removing the fabricated signal-spectrum graphic; add inline quick-bookmark and reversible Read Marker actions with a 5-second Undo bar; and replace blind date picking with an available-archive-dates bottom sheet plus previous/next archive stepping.
3. **High-signal Repository Detail and touch-scrubbable Trajectory**: Enrich Repository records at zero extra GitHub API cost with `openIssues`, `isArchived`, and cycle-verified `activePlacements`; preserve the original English description alongside "项目速览"; make active Board placements, language pills, and technology tags tappable; remove duplicate bottom actions and double-Toast flicker; and upgrade the 30-day **Trajectory** canvas with calendar-proportional spacing, dashed unranked gap segments, touch-scrubbing inspection readouts, and a compact single-day card state.
4. **Protected Bookmarks and bounded off-board star refresh**: Add a bounded end-of-cycle pipeline pass that refreshes GitHub metadata for off-board Bookmarked Repositories (oldest-updated first, up to a configurable quota per cycle) so witnessed star growth stays alive after leaving trending Boards; display exact top Board rank badges on active Bookmarks; replace instant removal with a 5-second deferred-delete Undo snackbar preserving `initialStars`; and present a value-preview empty state with a direct Board CTA.
5. **Cohesive Search and ergonomic Me workflows**: Unify Search with the custom polar masthead, add local recent searches, dual server-side sorting ("总 Star 最高" and "最近上榜" backed by a new composite index on `repositories`), Language Scope filtering, safe keyword highlighting, and inline Bookmark/Read Marker visibility. Upgrade Me with touch drag-to-reorder pinned Language Scopes, enriched Read Marker history with single-item unread recovery and scroll pagination, and native WeChat feedback.

## User Stories

### Brand Clarity, Dual Theme, and Accessibility

1. As a first-time Reader, I want to see a concise product positioning subtitle ("GitHub 热门开源追踪") next to "星标雷达" on the Board header, so that I immediately understand what the Mini Program does within two seconds.
2. As a Reader, I want every tab header, button, filter, and empty state to use plain, self-explanatory Chinese tool labels ("收藏 / 已收藏", "跟进分组", "我的收藏", "偏好与记录", "搜索收录仓库") instead of sci-fi or radio jargon, so that I never have to decode metaphors to operate the app.
3. As a Reader browsing outdoors in sunlight or using WeChat in light appearance, I want the Mini Program's navigation bar, TabBar, cards, TDesign controls, and 2D Canvas charts to follow my WeChat Light/Dark appearance automatically, so that screens stay legible and comfortable in any lighting environment.
4. As a Reader switching system or WeChat appearance while a page is open, I want the active Repository Detail Trajectory chart and page surfaces to re-render immediately in the new theme, so that dark-on-dark or light-on-light canvas artifacts never appear.
5. As a Reader scanning dense technical metadata on a mobile screen, I want all readable text to stay at or above `22rpx` (with `28rpx` body copy) and meet WCAG AA contrast (`>= 4.5:1`) in both light and dark modes, so that I can read smoothly without eye strain.
6. As a Reader operating the Mini Program one-handed, I want every interactive chip, card action button, remove control, and shelf selector to provide an ergonomic touch target (`>= 72–88rpx`), so that I rarely trigger neighboring controls by mistake.
7. As a Reader, I want all interface and Tactical Shelf icons to render as crisp monochrome vector symbols matching the active theme color instead of colorful system Emojis, so that visual hierarchy stays disciplined and consistent across iOS and Android devices.

### Board Browsing, Observatory Pulse, and Quick Actions

8. As a Reader opening the Board tab, I want the Observatory Pulse to start collapsed into a single concise summary line ("今日共涨 ★ +X · 涨星榜首 owner/name" with an expand toggle), so that primary Rank Entries appear immediately above the fold on the first screen.
9. As a Reader expanding the Observatory Pulse on an All-languages Board, I want the language share bar to be weighted by stars-gained contribution (falling back gracefully to Rank Entry count share only if total stars gained is zero), so that the bar's percentages align logically with the adjacent total-stars-gained metric.
10. As a Reader tapping a language legend pill in the expanded Observatory Pulse, I want the Board to switch directly to that Language Scope with a spacious touch target, so that macro insight flows directly into filtered browsing.
11. As a Reader tapping any standout highlight card ("涨星榜首", "跃升最快", "黑马倍率") in the expanded Observatory Pulse, I want to navigate straight to that Repository's detail page, so that investigating a top mover takes a single tap.
12. As a Reader scrolling down a 25-entry Board, I want the Language Scope strip and compact filter/Sort Lens bar to remain sticky at the top of the scrolling viewport, so that I can switch Language Scopes, toggle filters, or change Sort Lenses without scrolling all the way back up.
13. As a Reader viewing the horizontally scrollable Language Scope strip, I want a subtle right-edge fade mask and a pinned quick-settings icon button, so that I immediately recognize the strip is scrollable and can jump straight to pinned Language Scope customization.
14. As a Reader adjusting Board controls, I want multi-select boolean filters ("新上榜", "隐藏已读" with clear checked states) visually separated from the exclusive Sort Lens switcher ("官方热度", "涨星最多", "黑马倍率"), so that I never confuse filtering with re-sorting.
15. As a Reader scanning Rank Entries, I want newborn Repository age badges ("建仓 X 天") visually and wording-wise distinct from "新上榜" entry-status badges, so that I never mistake a newly created Repository for an established Repository newly entering today's Snapshot.
16. As a Reader browsing NO.01 through NO.25 on any Sort Lens, I want every Rank Entry to render as a unified full-width card showing the complete Repository `owner/name`, full Chinese Brief positioning, primary language, total stars, Period stars gained, and streak (with NO.01–03 distinguished by gold/silver/bronze rank badges and subtle top accents), so that NO.02 and NO.03 are never truncated or stripped of core metrics and switching Sort Lenses never causes jarring layout collapse.
17. As a Reader evaluating a Rank Entry, I want misleading fabricated signal-spectrum bars removed completely, so that every visual indicator on the card represents authentic data.
18. As a Reader scanning the Board, I want to bookmark or unbookmark any Rank Entry directly from the card without opening Repository Detail first, so that triaging promising Repositories takes one tap.
19. As a Reader triaging the Board, I want a reversible "标为已读 / 已读" toggle on each Rank Entry, so that I can mark a Repository as read or restore it to unread on the spot.
20. As a Reader who marks a Rank Entry as read while "隐藏已读" is enabled, I want a 5-second bottom Undo snackbar ("已隐藏该仓库 · [撤销]") to appear, so that I can instantly recover from an accidental tap without leaving the Board.
21. As a Reader tapping the Snapshot scan timestamp on the Board header, I want a brief explanation of the twice-daily (`08:00` and `20:00` UTC+8) automatic collection schedule, so that I understand when fresh rankings arrive.
22. As a Reader pulling down to refresh when no newer Snapshot has been published yet, I want a calm confirmation message ("当前已是最新批次（每日 08:00 / 20:00 更新）"), so that unchanged timestamps feel reassuring rather than broken.
23. As a Reader sharing a Board to a WeChat chat or Moments, I want the shared link to preserve my active Period, Language Scope, Sort Lens, and Historical Snapshot date, so that recipients land on the exact view I intended to share.

### Historical Archive Navigation

24. As a Reader tapping "历史归档" on a Board, I want a bottom sheet listing only dates that actually have an archived Snapshot for the current Board, so that I never waste taps selecting empty calendar dates.
25. As a Reader browsing archives on a weekly or monthly Board, I want the archive sheet to state clearly that weekly/monthly archives represent period snapshots captured as of the selected date, so that historical boundaries are transparent.
26. As a Reader viewing an archived Snapshot, I want "‹ 前一期", "后一期 ›", and "返回最新" buttons directly on the archive banner, so that I can step sequentially across real archived Snapshots or return to live rankings effortlessly.

### Repository Detail and Interactive 30-Day Trajectory

27. As a Reader arriving at Repository Detail from inside the Mini Program versus from a cold shared link, I want the top-left navigation capsule to adapt automatically between "‹ 返回" and "首页榜单", so that the navigation action always matches what will actually happen.
28. As a Reader viewing an archived GitHub Repository (`isArchived === true`), I want a prominent amber "已归档停更（Archived）" warning near the top of the page, so that I do not adopt an unmaintained Repository unknowingly.
29. As a Reader evaluating Repository health on Repository Detail, I want a 4-metric overview displaying Total Stars, Forks, Period Stars Gained, and Open Issues (falling back cleanly to 3 metrics when `openIssues` has not yet been captured for legacy records), so that I can judge community activity and maintenance load at a glance.
30. As a Reader inspecting a Repository that currently ranks on one or more Boards in the latest cycle, I want clickable Active Placement pills (such as "日榜 #03 ›" or "Python 日榜 #01 ›"), so that I know every Board where the Repository is currently trending and can jump directly to any of those Boards.
31. As a Reader on Repository Detail, I want tapping the Repository's primary language pill to open that Language Scope's Board, and tapping any technology tag inside "项目速览" to search collected Repositories matching that tag, so that every metadata chip enables deeper exploration.
32. As a Reader reading a Repository with a Chinese Brief ("项目速览"), I want the author's original English description preserved beneath it in an "原版简介（Original Description）" section when available, so that I can verify exact technical wording without leaving the Mini Program.
33. As a Reader bookmarking a Repository for the first time on Repository Detail, I want the button to use clear "收藏 / 已收藏" wording and immediately surface a generously sized Tactical Shelf chip ("当前分组：持续观察 ▾") for optional reclassification, so that organizing new Bookmarks feels natural and discoverable.
34. As a Reader copying a Repository's GitHub URL or official homepage URL, I want a single uncrowded bottom bar ("复制 GitHub 链接" and "转发给好友", with the official homepage row kept cleanly in the page body showing its domain) and a single calm 3-second inline copy confirmation banner above the bottom bar instead of overlapping double Toasts, so that desktop handoff feels polished and clutter-free.
35. As a Reader inspecting a Repository's 30-day Trajectory chart with 2 or more recorded dates, I want the X-axis to reflect true UTC+8 calendar spacing and draw dashed unshaded lines across multi-day unranked gaps (`gapDaysFromPrevious > 1`), so that the chart honestly communicates off-board intervals rather than exaggerating continuity.
36. As a Reader touching or sliding my finger horizontally across the 30-day Trajectory chart, I want a vertical crosshair and highlighted node marker to snap to the nearest recorded date while updating a live readout bar with that date, total stars, best rank, and any unranked gap days, so that I can inspect exact historical points instead of squinting at unlabeled curves.
37. As a Reader inspecting a Repository that has appeared on only 1 date in the last 30 days, I want a compact single-day summary card instead of a tall empty canvas, so that vertical space is used purposefully.

### Bookmarks Protection, Concrete Rank Visibility, and Off-Board Star Refresh

38. As a first-time Reader opening an empty "我的收藏" tab, I want a structured value preview explaining witnessed star growth tracking, automatic daily off-board star refreshes, and four-bucket follow-up grouping—paired with a primary "去逛逛今日榜单" button switching to the Board tab—so that I immediately understand why bookmarking is worthwhile.
39. As a Reader viewing my Bookmarks list, I want currently ranked Bookmarks to display their highest concrete active Board placement (such as "● 日榜 #04" or "● Python 周榜 #02") rather than a vague "● 在榜" indicator, so that I know immediately where my saved Repositories are trending.
40. As a Reader who has bookmarked a Repository that later drops off GitHub Trending Boards, I want the scheduled pipeline to continue refreshing its live GitHub star count, forks, open issues, archived status, and latest push timestamp on a bounded rotation (without polluting its 30-day Trajectory with unranked days), so that my witnessed star growth since bookmarking never freezes permanently.
41. As a Reader tapping "移除" on a Bookmark, I want the Bookmark to hide immediately into a 5-second pending-removal state with a bottom Undo snackbar ("已移除 owner/name · [撤销]"), committing CloudBase deletion only after the countdown expires or I leave the page, so that an accidental tap never destroys my historical `initialStars` growth baseline.
42. As a Reader opening the follow-up grouping sheet from either Bookmarks or Repository Detail, I want the sheet titled "设置跟进分组" with four monochrome vector-icon presets ("待试用", "主力在用", "研读源码", "持续观察") and crisp Light/Dark styling, so that categorizing Bookmarks is fast, clear, and zero-UGC compliant.

### Search Discovery and Me Preference Management

43. As a Reader opening Search, I want the same custom polar masthead, adaptive back capsule, and "搜索收录仓库" header used across the rest of the Mini Program, so that navigation feels seamless rather than visually abrupt.
44. As a Reader on the idle Search screen, I want a local "最近搜索" chip section (storing up to 8 deduplicated recent queries with a one-tap clear button) above cleanly titled "主流编程语言" and "热门技术方向" suggestions, plus a clear notice that search covers Repositories previously collected from GitHub Trending, so that repeat lookups are effortless and corpus scope is transparent.
45. As a Reader reviewing Search results, I want a compact result toolbar allowing me to switch between "总 Star 最高" and "最近上榜" server-side sorting and filter by Language Scope, so that I can discover either timeless landmarks or freshly trending Repositories.
46. As a Reader scanning Search result cards, I want matched query terms highlighted safely across the Repository `owner/name`, Brief/description, and technology tags, alongside visible Read Marker status, Bookmark status, latest ranked date, and an inline quick-bookmark button, so that I can evaluate and save results directly from Search.
47. As a Reader encountering zero Search results, I want clear corpus-scope context and one-tap recovery buttons to clear active filters or try related keywords, so that empty searches never feel like a dead end.
48. As a Reader managing my pinned Language Scopes on the "偏好与记录" (Me) tab, I want to press and drag a left `≡` handle to reorder pinned languages smoothly (saving to CloudBase after a 400ms debounce), keep a one-tap "置顶" shortcut for non-first entries, and have an isolated `>= 72×72rpx` "移除" button on the right, so that reordering is fast and accidental deletions are prevented.
49. As a Reader reviewing my Read Marker history on the Me tab, I want each item to show its primary language color dot, `owner/name`, one-line Chinese Brief positioning (persisted for new markers and backfilled per page for legacy markers), and read timestamp, so that I can recognize previously inspected Repositories without memorizing slugs.
50. As a Reader on the Me tab, I want an independent "恢复未读" button on each Read Marker row and automatic scroll-to-bottom pagination (`onReachBottom`), so that I can restore individual Repositories to unread without wiping my entire reading history.
51. As a Reader who spots an issue or wants to suggest an improvement, I want a native WeChat feedback button ("问题反馈与建议") alongside the `08:00` / `20:00` schedule info on the Me tab, so that I can reach the maintainer cleanly within personal Mini Program compliance boundaries.

## Implementation Decisions

### Domain Glossary and Compliance Alignment

- Preserve all canonical domain terms from the project glossary (`Repository`, `Period`, `Language Scope`, `Board`, `Snapshot`, `Baseline Snapshot`, `Rank Entry`, `Brief`, `Trajectory`, `Sort Lens`, `Observatory Pulse`, `Reader`, `Bookmark`, `Tactical Shelf`, `Read Marker`).
- Update the project glossary to:
  - Record the plain-language Chinese UI display label for `Tactical Shelf` ("跟进分组") and remove colored Emoji hardcoding in favor of monochrome vector icon semantics.
  - Define **Active Placement** (`ActiveBoardPlacement`): a cycle-verified record of a `Board` (`boardKey`, `period`, `languageScope`) and `rank` where a `Repository` appeared during the latest sync cycle, paired with `activePlacementsCapturedAt` for client-side freshness verification.
- Strictly uphold all existing ADRs:
  - **ADR-0001 (Compliance)**: Zero `<web-view>`, zero `<textarea>` or custom UGC text input, zero GitHub OAuth, zero overt AI wording ("AI 生成 / 大模型 / 人工智能 / ChatGPT / OpenAI / DeepSeek"), retain the neutral `"项目速览"` label, and use native WeChat `<button open-type="feedback">`.
  - **ADR-0002 (GitHub Actions + CloudBase)**: Execute bounded off-board Bookmarked Repository star refreshes inside the existing GitHub Actions sync pipeline via CloudBase Admin SDK; zero CloudBase cloud functions and zero ICP domains.
  - **ADR-0003 (Native TypeScript Mini Program)**: Implement Light/Dark themes using WeChat's native `theme.json` + `app.json` `"darkmode": true` + CSS `@media (prefers-color-scheme: light)` + `wx.onThemeChange`, monochrome icons via CSS inline-SVG `mask-image`, and interactive charts via native 2D Canvas.
  - **ADR-0004 (CloudBase NoSQL Read Model)**: Keep the existing 6 collections unchanged (zero new collections). Add one new composite index `idx_repositories_latest_ranked_id` (`latestRankedAt` descending, `_id` ascending) on `repositories` to support deterministic server-side pagination for Search's "最近上榜" sort mode, updating the CloudBase index manifest and provisioning documentation accordingly.
  - Explicitly note that this spec intentionally promotes two capabilities previously deferred out of scope in the earlier `board-telemetry-and-watchlist` spec: bounded off-board Bookmarked Repository star refreshing and Search dual-sort indexing on `latestRankedAt`.

### Shared Domain Layer Extensions

- **Repository Metadata & Active Placements**:
  - Extend the `Repository` domain contract with backward-compatible optional fields: `openIssues` (number), `isArchived` (boolean), `activePlacements` (ordered array of `ActiveBoardPlacement` containing `boardKey`, `period`, `languageScope`, and `rank`), and `activePlacementsCapturedAt` (ISO timestamp string).
  - Derive active status and top placement labels by comparing `repository.activePlacementsCapturedAt` against the latest sync cycle watermark (`latestCycleCapturedAt`) so stale placements from previously ranked Repositories never render as currently ranked.
- **Bookmarks & Tactical Shelves**:
  - Replace colored Emoji `icon` properties on `BOOKMARK_SHELF_DEFINITIONS` with semantic monochrome vector icon keys (`"bolt"`, `"tool"`, `"book"`, `"radar"`), keeping the four closed preset shelf values (`"try"`, `"in-use"`, `"study"`, `"watch"`).
  - Add a pure constructor `createBookmarkFromRankEntry(entry, bookmarkedAt)` initializing `initialStars` from `entry.totalStars` and defaulting `shelf` to `"watch"` so Board Rank Entries can be bookmarked directly without first fetching Repository Detail.
  - Extend `EnrichedBookmark` with `topPlacementLabel` (e.g., `"日榜 #04"` or `"Python 周榜 #02"`, or empty string when not actively ranked in the latest cycle).
- **Observatory Pulse Metric Alignment**:
  - Update `ObservatoryLanguageShare` so `sharePct` is weighted by each primary language's `starsGained` contribution across the Snapshot (exposing `starsGained` alongside `count`), falling back to `count` share only when total `starsGained` across all entries is zero.
- **Trajectory Calendar Geometry and Gap Detection**:
  - Extend `ProjectedTrajectoryPoint` with `gapDaysFromPrevious` (UTC+8 calendar day difference from the preceding recorded point; `0` for the first point; `> 1` indicates an unranked interval).
  - Compute horizontal position `xRatio` proportionally across the real UTC+8 calendar day span between the first and last recorded points rather than equal index intervals.
- **Read Marker Enrichment**:
  - Extend `ReadMarker` with optional snapshot metadata fields `primaryLanguage` and `summary` (the Brief's one-line positioning) so newly recorded Read Markers carry display context immediately without extra reads.
- **Search Highlighting and Recent Queries**:
  - Add a pure case-insensitive tokenization/highlighting helper `buildHighlightedTextSegments(text, rawQuery)` returning ordered `{ text, matched }` segments so WXML renders highlighted spans safely without HTML string concatenation or `rich-text`.
  - Add pure recent-search normalization helpers (trim, deduplicate case-insensitively, cap at 8 entries) usable by the Search service and directly testable at the shared seam.

### Collection Pipeline Extensions

- **GitHub Metadata Port & HTTP Adapter**:
  - Extend `GitHubRepositoryMetadata` to include optional `openIssues` and `isArchived` extracted directly from the existing `GET /repos/{owner}/{name}` response payload (`open_issues_count` and `archived`), incurring zero additional HTTP requests during Board syncing.
- **Ranking Store Port & CloudBase Adapter**:
  - Add `listDistinctBookmarkedSlugs()` to the `RankingStore` port (defaulting to an empty list in minimal in-memory stubs unless populated by fixtures).
  - Implement `listDistinctBookmarkedSlugs()` in the CloudBase Admin SDK adapter by paginating `reader_bookmarks` projections on `slug` and returning deduplicated canonical slugs.
- **Sync Cycle Orchestration (`runSyncCycle`)**:
  - Track a cycle-scoped placement map (`cyclePlacementsByDocId`) as each Board is processed. After syncing all Boards (with `daily:all` processed last as the freshness watermark), sort each Repository's placements deterministically (`daily` → `weekly` → `monthly`, `all` before single-language scopes, then `rank` ascending) and persist `activePlacements` and `activePlacementsCapturedAt` onto the Repository document.
  - Add a final **`refreshOffBoardBookmarkedRepositories`** stage after all Boards finish:
    - Query `listDistinctBookmarkedSlugs()` and exclude slugs already refreshed on-board during the current cycle.
    - Fetch existing `repositories` documents for the remaining off-board bookmarked slugs, sort ascending by `updatedAt` (stalest first), and slice to a configurable quota (`maxBookmarkRefreshesPerCycle`, defaulting to `150`).
    - Concurrently fetch fresh GitHub metadata for the selected slice, update `totalStars`, `forks`, `openIssues`, `isArchived`, `pushedAt`, and `updatedAt`, and explicitly clear stale `activePlacements: []` (leaving `Trajectory` completely untouched so `Trajectory` continues to represent recorded ranked dates exclusively).
    - Treat individual GitHub fetch failures (e.g., deleted/private repository or transient error) gracefully without failing the sync cycle.

### Mini Program Global Design System and Services

- **Dual Theme & Visual Foundations**:
  - Add a native `theme.json` defining coordinated `light` and `dark` palettes for navigation bar, window background, and TabBar text/background colors, and bind `app.json` `"darkmode": true` + `"themeLocation"` while retaining literal `tabBar.list` icon paths to preserve launch-audit compatibility.
  - Subscribe to `wx.onThemeChange` in the Mini Program app lifecycle and expose a lightweight theme subscription hook so active 2D Canvas pages redraw immediately upon theme change.
  - Upgrade global WXSS semantic tokens: brighten dark-mode secondary/muted inks to pass WCAG AA (`>= 4.5:1`), add `@media (prefers-color-scheme: light)` cool-white daylight tokens (including mapped TDesign `--td-*` tokens), enforce `--fs-body: 28rpx` / `--fs-meta: 24rpx` / `--fs-micro: 22rpx` with zero `< 22rpx` text, add reusable monochrome inline-SVG `.ui-icon` mask classes, and add shared `.undo-bar` snackbar styling.
  - Delete the obsolete fabricated signal-spectrum utility and its associated unit test.
- **Client Service Enhancements**:
  - **Board Service**: Add `fetchAvailableArchiveDates(board, todayDateKey, limit)` querying `snapshots` against the existing `idx_snapshots_board_archive_date` index to return real archived `DateKey` values in descending order.
  - **Bookmark Service**: Add `addBookmarkFromRankEntry(entry)` and synchronous cache lookup `isSlugBookmarkedInCache(slug)` so Board and Search render live Bookmark state with zero extra reads.
  - **Read Marker Service**: Extend `markRepositoryAsRead` to persist optional `{ primaryLanguage, summary }` metadata, and add `unmarkRepositoryAsRead(slug)` to delete the `_openid`-scoped CloudBase `reader_read_markers` document by `slugKey` and update the optimistic cache immediately.
  - **Search Service**: Extend `searchCollectedRepositories` to accept `{ sortBy: "stars" | "recentRanked", primaryLanguage?: string }` using the appropriate `repositories` index (`totalStars` or `latestRankedAt`), and provide local storage persistence for recent search terms (capped at 8, deduplicated, clearable).

### Page-Level Interaction Decisions

- **Board Page**:
  - Masthead shows `"星标雷达"` + `"GitHub 热门开源追踪"` subtitle; tapping the scan time shows a concise update-cadence notice; unchanged pull-to-refresh shows a gentle latest-batch notice.
  - **Observatory Pulse** defaults to collapsed 1-line summary; expanding displays stars-gained-weighted language bar + large legend pills + standout beacons whose tap handlers navigate directly to Repository Detail.
  - **Language Scope** strip (with right fade mask and pinned-language settings shortcut) + compact filter/Sort Lens bar remain sticky during scroll; filter toggles ("新上榜", "隐藏已读") are visually distinct from Sort Lenses ("官方热度", "涨星最多", "黑马倍率").
  - Unified full-width Rank Entry cards across all ranks and Sort Lenses (NO.01–03 gold/silver/bronze badges + subtle highlight), with inline `"收藏 / 已收藏"` and reversible `"标为已读 / 已读"` buttons (triggering a 5-second Undo snackbar when `"隐藏已读"` is active).
  - `"历史归档"` opens an available-dates bottom sheet (with weekly/monthly snapshot clarification); archive mode banner adds `"‹ 前一期"`, `"后一期 ›"`, and `"返回最新"` buttons.
  - Share handlers serialize and restore `period`, `scope`, `sort`, and `date`.
- **Repository Detail Page & Trajectory Canvas**:
  - Adaptive back capsule (`"‹ 返回"` vs `"首页榜单"`); `"收藏 / 已收藏"` with post-bookmark shelf chip (`>= 68rpx`); amber `Archived` warning banner; 4-metric deck with `Open Issues` (3-metric fallback); clickable `activePlacements` pills; tappable language pill (to Board) and tech tags (to Search); preserved `"原版简介（Original Description）"` alongside `"项目速览"`.
  - Remove duplicate bottom `"复制官网"` button; keep domain-labeled homepage copy row in page body; replace double-Toast on clipboard copy with a 3-second inline confirmation banner above the bottom bar.
  - 30-day **Trajectory** 2D Canvas adapts live to Light/Dark theme, plots calendar-proportional X positions with dashed unshaded lines across `gapDaysFromPrevious > 1` gaps, supports `touchstart`/`touchmove` scrubbing with crosshair + highlighted ring + live readout bar, and swaps to a compact single-day card when only 1 recorded date exists.
- **Bookmarks Page & Tactical Shelf Sheet**:
  - Plain copy (`"我的收藏"`, `"已收藏仓库"`, `"当前在榜"`, `"累计见证涨星"`, `"收藏于 MM-DD"`, `"设置跟进分组"`).
  - Empty state presents a three-item value preview and a primary `"去逛逛今日榜单"` CTA (`wx.switchTab` to Board).
  - Currently ranked items display concrete `topPlacementLabel` (`● 日榜 #04`).
  - Tapping `"移除"` enters a 5-second local `pendingRemoval` state with bottom Undo snackbar (`"已移除 owner/name · [撤销]"`), deferring CloudBase deletion until timeout or page hide/unload so `initialStars` is never lost on mis-tap.
- **Search Page**:
  - Custom polar masthead (`navigationStyle: "custom"`) with `"搜索收录仓库"`.
  - Idle view shows local `"最近搜索"` (with clear button), `"主流编程语言"`, `"热门技术方向"`, and explicit corpus-scope notice.
  - Result view adds dual sort (`"总 Star 最高"` / `"最近上榜"`), Language Scope quick filter, loaded count, safe keyword highlighting across `owner/name`, Brief/description, and tech tags, Read Marker / Bookmark / last-ranked badges, and inline quick bookmarking.
- **Me Page**:
  - Plain copy (`"偏好与记录"`, `"自动绑定当前微信云端同步 · 清理缓存不丢失"`).
  - Pinned Language Scopes drop `CH.01` labels, provide a left `≡` touch drag-to-reorder handle with 400ms debounced CloudBase persistence, retain quick `"置顶"`, and isolate a `>= 72×72rpx` `"移除"` button on the right.
  - Read Marker history renders language dot + `owner/name` + one-line Chinese Brief positioning (backfilling legacy markers in page batches via `repositories` lookup) + timestamp + per-row `"恢复未读"` button + `onReachBottom` auto-pagination.
  - About section pairs the `08:00` / `20:00` sync schedule with native `<button open-type="feedback">问题反馈与建议</button>`.

## Testing Decisions

### What Makes a Good Test

- Tests must verify external behavior across module boundaries using deterministic inputs and fixed clocks—never private helpers, WXSS class names, or internal component state shapes.
- Every business rule introduced or modified (stars-gained-weighted language shares, calendar-proportional Trajectory gaps, Active Placement freshness validation, Bookmark creation from Rank Entry, safe search highlighting, off-board Bookmark refresh quota & staleness ordering, and compliance invariants) must fail loudly on regressions without breaking during internal refactoring.

### Testing Seams and Covered Modules (Reusing Existing 3 Seams Only)

No new test harnesses or brittle UI automation frameworks are introduced; the obsolete `signal-spectrum` test seam is removed, and all automated verification attaches to the three existing high-level seams:

1. **Seam 1 — Collection Pipeline Orchestrator (`runSyncCycle`)**:
   - Exercise stubbed GitHub metadata containing `open_issues_count` and `archived` (including missing values) and verify persistence onto `Repository` documents with zero additional HTTP calls.
   - Verify cross-Board `activePlacements` aggregation, deterministic sorting (`daily` → `weekly` → `monthly`, `all` before single languages, `rank` ascending), and `activePlacementsCapturedAt` stamping across a multi-Board cycle.
   - Verify the `refreshOffBoardBookmarkedRepositories` pass end-to-end: excludes already-refreshed on-board Repositories, prioritizes stalest `updatedAt` off-board bookmarked slugs up to `maxBookmarkRefreshesPerCycle`, updates `totalStars` / `forks` / `openIssues` / `isArchived` / `pushedAt`, clears expired `activePlacements: []`, tolerates individual GitHub fetch failures without aborting the cycle, and never injects unranked dates into `Trajectory`.
2. **Seam 2 — Shared Domain Projection Layer (`shared` package public exports)**:
   - **Observatory Pulse**: verify stars-gained-weighted `sharePct` and `starsGained` aggregation across All-languages Boards and graceful fallback to Rank Entry count share when total stars gained is zero.
   - **Trajectory**: verify real UTC+8 calendar-proportional `xRatio` spacing, `gapDaysFromPrevious` calculation across contiguous days and multi-day unranked gaps, and single-point projection behavior.
   - **Bookmarks**: verify `createBookmarkFromRankEntry`, zero-Emoji monochrome vector `iconName` definitions on `BOOKMARK_SHELF_DEFINITIONS`, and `topPlacementLabel` derivation when `activePlacementsCapturedAt` matches vs lags `latestCycleCapturedAt`.
   - **Read Markers**: verify optional `primaryLanguage` and `summary` preservation during Read Marker creation and merging.
   - **Search**: verify case-insensitive `buildHighlightedTextSegments` across multi-token queries, punctuation/special regex characters, non-matching text, and recent-search normalization/deduplication/8-item capping.
3. **Seam 3 — Launch Readiness & Compliance Audit (`audit:launch`)**:
   - Verify `repositories` declares both `idx_repositories_stars_id` and `idx_repositories_latest_ranked_id` consistently across the CloudBase index manifest and provisioning documentation.
   - Verify `theme.json` and `app.json` Light/Dark configuration validity (`darkmode: true`, valid `@` theme tokens, preserved literal `tabBar.list` icon paths, no `"style": "v2"`).
   - Verify ADR-0001 compliance across all Mini Program sources (zero `<web-view>`, zero `<textarea>`, zero forbidden AI strings, `"项目速览"` preserved) and main package size well under WeChat's 2 MB limit.
4. **Type Safety & Manual DevTools Verification**:
   - Run full workspace `pnpm build:shared`, sync built shared artifacts into the Mini Program npm directory, run `pnpm typecheck`, `pnpm test`, and `pnpm audit:launch`.
   - Manually verify in WeChat DevTools: live Light/Dark switching across all 5 pages and Canvas, collapsed/expanded Observatory Pulse & direct-to-detail beacons, sticky Board controls, full-width cards with quick bookmark and 5-second read-hide Undo bar, available-archive-dates bottom sheet & archive stepping, Repository Detail 4-metric deck / Active Placements / touch-scrubbable Trajectory / single copy banner, Bookmarks empty state & 5-second deferred-delete Undo bar, Search custom header / recent queries / dual sort / highlighting, and Me drag-to-reorder pinned languages / enriched Read Marker single-item unread recovery / `onReachBottom` pagination / native feedback button.

### Prior Art

- Pipeline orchestration tests follow the established fixture + stubbed ports + in-memory `RankingStore` pattern in the existing `runSyncCycle` Vitest suite.
- Shared domain tests follow the established pure-function Vitest suites for Board view models, Bookmarks, Read Markers, Trajectory, and Search.
- Packaging, index manifest, and compliance checks extend the existing `launch-readiness` Vitest suite.

## Out of Scope

- Automated WeChat Mini Program UI testing (`miniprogram-automator`) or visual screenshot diffing pipelines.
- New CloudBase NoSQL collections, CloudBase cloud functions, ICP-filed backend servers, or WeChat subscription-message push notifications.
- User-authored custom Bookmark folders, custom tags, or free-text personal notes (`<textarea>`), preserving ADR-0001 zero-UGC compliance.
- Rendering GitHub pages or raw README markdown inside `<web-view>` or adding GitHub OAuth sign-in.
- Injecting unranked days from off-board Bookmark star refreshes into 30-day **Trajectory** charts (Trajectory strictly reflects recorded ranked appearances).
- Canvas 2D share poster generation, rapid full-screen swipe triage decks, or cross-language topic constellation clusters.

## Further Notes

- **CloudBase Provisioning Follow-Up**: Because Search's "最近上榜" sort introduces `idx_repositories_latest_ranked_id` (`{ latestRankedAt: -1, _id: 1 }`) on `repositories`, the solo maintainer must create this composite index in the WeChat CloudBase console when deploying the updated Mini Program.
- **Pipeline Rate-Limit Budget**: With twice-daily sync runs (`08:00` and `20:00` UTC+8) and authenticated GitHub REST API limits (`5,000` requests/hour), capping off-board Bookmarked Repository refreshes at `150` per cycle keeps total per-run GitHub API usage well within quota even as Bookmark counts scale.
- **Supporting Audit & Plan Artifacts**: Detailed first-time user audit findings and file-level implementation mapping from this design session are preserved in the conversation artifacts (`first_time_user_ux_audit.md` and `implementation_plan.md`).
