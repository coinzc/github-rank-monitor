# Board Telemetry Lenses and Watchlist Portfolio

Status: ready-for-agent

## Problem Statement

Now that the GitHub Rank Monitor ("星标雷达") MVP is live with twice-daily (`08:00` and `20:00` UTC+8) collection across 54 Boards, Readers encounter two high-friction gaps during everyday browsing and long-term curation:

1. **Ranking confusion and lack of macro Board situational awareness**: Official GitHub Trending ordering reflects GitHub's composite short-window velocity and anti-gaming weights, so a Repository with `+753` stars gained frequently outranks one with `+1,926` stars gained. Without alternative sorting lenses or an inline explanation, Readers mistake valid native ordering for a bug. At the same time, scanning 25 individual Rank Entries gives no 3-second overview of total Board momentum, dominant programming languages, standout movers, or whether a ranked Repository is a brand-new breakout born days ago versus a multi-year veteran.
2. **Passive, static Bookmarks with wasted growth history**: Readers bookmark promising Repositories on impulse, yet the Bookmarks tab currently acts as a flat chronological archive that overwrites the original star count recorded at bookmark time with the latest star count. Readers lose the rewarding signal of how much a Repository has grown since they spotted it, and once a Bookmark list grows past a dozen Repositories, Readers have no zero-friction, compliant way to organize Repositories by follow-up intent (such as trying locally, using in production, or studying source code).
3. **Notch-device header alignment edge case**: On notch-screen devices or when viewport geometry initializes after module load, cached custom navigation metrics can place the custom masthead title over the system status bar clock instead of aligning horizontally with the WeChat capsule.

## Solution

Extend the Board and Bookmarks experiences using deterministic client-side telemetry and zero-cost metadata enrichment—requiring **zero additional LLM tokens, zero additional GitHub HTTP requests, zero new CloudBase collections, and zero free-text UGC**:

1. **Tri-Lens Board Telemetry, Observatory Pulse, and Repository Age (Proposal 1)**:
   - Persist `createdAt`, `pushedAt`, and `homepage` already returned by the existing GitHub REST Repository metadata endpoint into `Repository` records, and carry `createdAt` into materialized `board_latest` `RankEntry` items so newborn breakouts (`<= 30` days old) display a gold newborn badge (`✦ 建仓 N 天`) on both the Board and Repository Detail views.
   - Add an in-memory **Observatory Pulse** summary strip at the top of the Board displaying total Period stars gained across the active Snapshot, a multi-color top-language dominance bar (on All-languages Boards), and up to three clickable extreme beacons (Top Gain, Top Climber, Top Supernova) that jump directly to the matching Rank Entry.
   - Add a **Tri-Lens Sort Switcher** (`官方热度` / `增量峰值` / `超新星倍率`) with an optional lightweight explanation popover clarifying how native GitHub Trending order differs from raw Period gain and surge ratio, while preserving each Rank Entry's native official rank badge when viewing non-default lenses.
2. **Watchlist Portfolio Delta Telemetry and Zero-UGC Tactical Shelves (Proposal 4)**:
   - Preserve each Bookmark's baseline star count (`initialStars`, falling back seamlessly to the stored `totalStars` on legacy Bookmark records) and compute star growth and growth percentage since bookmark time whenever Bookmarks are enriched against `repositories`.
   - Upgrade the Bookmarks tab header into a **Portfolio Telemetry Deck** summarizing total locked Bookmarks, count currently ranked, and cumulative witnessed star gain, while honestly labeling the last observed ranked date for Bookmarks that are not currently ranked.
   - Add four fixed, zero-UGC preset **Tactical Shelves** (`⚡ 待试用`, `🛠 主力在用`, `📖 研读源码`, `✦ 持续观察`) assignable via a tap-only bottom action sheet, alongside shelf filter pills and multi-mode Bookmark sorting (by star delta since bookmark, bookmark recency, or total stars).
3. **Resilient Custom Masthead Alignment**:
   - Guard custom navigation metric calculation against premature module-load measurements and enforce safe status-bar clearance on page lifecycle entry so the brand lockup aligns cleanly with the native WeChat capsule across all devices.

