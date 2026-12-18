# GitHub Rank Monitor MVP

Status: ready-for-agent

## Problem Statement

Developers in China who want to stay on top of emerging open-source work on GitHub face several everyday friction points on mobile:

1. Direct access to GitHub Trending from mobile WeChat workflows is slow or unreliable, making quick daily check-ins frustrating.
2. Official GitHub Trending pages show only a single point-in-time list with no memory of what changed since yesterday, which Repositories are newly entering a Board, how many consecutive days a Repository has stayed ranked, or which Repositories the Reader has already seen.
3. Most trending Repositories only provide terse English descriptions or long English README documents, creating high reading friction when scanning dozens of Repositories on a phone screen.
4. Personal WeChat Mini Programs face strict platform constraints (no `<web-view>` external links to GitHub, no ICP-free custom REST domains via `wx.request`, no casual GitHub OAuth flows, and strict scrutiny on UGC and overt AI-generation branding), making naive web-wrapper clones unshippable for a solo developer.

## Solution

Build **GitHub Rank Monitor**, a publicly launchable personal WeChat Mini Program backed by a scheduled GitHub Actions collection pipeline and WeChat CloudBase storage.

Every two hours, the pipeline collects official GitHub Trending Boards across daily, weekly, and monthly Periods and a curated set of mainstream Language Scopes, enriches each Repository with official GitHub metadata and README excerpts, generates structured Chinese Briefs with a 30-day cache window, compares each Snapshot against the prior-period Baseline Snapshot (anchored to UTC+8 day-end boundaries), and writes pre-aggregated latest-board documents plus historical Snapshots into CloudBase.

Inside the Mini Program, Readers browse Boards immediately with zero login friction, switch Periods and pinned Language Scopes, filter to new entries or unread discoveries, inspect historical Snapshots by date, search collected Repositories, manage a Bookmark list and Read Markers synced silently via their WeChat identity, and open high-density Repository detail views featuring structured Chinese Briefs, recorded-date ranking and star trajectory charts, one-tap GitHub URL copying, and native WeChat sharing.

## User Stories

### Board Browsing and Filtering

1. As a Reader, I want to open the Mini Program and immediately view the latest daily All-languages Board without a login wall, so that I can check trending open-source work in seconds.
2. As a Reader, I want to switch a Board's Period between daily, weekly, and monthly, so that I can move between immediate breakouts and sustained trends.
3. As a Reader, I want to switch between All languages and a curated list of 15 to 20 mainstream Language Scopes, so that I can focus on ecosystems relevant to my work.
4. As a Reader, I want my pinned Language Scopes to appear first in the top tab bar in my chosen order, so that my primary languages are always one tap away.
5. As a Reader, I want each Rank Entry on a Board to display its rank number, Repository `owner/name`, primary language, total stars, stars gained in the current Period, and the one-line positioning from its Chinese Brief, so that I can evaluate a Repository without opening every item.
6. As a Reader, I want each Rank Entry to clearly indicate whether the Repository is newly ranked ("new entry") and its rank delta relative to the Baseline Snapshot, so that I can spot surging Repositories at a glance.
7. As a Reader, I want each Rank Entry on a daily Board to show its consecutive-day streak, and on weekly or monthly Boards to show its cumulative historical appearances, so that I can distinguish flashes in the pan from durable momentum.
8. As a Reader, I want rank deltas and new-entry badges to stay hidden during the system's Day-1 cold start when no Baseline Snapshot exists yet, so that I am not flooded with misleading "new" labels.
9. As a Reader, I want to toggle a "New entries only" filter on the active Board, so that I can scan only Repositories that entered the Board relative to the Baseline Snapshot.
10. As a Reader, I want to toggle a "Hide read" filter on the active Board, so that I can focus exclusively on Repositories I have not yet inspected or dismissed.
11. As a Reader, I want read Rank Entries to appear visually muted when "Hide read" is off, so that I retain full ranking context while still spotting unread Repositories immediately.
12. As a Reader, I want to see the latest Snapshot collection timestamp on the Board header, so that I know how fresh the displayed data is.
13. As a Reader, I want to pull down to refresh the active Board, so that I can fetch the latest published Snapshot on demand.

### Historical Snapshots and In-App Search

