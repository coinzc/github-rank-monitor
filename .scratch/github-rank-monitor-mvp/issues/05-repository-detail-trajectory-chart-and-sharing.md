# 05: Repository Detail Page, 30-Day Recorded Trajectory Chart & Sharing

**What to build:** Deliver the dedicated **Repository** detail page inside the Mini Program so a **Reader** can inspect the full structured Chinese **Brief**, key repository metrics, a lightweight 30-day trajectory chart of recorded Snapshot appearances, one-tap GitHub URL copying, and native WeChat sharing—respecting all personal Mini Program constraints (no `<web-view>`, no full README renderer, main package safely under 2 MB).

**Blocked by:** 03: Baseline Snapshot Diffs, Streaks, 7-Day Archival & Historical Date Picker; 04: Structured Chinese Brief Generation, 30-Day Cache & Non-Blocking Fallback

**Status:** ready-for-agent

- [ ] The sync pipeline maintains a bounded 30-day history of recorded ranked dates (UTC+8 date key, best daily rank, total stars) on each **Repository** record solely from Trending **Snapshots**, without polling unranked historical Repositories.
- [ ] Tapping any **Rank Entry** on the Board tab navigates to the Repository detail page displaying the complete structured Chinese **Brief** (one-line positioning, core highlights, typical use cases, technology tags) or gracefully falling back to the original GitHub description when a Brief is pending.
- [ ] The detail page displays canonical metrics (total stars, forks, Period star gain, primary language, license, and latest ranked timestamp).
- [ ] A lightweight Canvas 2D (or subpackaged) trend chart renders historical rank and total star points strictly across dates with recorded Snapshots in the last 30 days, handling single-point or sparse histories cleanly while keeping the main package safely below WeChat's 2 MB budget.
- [ ] A one-tap "Copy GitHub URL" action copies `https://github.com/<owner>/<name>` to the clipboard with confirmation toast feedback, and `onShareAppMessage` produces an informative WeChat share card linking back to the Repository detail page.
- [ ] Vitest tests at the shared view-model seam verify 30-day sparse historical chart series projection, confirming unranked dates are omitted cleanly without synthetic interpolation errors.