## User Stories

### Board Tri-Lens Sorting and Official Order Clarity

1. As a Reader, I want the Board to default to GitHub's native ranking order ("官方热度") with the signature `1+2` podium intact, so that my familiar primary view remains consistent with official GitHub Trending.
2. As a Reader, I want a lightweight explanation popover near the sort selector explaining why a Repository with fewer Period stars gained can rank higher in official order, so that I immediately understand native ranking dynamics instead of suspecting a data bug.
3. As a Reader, I want to switch the active Board to "增量峰值" (descending Period stars gained) with zero network latency, so that I can see which Repositories accumulated the most stars in the current Period.
4. As a Reader, I want to switch the active Board to "超新星倍率" (descending Period surge ratio relative to prior total stars) with zero network latency, so that I can uncover small, early-stage Repositories experiencing explosive community growth before they become mainstream.
5. As a Reader, I want the surge ratio calculation to guard against small or zero prior star counts with a sensible floor, so that brand-new Repositories with tiny baselines do not produce broken or infinite percentages.
6. As a Reader, I want switching to "增量峰值" or "超新星倍率" to switch the Board from the `1+2` podium into a uniform ranked stream showing both the active lens position and the preserved native official rank badge (e.g., `官方 #11`), so that I never lose reference to GitHub's original rank.
7. As a Reader, I want each Rank Entry under the "超新星倍率" lens to highlight its Period surge ratio clearly, so that I immediately see why it surfaced near the top.
8. As a Reader, I want Tri-Lens sorting to compose cleanly with existing "仅看新星" (`newOnly`), "隐已读" (`hideRead`), Period switching, Language Scope switching, and historical archived Snapshots, so that all Board controls behave predictably together.

### Observatory Pulse Macro Telemetry

9. As a Reader, I want to see a compact Observatory Pulse strip near the top of the Board summarizing the total Period stars gained across all Rank Entries in the active Snapshot, so that I can gauge overall open-source activity in three seconds.
10. As a Reader viewing an All-languages Board, I want the Observatory Pulse strip to display a segmented chromatic language dominance bar showing the top three primary languages (plus an "其他" remainder) by Rank Entry share, so that I can tell at a glance which ecosystems dominate the current Snapshot.
11. As a Reader viewing an All-languages Board, I want tapping a tracked language segment in the language dominance bar to switch the active Board directly to that Language Scope, so that macro observation leads straight into focused exploration.
12. As a Reader viewing a single-language Board, I want the redundant language dominance bar to stay hidden while keeping total Period stars gained and standout beacons visible, so that vertical space is used efficiently.
13. As a Reader, I want the Observatory Pulse strip to surface clickable standout beacons for the Snapshot's Top Gain (`⚡ 增量王`), Top Climber (`🚀 跃升王`), and Top Supernova (`🔥 超新星`), so that I can jump straight to the most notable Repositories on the Board.
14. As a Reader viewing a Day-1 cold-start Snapshot or a Board with no positive rank climbers, I want the Top Climber beacon to be omitted automatically rather than showing a misleading zero or empty pill, so that every visible beacon carries real signal.
15. As a Reader, I want tapping a standout beacon in the Observatory Pulse strip to scroll smoothly to and briefly highlight the target Rank Entry card (clearing restrictive filters if that entry is currently filtered out), so that jumping to a highlight never silently fails.

### Repository Age Telemetry and Zero-Cost Metadata Enrichment

16. As a solo maintainer, I want the collection pipeline to extract `created_at`, `pushed_at`, and `homepage` from the existing GitHub REST Repository metadata response without making extra API calls, so that richer Repository telemetry costs zero additional GitHub rate-limit quota and zero LLM tokens.
17. As a Reader, I want any Rank Entry whose Repository was created within 30 days of the Snapshot capture time to display a subtle newborn badge (`✦ 建仓 N 天`), so that I can immediately tell brand-new open-source launches apart from established multi-year Repositories.
18. As a Reader viewing historical Repositories captured before this release (where `createdAt` is absent), I want the newborn badge to be omitted gracefully without errors or placeholder text, so that historical archives and older records remain clean.
19. As a Reader inspecting a Repository Detail page, I want to see the Repository's creation age and recent code push freshness when available, so that I can judge both maturity and active maintenance.
20. As a Reader inspecting a Repository Detail page that has an official `homepage` URL, I want the option to copy the official homepage URL to my clipboard alongside the GitHub repository URL (without using `<web-view>`), so that I can easily visit documentation or demo sites on desktop while staying compliant with personal Mini Program rules.

