# 03: Baseline Snapshot Diffs, Streaks, 7-Day Archival & Historical Date Picker

**What to build:** Bring historical awareness to every **Board** across collection, archival, and UI. Anchor **Snapshots** to UTC+8 calendar boundaries so each **Rank Entry** computes rank delta, new-entry status, daily consecutive streak (or weekly/monthly cumulative appearances), and Day-1 cold-start suppression against its **Baseline Snapshot**. Automatically roll up 2-hour Snapshots older than 7 UTC+8 days into one permanent daily archive Snapshot (at/closest to 23:55 UTC+8), and let a **Reader** filter to new entries or pick any past UTC+8 date on the Board tab to inspect archived rankings.

**Blocked by:** 02: Multi-Period & Curated Language Scope Boards with Failure Isolation

**Status:** ready-for-agent

- [x] Every sync cycle persists **Snapshots** in CloudBase indexed by Board and UTC+8 date, marking the 23:55 UTC+8 (or final daily) Snapshot as the permanent daily archive and pruning non-archive 2-hour Snapshots older than 7 UTC+8 days.
- [x] Each **Rank Entry** computes rank movement and new-entry status against the prior period's **Baseline Snapshot** (previous UTC+8 day's final archive for daily, previous week's for weekly, previous month's for monthly), and suppresses rank deltas and new-entry badges during Day-1 cold start when no Baseline Snapshot exists.
- [x] Daily **Rank Entries** compute and display consecutive-day streaks, while weekly and monthly Rank Entries compute and display cumulative historical appearance counts.
- [ ] On the Board tab, a **Reader** sees clear rank delta, new-entry, and streak/appearance indicators, and can toggle a "New entries only" filter on the active Board. *(Implemented and typechecked; awaiting WeChat DevTools manual check.)*
- [ ] A **Reader** can choose a past UTC+8 date via the Board header date picker to inspect that date's archived **Snapshot**, sees an unmistakable historical-mode banner, and can return to live "Today" mode with one tap. *(Implemented and typechecked; awaiting WeChat DevTools manual check.)*
- [x] Vitest tests at the `runSyncCycle` seam cover multi-day simulated UTC+8 clocks: Day-1 cold start suppression, Baseline Snapshot deltas and new-entry flags, daily streaks vs weekly/monthly cumulative appearances, 23:55 UTC+8 archive marking, and >7-day fine-grained Snapshot pruning.

## Comments

- Implemented UTC+8 calendar boundaries and Baseline Snapshot rank metrics in `shared/`, fine-grained + daily archive Snapshot persistence and >7-day pruning in `pipeline/`, O(1) incremental `periodAppearances` counters on `repositories` (eliminating unbounded archive scans), and Board tab movement/streak badges, "New entries only" filter, and UTC+8 historical date picker (`pnpm typecheck` and `pnpm test` 15/15 passing), followed by two-axis Standards & Spec review and fixes.
