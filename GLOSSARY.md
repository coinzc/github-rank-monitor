# GitHub Rank Monitor

Tracks GitHub Trending repository rankings over time, capturing historical movements, Chinese summaries, and personal reading state for WeChat Mini Program readers.

## Language

### Ranking Data

**Repository**:
A public GitHub repository tracked by the product, uniquely identified by its `owner/name` slug.
_Avoid_: Project, repo, item

**Period**:
The time window of a **Board**: daily, weekly, or monthly.
_Avoid_: Range, timeframe, interval, span

**Language Scope**:
The programming language filter of a **Board**, either all languages or one of the curated mainstream languages tracked by the product.
_Avoid_: Tag, category, stack

**Board**:
A GitHub Trending repository ranking uniquely defined by a **Period** and a **Language Scope**.
_Avoid_: Leaderboard, chart, list, feed

**Snapshot**:
A point-in-time capture of a **Board**, holding its ordered **Rank Entry** records at collection time.
_Avoid_: Crawl, scrape, batch, version

**Baseline Snapshot**:
The anchor **Snapshot** used to compute rank movement and new-entry status for a **Board** (the previous UTC+8 day's final snapshot for daily, previous week's for weekly, previous month's for monthly; absent during Day-1 cold start).
_Avoid_: Previous snapshot, diff target, reference run

**Rank Entry**:
A single **Repository**'s placement within a **Snapshot**, recording its rank, movement relative to the **Baseline Snapshot**, new-entry status, streak (consecutive days on a daily **Board**, or cumulative appearances on weekly/monthly **Board**s), and stars gained during the **Period**.
_Avoid_: Row, card, ranking item, record

**Brief**:
A concise Chinese overview of a **Repository** covering its one-line positioning, core highlights, typical use cases, and technology tags, refreshed on a 90-day freshness window.
_Avoid_: Summary, translation, AI text, intro

**Trajectory**:
A bounded 30-day history of UTC+8 dates on which a **Repository** appeared in a **Snapshot**, recording its best rank and total stars for each recorded date without polling unranked days.
_Avoid_: Sparkline, timeseries, star log

**Sort Lens**:
One of three deterministic client-side ordering lenses applied to a **Board**—`official` (native GitHub Trending rank), `starsGained` (descending **Period** stars gained), or `surgeRatio` (descending **Period** surge ratio relative to prior stars with a 100-star floor)—always preserving each **Rank Entry**'s native official rank.
_Avoid_: Filter tab, ranking algorithm, custom sort

**Observatory Pulse**:
An in-memory macro telemetry strip computed from the active **Snapshot** of a **Board**, summarizing total **Period** stars gained, top primary language share on All-languages **Board**s, and up to three clickable standout beacons (Top Gain, Top Climber, Top Supernova).
_Avoid_: Dashboard banner, stats header, summary widget

**Active Placement**:
A cycle-verified record (`ActiveBoardPlacement`) of a **Board** (`boardKey`, `period`, `languageScope`) and `rank` where a **Repository** appeared during the latest sync cycle, paired with `activePlacementsCapturedAt` for client-side freshness verification.
_Avoid_: Current rank tag, live badge, hot slot

### Reader State

**Reader**:
A WeChat Mini Program user whose pinned **Language Scope** preferences, **Bookmark** list, and **Read Marker** history persist across sessions.
_Avoid_: Account, member, visitor

**Bookmark**:
A **Repository** explicitly saved by a **Reader** for later reference, preserving its baseline star count (`initialStars`) recorded at bookmark time and assigned to a **Tactical Shelf**.
_Avoid_: Star, favorite, like

**Tactical Shelf**:
One of four fixed, zero-UGC preset follow-up buckets (displayed in the UI as "跟进分组") assigned to a **Bookmark**—`try` ("待试用", monochrome vector icon `bolt`), `in-use` ("主力在用", `tool`), `study` ("研读源码", `book`), or `watch` ("持续观察", `radar`, default)—updated strictly through tap-only selection.
_Avoid_: Folder, custom tag, collection, category, note, 战术货架

**Read Marker**:
A record created when a **Reader** inspects or explicitly dismisses a **Repository**, storing the last-read timestamp; a **Repository** re-surfaces as unread if it enters a **Board** as a new entry more than 7 days after being read.
_Avoid_: Viewed flag, seen status