### Watchlist Portfolio Delta Telemetry

21. As a Reader, I want every newly created Bookmark to record its baseline star count (`initialStars`) at the exact moment I lock it, so that future star growth can be measured accurately from when I discovered the Repository.
22. As a Reader with existing Bookmarks saved before this release, I want my legacy Bookmarks to automatically treat their originally saved `totalStars` snapshot as `initialStars` without any manual migration, so that I immediately see star gains accrued since I saved them.
23. As a Reader opening the Bookmarks tab, I want to see a Portfolio Telemetry Deck at the top summarizing total locked Bookmarks, how many are currently ranked, and the cumulative star gain witnessed across my Bookmarks since I locked them, so that revisiting my saved list feels rewarding.
24. As a Reader, I want each Bookmark card whose Repository has gained stars since I bookmarked it to display a clear growth badge (e.g., `自收藏 ▲ +3.8k (+185%)`), so that I can spot which saved Repositories are taking off.
25. As a Reader, I want minor star fluctuations where current stars dip slightly below `initialStars` to clamp delta cleanly to zero rather than showing confusing negative gains, so that growth badges stay noise-free.
26. As a Reader viewing a Bookmark that is not currently ranked on any Board, I want the card to transparently show the last observed ranked date (`截至最近上榜 MM-DD`) rather than implying real-time polling of unranked Repositories, so that data freshness is always honest.

### Zero-UGC Preset Tactical Shelves and Watchlist Organization

27. As a Reader, I want to organize my Bookmarks into four built-in preset Tactical Shelves—`⚡ 待试用` (`try`), `🛠 主力在用` (`in-use`), `📖 研读源码` (`study`), and `✦ 持续观察` (`watch`, default)—using tap-only selection with zero text typing, so that curating my watchlist is effortless on mobile and 100% compliant with personal Mini Program rules.
28. As a Reader, I want tapping a Bookmark card's shelf chip to open a bottom action sheet showing the four preset shelves with concise descriptions, so that I can reclassify any Bookmark in two taps.
29. As a Reader, I want changing a Bookmark's shelf to update the UI optimistically, sync to my `_openid`-scoped CloudBase Bookmark document while preserving `initialStars` and `bookmarkedAt`, and roll back with an error toast if the network request fails, so that shelf updates feel instant and never corrupt baseline history.
30. As a Reader, I want horizontal shelf filter pills with live counts (`全部`, `⚡ 待试用`, `🛠 主力在用`, `📖 研读源码`, `✦ 持续观察`) in the Bookmarks tab that combine seamlessly with instant local keyword filtering, so that I can focus on my "待试用" queue or search within a single shelf.
31. As a Reader, I want to switch Bookmark sorting between "按涨幅" (highest star gain since bookmark), "按时间" (most recently bookmarked), and "总星标" (highest total stars), so that I can either track my fastest-growing picks or inspect recent additions.
32. As a Reader inspecting a bookmarked Repository on the Repository Detail page, I want to see and optionally switch its assigned Tactical Shelf without navigating back to the Bookmarks tab, so that I can classify a Repository right after reading its Brief.
33. As a Reader, I want removing and re-bookmarking a Repository to start a fresh Bookmark baseline (`initialStars` and `bookmarkedAt`) with the default `"watch"` shelf, so that re-locked Repositories reflect the new tracking point.

### Custom Masthead Alignment Resilience

34. As a Reader using a notch-screen iPhone or switching device profiles in WeChat DevTools, I want the custom polar masthead brand lockup on every custom-nav page to clear the system status bar clock and align horizontally with the WeChat capsule, so that the header never overlaps system indicators.