14. As a Reader, I want to pick a past date on the Board page to inspect the historical Snapshot archived for that UTC+8 date, so that I can catch up on days I missed.
15. As a Reader, I want to clearly see when I am viewing a historical date rather than the live Board and return to "Today" with one tap, so that I never confuse archived rankings with current ones.
16. As a Reader, I want historical Board lookups to remain available indefinitely via daily archived Snapshots while recent 7-day data retains 2-hour granularity, so that I can revisit any past date without degrading app speed.
17. As a Reader, I want to search across collected Repositories from the Board tab by `owner/name`, programming language, technology tags, or Chinese Brief positioning, so that I can quickly rediscover a Repository I saw recently.
18. As a Reader, I want search input to be debounced and paginated, so that typing remains smooth and results load quickly.

### Repository Detail and Sharing

19. As a Reader, I want to tap any Rank Entry, search result, or Bookmark to open a dedicated Repository detail page, so that I can review the Repository thoroughly inside the Mini Program.
20. As a Reader, I want the detail page to display a structured Chinese Brief covering one-line positioning, core highlights, typical use cases, and technology tags, so that I can understand the Repository without reading a long English README on my phone.
21. As a Reader, I want the detail page to gracefully fall back to the Repository's original GitHub description when a Chinese Brief is temporarily unavailable, so that I can still inspect newly surfaced Repositories without waiting for delayed summaries.
22. As a Reader, I want the detail page to show key Repository metrics (total stars, forks, Period star gain, primary language, license, and latest ranked timestamp), so that I can judge maturity and adoption.
23. As a Reader, I want the detail page to render a lightweight trend chart showing the Repository's historical ranking positions and total stars across dates on which it appeared in Snapshots over the last 30 days, so that I can see its trajectory without bloated app bundle sizes.
24. As a Reader, I want a one-tap "Copy GitHub URL" button on the detail page with clear confirmation feedback, so that I can easily open the Repository later in a desktop browser or terminal despite personal Mini Program link restrictions.
25. As a Reader, I want to share a Repository detail page directly to WeChat friends or group chats with an informative share card title, so that I can recommend interesting open-source work inside WeChat.

### Reader State: Bookmarks, Read Markers, and Preferences

26. As a Reader, I want my personal state (pinned Language Scopes, Bookmarks, and Read Markers) to persist automatically across devices using silent WeChat authentication, so that I never lose my saved data or face an explicit registration form.
27. As a Reader, I want to add or remove a Bookmark from both the Repository detail page and the Bookmarks tab, so that I can maintain a personal reading list of Repositories.
28. As a Reader, I want my Bookmarks tab to list saved Repositories in reverse chronological order of saving, showing each Repository's latest stars, Chinese Brief positioning, and whether it is currently ranked, so that my reading list stays informative.
29. As a Reader, I want to filter my Bookmarks locally by keyword with instant response, so that I can locate a saved Repository immediately without waiting on network requests.
30. As a Reader, I want opening a Repository detail page or explicitly marking a Rank Entry as read to create or update a Read Marker for that Repository, so that accidental scrolling never marks unseen Repositories as read.
31. As a Reader, I want a previously read Repository to automatically re-surface as unread if it re-enters a Board as a new entry more than 7 days after my last Read Marker timestamp, so that major comebacks and new releases are never silently hidden from me.
32. As a Reader, I want a "Me" tab where I can customize and reorder my pinned Language Scopes, so that the Board tab reflects my personal technology focus.
33. As a Reader, I want to view my Read Marker history and clear all Read Markers with a confirmation prompt in the "Me" tab, so that I can reset my reading state whenever I want.
34. As a Reader, I want an About section in the "Me" tab explaining the data update cadence and data source, so that I understand how rankings and historical records are produced.

### Automated Collection Pipeline and Resilience

