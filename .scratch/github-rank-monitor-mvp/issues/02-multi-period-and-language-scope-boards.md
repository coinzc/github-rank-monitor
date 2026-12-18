# 02: Multi-Period & Curated Language Scope Boards with Failure Isolation

**What to build:** Expand ranking collection, scheduling, and Board browsing from the single daily all-languages **Board** to all three **Periods** (`daily`, `weekly`, `monthly`) and the fixed curated set of `all` plus 15–20 mainstream **Language Scopes**. Automate collection on a 2-hour GitHub Actions schedule (plus manual dispatch) with per-Board failure isolation so a transient fetch or parse failure never wipes out an existing Board, and let a **Reader** switch Periods and Language Scopes smoothly on the Board tab.

**Blocked by:** 01: Walking Skeleton — Live Daily All-Languages Board

**Status:** ready-for-agent

- [x] The curated set of `all` plus 15–20 mainstream **Language Scopes** and the three **Periods** (`daily`, `weekly`, `monthly`) are defined once in the shared domain package and used consistently by both the pipeline and the Mini Program.
- [x] A sync cycle collects every tracked **Board** (`<period>:<languageScope>`) and updates each Board's `board_latest` and `repositories` records independently.
- [x] When fetching or parsing a single **Board** fails, its previously stored `board_latest` remains intact and untouched, while consecutive or threshold-breaching failures fail the workflow run so the maintainer is notified.
- [x] A GitHub Actions workflow runs the sync pipeline every 2 hours on a cron schedule and supports manual dispatch using GitHub Secrets (`GITHUB_TOKEN` and CloudBase Admin credentials).
- [ ] On the Board tab, a **Reader** can switch between `daily`, `weekly`, and `monthly` **Periods** and scroll/select any curated **Language Scope**, loading the matching `board_latest` document cleanly with loading feedback. *(Implemented and typechecked; awaiting WeChat DevTools manual check.)*
- [x] Vitest tests at the `runSyncCycle` seam verify multi-Board collection and prove that a single-Board fetch or parse failure preserves prior `board_latest` data without aborting healthy Boards.

## Comments

- Implemented 3 Periods × 18 curated Language Scopes (54 Boards), per-Board fetch/parse failure isolation, threshold breach detection (language-outer ordering so a broken Language Scope trips consecutive failure alerting), 2-hour GitHub Actions schedule, and Board tab Period/Language Scope selectors (`pnpm typecheck` and `pnpm test` 9/9 passing), followed by two-axis Standards & Spec review and fixes.