## Implementation Decisions

### Domain Vocabulary and Compliance Guardrails

- Strictly preserve canonical terminology from `GLOSSARY.md` (`Repository`, `Period`, `Language Scope`, `Board`, `Snapshot`, `Baseline Snapshot`, `Rank Entry`, `Brief`, `Trajectory`, `Reader`, `Bookmark`, `Read Marker`).
- Preserve all personal WeChat Mini Program compliance boundaries from ADR-0001:
  - Zero `<web-view>` tags (even for optional `homepage` URLs—clipboard copy only).
  - Zero `<textarea>` or custom user-authored folder/note text inputs for Tactical Shelves (closed four-value enum only).
  - Zero overt AI branding in new telemetry labels, popovers, or shelf copy.
- Preserve ADR-0002 and ADR-0004 constraints:
  - Zero new CloudBase collections and zero new database indexes required; all new Board telemetry is served from the existing single `board_latest` read, and all new Bookmark telemetry is served from the existing `_openid`-scoped `reader_bookmarks` hydration and `repositories` enrichment flow.
  - Zero additional DeepSeek/LLM calls and zero additional GitHub HTTP requests.

### Shared Domain Extensions

- **Repository and Rank Entry Metadata**:
  - Extend `Repository` with optional fields `createdAt?: string | null`, `pushedAt?: string | null`, and `homepage?: string | null`.
  - Extend `RankEntry` with optional `createdAt?: string | null` so newborn badges render directly from `board_latest` and archived `snapshots` without extra reads.
- **Board Tri-Lens Sorting and Observatory Pulse**:
  - Add pure projection functions in the shared domain package for:
    - `BoardSortMode` (`"official" | "starsGained" | "surgeRatio"`), deterministic surge ratio calculation `starsGained / Math.max(totalStars - starsGained, 100)`, and `sortProjectedRankEntries`.
    - `computeObservatoryPulse(entries, options)` returning `totalStarsGained`, `languageShares` (top 3 languages + remainder, scoped to `languageScope === "all"`), and standout beacon slugs/values (`topGain`, `topClimber`, `topSupernova`).
    - `computeRepositoryAgeDays(createdAt, referenceTime)` returning integer age in days (clamped to `>= 1` for Repositories created within the same 24-hour window, or `null` when absent/invalid/future-skewed) and `isNewbornRepository` (`<= 30` days).
- **Bookmark Watchlist Portfolio and Tactical Shelves**:
  - Extend `Bookmark` and `EnrichedBookmark` with backward-compatible fields (decision shape validated in the interactive prototype):
    ```ts
    export type BookmarkShelf = "watch" | "try" | "in-use" | "study";
    export type BookmarkSortMode = "recent" | "delta" | "stars";

    export interface Bookmark {
      // existing fields preserved verbatim
      readonly initialStars?: number;
      readonly shelf?: BookmarkShelf;
    }

    export interface EnrichedBookmark extends Bookmark {
      readonly isCurrentlyRanked: boolean;
      readonly initialStars: number;
      readonly shelf: BookmarkShelf;
      readonly starsDeltaSinceBookmark: number;
      readonly starsGrowthPct: number | null;
      readonly latestRankedAt: string | null;
    }

    export interface BookmarkPortfolioSummary {
      readonly totalCount: number;
      readonly rankedCount: number;
      readonly totalWitnessedStarsDelta: number;
      readonly shelfCounts: Readonly<Record<BookmarkShelf, number>>;
    }
    ```
  - Update `createBookmarkFromRepository` to initialize `initialStars: repository.totalStars` and `shelf: "watch"` (allowing an explicit shelf override).
  - Update `mergeBookmarksWithRepositories` to resolve `baselineStars = bookmark.initialStars ?? bookmark.totalStars`, compute `starsDeltaSinceBookmark = Math.max(0, latestStars - baselineStars)` and `starsGrowthPct`, normalize missing `shelf` to `"watch"`, and attach `latestRankedAt` from the merged `Repository`.
  - Add pure helpers `filterBookmarksByShelfAndKeyword`, `sortEnrichedBookmarks`, and `summarizeBookmarkPortfolio`.