35. As a solo maintainer, I want a scheduled GitHub Actions workflow to run every 2 hours and collect all tracked Boards directly from GitHub Trending HTML and GitHub REST API, so that rankings stay fresh with zero server maintenance and no fragile third-party Trending API dependencies.
36. As a solo maintainer, I want a single Board fetch failure to preserve that Board's previous valid Snapshot and `board_latest` document rather than overwriting it with empty data, so that temporary GitHub hiccups never break the Mini Program for Readers.
37. As a solo maintainer, I want consecutive pipeline failures to fail the GitHub Actions run and trigger GitHub's native failure notifications, so that I am alerted quickly if GitHub changes its Trending HTML structure.
38. As a solo maintainer, I want the pipeline to fetch Repository metadata and a truncated README excerpt (up to roughly 4,000 characters) and generate structured Chinese Briefs via an OpenAI-compatible LLM endpoint configured through GitHub Secrets, so that I can switch low-cost models without rewriting code.
39. As a solo maintainer, I want each Repository's Brief to be cached for 30 days across appearances and Periods, so that repeated appearances incur zero extra LLM spend.
40. As a solo maintainer, I want LLM timeouts, rate limits, or malformed outputs to be logged and skipped for the current cycle while publishing the Board normally and backfilling missing Briefs on the next cycle, so that LLM outages never delay Board updates.
41. As a solo maintainer, I want the pipeline to anchor daily day-end archival and Baseline Snapshot selection to UTC+8 (23:55 UTC+8), collapse 2-hour Snapshots older than 7 days into one permanent daily archive Snapshot per Board, and keep storage growth bounded indefinitely, so that CloudBase stays within low-cost solo quotas.
42. As a solo maintainer, I want ranking collections to be public-read and admin-write only, and Reader collections to be strictly scoped to each Reader's `_openid`, with the pipeline writing directly through CloudBase Admin credentials stored in GitHub Secrets, so that no public write API needs to be exposed or secured.

## Implementation Decisions

### Monorepo and Language Architecture

- Organize the repository as a `pnpm` TypeScript monorepo containing three logical workspace units: a shared pure-TypeScript domain package, a Node.js 22 data collection pipeline package, and a native WeChat Mini Program TypeScript client.
- Follow the native Mini Program architecture decided in ADR-0003 using TDesign WeChat Mini Program components and a clean, high-density light developer aesthetic with CSS custom properties prepared for future dark-mode support.
- Enforce all personal WeChat Mini Program compliance boundaries from ADR-0001: no `<web-view>` external links, no full in-app README rendering, no GitHub OAuth, no UGC comments, and editorial presentation of Briefs ("项目速览 / 中文解读") rather than interactive AI branding.

### Shared Domain Package

- Define the canonical domain types matching `GLOSSARY.md`: `Period` (`daily | weekly | monthly`), `LanguageScope` (`all` plus the fixed curated set of 15–20 mainstream languages), `BoardKey`, `Repository`, `Brief`, `Snapshot`, `BaselineSnapshot`, `RankEntry`, `ReaderPreferences`, `Bookmark`, and `ReadMarker`.
- Centralize pure domain logic shared across pipeline and client:
  - Baseline Snapshot comparison computing rank delta, new-entry flag, Day-1 cold-start suppression, daily consecutive streak, and weekly/monthly cumulative appearance count.
  - UTC+8 calendar day/week/month boundary helpers and 7-day fine-grained-to-daily-archive rollup selection.
  - Read Marker evaluation implementing explicit read recording and the 7-day re-surface wake-up rule when a Repository re-enters a Board as a new entry.
  - Board filtering ("new entries only", "hide read", muted display state), pinned Language Scope ordering, local Bookmark keyword filtering, and 30-day sparse historical chart series projection (plotting only recorded Snapshot dates without fabricating missing days).

### Data Collection Pipeline and External Ports

- Run the pipeline on a 2-hour GitHub Actions cron schedule (plus manual `workflow_dispatch` support), executing a single top-level sync orchestrator (`runSyncCycle`) with four injected external boundary ports:
  - **GitHub Data Source**: fetches official GitHub Trending HTML per tracked Board and queries the GitHub REST API (authenticated via `GITHUB_TOKEN`) for canonical Repository metadata (total stars, forks, license, topics, description, default branch) and truncated README content (~4,000 characters).
  - **Brief Generator**: calls an OpenAI-compatible chat completions endpoint configured via environment secrets (`LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL`), requests structured JSON output (one-line positioning, 2–4 core highlights, typical use cases, technology tags), and validates the response schema before acceptance.
  - **Ranking Store**: abstracts all persistence reads and idempotent writes to CloudBase via the CloudBase Node Admin SDK authenticated with `TCB_ENV_ID`, `TCB_SECRET_ID`, and `TCB_SECRET_KEY`.
  - **Clock**: supplies current timestamps so UTC+8 cutoffs, Day-1 detection, 7-day archival, and 30-day Brief TTL are deterministic.