### Collection Pipeline Metadata Propagation

- Extend the GitHub repository metadata port and HTTP adapter to extract `created_at`, `pushed_at`, and sanitized `homepage` (trimmed non-empty HTTP/HTTPS string or `null`) from the existing `GET /repos/{owner}/{name}` response payload.
- Thread `createdAt`, `pushedAt`, and `homepage` through `runSyncCycle` into `Repository` persistence (falling back to existing stored values if a cycle's metadata fetch temporarily fails) and include `createdAt` on each materialized `RankEntry` written to `board_latest` and `snapshots`.

### Mini Program Client Services and UI

- **Navigation Metrics Guard**:
  - Remove brittle module-load locking in the custom navigation metrics helper so live `wx.getWindowInfo()` + `wx.getMenuButtonBoundingClientRect()` measurements are read cleanly on `onLoad` and `onShow`, enforcing `navTopPx = Math.max(rect.top, statusBarHeightPx + 4)` whenever capsule metrics report a top offset above the status bar.
- **Board Page (Proposal 1)**:
  - Add the compact **Observatory Pulse** card directly above the feed (combining total Period stars gained, scan timestamp, language dominance bar on All-languages Boards, and up to three clickable beacons with smooth `wx.pageScrollTo` targeting and a brief highlight pulse).
  - Add the **Tri-Lens Sort Switcher** (`官方热度` / `增量峰值` / `超新星倍率`) and toggleable official-order explanation popover in the HUD control region.
  - Keep `1+2` Bento Podium active exclusively when `sortMode === "official"` with no active filters; switch to uniform telemetry stream cards with preserved `官方 #NN` badges and surge ratio indicators under alternative lenses.
  - Render the subtle `✦ 建仓 N 天` gold badge on newborn Rank Entries (`<= 30` days).
- **Repository Detail Page**:
  - Render creation age / latest push metadata pills when available, optional one-tap `homepage` clipboard copy when present, and a Tactical Shelf chip next to the active Bookmark control when the Repository is bookmarked.
- **Bookmarks Service and Bookmarks Page (Proposal 4)**:
  - Preserve `initialStars` and `shelf` in local hydration/overlay caches and add `updateBookmarkShelf(slug, shelf)` updating the existing `_openid`-scoped CloudBase document via `.doc(id).update({ data: { shelf } })` without mutating `initialStars` or `bookmarkedAt`.
  - Upgrade the Bookmarks masthead with the three-cell recessed **Portfolio Telemetry Deck** (`已锁定星标`, `今日在榜`, `累计见证涨星`), preset shelf filter pills, three-way sort toggle (`按涨幅` / `按时间` / `总星标`), per-card growth badges (`自收藏 ▲ +X`), honest `截至最近上榜 MM-DD` labeling for unranked items, and the frosted 2×2 **Tactical Shelf** bottom action sheet.

## Testing Decisions

### What Makes a Good Test

- Tests must verify external behavior at module boundaries rather than private helper structure, CSS classes, or internal state shapes.
- All new calculations (Tri-Lens sorting, surge ratio flooring, Observatory Pulse aggregation, Repository age thresholding, Bookmark baseline preservation, star delta clamping, shelf filtering/sorting, and pipeline metadata propagation) must be exercised with deterministic inputs and simulated clocks so refactoring internals never causes false test failures.

### Testing Seams and Covered Modules (Reusing Existing Seams Only)

No new test harnesses or brittle UI automation frameworks are introduced; all automated verification attaches to the three existing high-level seams:

1. **Seam 1 — Data Sync Pipeline Orchestrator (`runSyncCycle`)**:
   - Extend the existing pipeline test suite with stubbed GitHub metadata carrying `created_at`, `pushed_at`, and `homepage` (as well as missing/null/blank values).
   - Verify end-to-end that `createdAt`, `pushedAt`, and sanitized `homepage` persist on `Repository` documents, `createdAt` materializes onto `board_latest` and `snapshots` `RankEntry` items, and existing metadata is preserved when a subsequent cycle's metadata fetch fails.
2. **Seam 2 — Shared Domain Projection Layer (`shared`)**:
   - Extend the existing Board view-model and Bookmarks Vitest suites to verify:
     - Tri-Lens sorting (`official`, `starsGained`, `surgeRatio`) including tie-breaking, zero/tiny prior star floor handling (`Math.max(totalStars - starsGained, 100)`), and composition with `newOnly` and `hideRead`.
     - Observatory Pulse computation: total stars gained, Top-3 + remainder language dominance percentages summing cleanly, All-languages vs single-language scoping, beacon selection, and omission of `topClimber` during cold start or when no entry climbed.
     - Repository age day calculation and the 30-day newborn threshold across UTC+8 boundaries and missing/invalid timestamps.
     - Bookmark enrichment preserving `initialStars` for both new and legacy documents (missing `initialStars` falls back to stored `totalStars`), clamping negative star dips to zero, calculating growth percentage, defaulting missing `shelf` to `"watch"`, summarizing portfolio counts and cumulative witnessed star gain, and combining shelf filters, keyword search, and all three Bookmark sort modes.
3. **Seam 3 — Launch Readiness and Compliance Audit (`audit:launch`)**:
   - Re-run the existing compliance and bundle audit suite to confirm zero `<web-view>`, zero `<textarea>`, zero forbidden AI terms across all modified Mini Program files, unchanged 6-collection CloudBase security rules and indexes manifests, and active main package bytes remaining well below WeChat's 2 MB cap.
4. **Manual Client Verification**:
   - Verify strict workspace TypeScript compilation (`pnpm typecheck`) and inspect Board Tri-Lens switching, Observatory Pulse beacon scrolling, Bookmarks Portfolio Deck and Tactical Shelf action sheet, and notch-device masthead alignment in WeChat DevTools.

### Prior Art

- Pipeline tests follow the established fixture + stubbed ports + in-memory store pattern in the existing `runSyncCycle` Vitest suite.
- Domain tests follow the established pure-function Vitest suites for Board view models, Read Markers, Bookmarks, and Signal Spectrum projection.
- Compliance verification reuses the existing launch-readiness Vitest audit suite.

## Out of Scope

- **Proposal 2**: 60-second Rapid Triage Deck ("新星巡航速阅舱") full-screen swipe/card triage workflow (deferred to a separate spec).
- **Proposal 3**: Cross-language Topic Constellations ("技术星团"), search dual-sort indexing (`latestRankedAt`), and Repository Detail sibling recommendations (deferred to a separate spec).
- **Proposal 5**: Canvas 2D share posters and multi-format desktop handoff clipboard sheets (`git clone` / Markdown brief templates) (deferred to a separate spec).
- User-authored custom Bookmark folder names, custom free-text tags, or personal notes (`<textarea>`) on Bookmarks (deliberately excluded to uphold ADR-0001 zero-UGC compliance).
- Polling unranked Bookmarked Repositories outside GitHub Trending Snapshots solely to refresh their live star counts.
- CloudBase cloud functions, new NoSQL collections, new composite database indexes, or WeChat subscription message push notifications.
- Automated WeChat Mini Program UI testing (`miniprogram-automator`).

## Further Notes

- **Visual Design References**: Approved visual references for this spec live in the conversation artifacts for Proposal 1 (Tri-Lens & Observatory Pulse mockup) and Proposal 4 (Watchlist Portfolio & Tactical Shelf interactive prototype).
- **Domain Glossary Follow-Up**: Because this spec introduces three recurring product concepts—**Observatory Pulse**, **Sort Lens** (`official` / `starsGained` / `surgeRatio`), and **Tactical Shelf** (`watch` / `try` / `in-use` / `study`)—consider capturing them in `GLOSSARY.md` during implementation or via `/domain-modeling` so all future tickets share exact terminology.
- **ADR Alignment**: Fully aligns with ADRs `0001` through `0004` with zero contradictions and zero CloudBase console re-provisioning required before shipping.