- Isolate errors per Board and per Repository:
  - If fetching or parsing one Board fails, preserve its previous `board_latest` and log the failure; mark the workflow run failed only when failure thresholds are breached so transient single-page glitches do not blank out data.
  - If Brief generation fails for a Repository, persist the Repository and publish the Board using its GitHub description as fallback; mark the Brief as pending so the next sync cycle retries automatically.
  - Reuse any existing valid Brief whose `generatedAt` is within 30 days; propagate refreshed metadata and Briefs into `board_latest` on each sync cycle.

### CloudBase Data Model and Security Rules

- Use CloudBase's built-in NoSQL document database per ADR-0002 and ADR-0004, separated into public-read/admin-write ranking collections and `_openid`-scoped Reader collections:
  - **`board_latest`** (public-read, admin-write): keyed by `boardKey` (`<period>:<languageScope>`). Stores the latest `capturedAt`, `baselineDate`, `isColdStart`, and the fully materialized ordered array of `RankEntry` items with embedded `Repository` metrics and `Brief` one-line positioning so the homepage renders in a single client read.
  - **`snapshots`** (public-read, admin-write): stores historical Snapshots indexed by `(boardKey, dateKey, isDailyArchive)` and `(boardKey, capturedAt)`. Snapshots within the last 7 UTC+8 days keep 2-hour records; Snapshots older than 7 days are pruned down to the single `isDailyArchive: true` record (captured at/closest to 23:55 UTC+8) per `(boardKey, dateKey)`.
  - **`repositories`** (public-read, admin-write): keyed by normalized `owner/name` slug. Stores canonical GitHub metadata, latest structured `Brief` with `generatedAt`, searchable lowercase tokens/fields (slug, primary language, tags, Brief positioning), and a bounded 30-day array (or indexed appearance log) of recorded ranked dates (`dateKey`, best daily rank, total stars, daily streak / appearance counters) powering the detail page trend chart without polling unranked Repositories.
  - **`reader_preferences`** (owner `_openid` read/write): stores the Reader's ordered list of pinned `LanguageScope` values.
  - **`reader_bookmarks`** (owner `_openid` read/write): stores saved `Repository` slugs with `bookmarkedAt` and lightweight cached display metadata (refreshed against `repositories` when loaded).
  - **`reader_read_markers`** (owner `_openid` read/write): stores `Repository` slug and `lastReadAt` per Reader, supporting single-item upsert and bulk clear.

### Mini Program Client Interactions

- **Zero-friction startup**: App launch loads `board_latest` for the default or locally cached primary Board immediately via `wx.cloud`, while Reader preferences, Bookmarks, and Read Markers hydrate silently in the background via `_openid`-scoped CloudBase queries.
- **Navigation**: Three bottom tabs (**Board**, **Bookmarks**, **Me**) plus a dedicated **Repository Detail** page (and optional search view triggered from the Board header).
- **Board tab**:
  - Top scrollable pinned-first Language Scope bar, Period segmented control (`daily` / `weekly` / `monthly`), quick filter pills ("All" / "New only" / "Hide read"), and a UTC+8 date picker to inspect archived Snapshots (with a clear banner and one-tap return to live mode).
  - Search bar triggers debounced, paginated queries against `repositories` (capped at 20–30 results per page) matching `owner/name`, language, tags, and Brief positioning.
  - Explicit "Mark as read" action on a Rank Entry or tapping into the detail page updates `reader_read_markers` optimistically and syncs to CloudBase.
- **Repository Detail page**:
  - Renders the structured Chinese Brief (or original GitHub description fallback), key metrics, Bookmark toggle, explicit Read Marker confirmation, one-tap GitHub URL copy (`wx.setClipboardData`), native WeChat share hook (`onShareAppMessage`), and a lightweight Canvas 2D trend chart (or subpackaged chart component to keep the main package safely below WeChat's 2 MB limit) plotting recorded Snapshot dates over the last 30 days.
- **Bookmarks tab**:
  - Displays Bookmarks in reverse chronological order with instant in-memory keyword filtering across name, language, tags, and Brief positioning, plus one-tap removal.
- **Me tab**:
  - Pinned Language Scope picker/reordering, Read Marker list and bulk clear with confirmation dialog, and About/update-cadence information.

## Testing Decisions

### What Makes a Good Test

- Tests must verify external behavior at module boundaries rather than internal helper structure or private implementation details.
- Tests should exercise real parsing, real diff/streak/archival calculations, and real read-state transitions against deterministic inputs (recorded HTML fixtures, stubbed LLM outputs, in-memory store, and controlled clock), so refactoring internal implementation never breaks passing tests unless user-visible behavior changes.

### Testing Seams and Covered Modules

1. **Seam 1 — Data Sync Pipeline Orchestrator (`runSyncCycle`)**:
   - Inject the four outer ports (GitHub Data Source backed by recorded GitHub Trending HTML fixtures + stub repo responses, Brief Generator stub, in-memory Ranking Store matching the CloudBase collection contract, and deterministic Clock).
   - Verify end-to-end sync behavior in Vitest:
     - Parsing valid GitHub Trending HTML fixtures across Periods and Language Scopes, including Repositories with missing descriptions or varying star formats.
     - Computing Baseline Snapshot rank deltas, new-entry flags, Day-1 cold-start suppression, daily consecutive streaks, and weekly/monthly cumulative appearances across multi-day simulated clocks.
     - Isolating single-Board fetch/parse failures without overwriting existing `board_latest` records.
     - Reusing cached Briefs within the 30-day TTL and refreshing expired Briefs.
     - Handling LLM timeouts, HTTP errors, and malformed JSON non-blockingly with fallback descriptions and automatic backfill on the next cycle.
     - UTC+8 23:55 daily archival marking and pruning of 2-hour Snapshots older than 7 days while preserving permanent daily archives.
     - Atomic materialization of `board_latest` and recorded-date trajectory entries on `repositories`.

2. **Seam 2 — Shared Reader State and View-Model Logic**:
   - Test the pure domain/view-model layer directly in Vitest without any WeChat runtime dependency:
     - Explicit Read Marker creation/update and the 7-day re-surface wake-up rule when a previously read Repository re-enters a Board as a new entry.
     - Board filtering combinations ("New only", "Hide read", muted read styling when visible).
     - Pinned Language Scope ordering with fallback defaults.
     - Local Bookmark reverse-chronological sorting and case-insensitive keyword filtering.
     - 30-day sparse historical chart projection confirming that unranked dates are omitted cleanly without synthetic interpolation errors.

3. **Client Verification Outside Automated Unit Tests**:
   - Native Mini Program UI (WXML/WXSS, TDesign components, Canvas 2D chart rendering, `wx.cloud` permission isolation, clipboard copy, and native WeChat sharing) is verified via strict TypeScript compilation checks and manual verification in WeChat DevTools and real-device preview. No fragile `miniprogram-automator` UI test harness is introduced.

### Prior Art

- This is a greenfield repository with no existing test suite. The Vitest setup, recorded GitHub Trending HTML fixtures, and in-memory Ranking Store introduced here will establish the baseline testing pattern for the project.

## Out of Scope

- Push notifications of any kind (WeChat one-time subscription messages, daily digest pushes, and external WeCom/Feishu/Bark webhooks — deferred to Phase 2).
- GitHub Trending Developer boards and custom self-calculated topic or star-velocity boards.
- Crawling all 100+ GitHub Trending languages beyond the curated 15–20 mainstream Language Scopes.
- Polling historical or unranked Repositories outside Trending Snapshots just to fill gaps in star charts.
- `<web-view>` embedded GitHub browsing, full in-app Markdown README rendering, and GitHub image proxying.
- GitHub OAuth login, PAT storage, or starring Repositories directly from the Mini Program.
- UGC features such as comments, upvotes, or community discussions.
- Multi-folder Bookmark organization or custom tags on Bookmarks.
- Full dark-mode styling implementation (CSS variables are prepared, while visual polish in MVP targets light mode).
- Automated Mini Program UI testing (`miniprogram-automator`).

## Further Notes

- **Domain & Architecture References**: Keep terminology strictly aligned with `GLOSSARY.md` and respect all constraints recorded in ADRs `0001` through `0004`.
- **Launch & Provisioning Prerequisites**: Before live deployment, the maintainer must provision a WeChat Mini Program AppID (personal entity), activate a CloudBase environment, create the required collections and database indexes/security rules, and configure GitHub Actions Secrets (`TCB_ENV_ID`, `TCB_SECRET_ID`, `TCB_SECRET_KEY`, `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL`).
- **WeChat Review Checklist**: Ensure UI copy refers to structured Chinese summaries neutrally (e.g., "项目速览 / 中文解读"), remove any dead `<web-view>` references, and keep the main package bundle well below WeChat's 2 MB limit.
