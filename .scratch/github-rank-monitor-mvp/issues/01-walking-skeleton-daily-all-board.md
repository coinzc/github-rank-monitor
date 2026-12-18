# 01: Walking Skeleton — Live Daily All-Languages Board

**What to build:** Establish the full-stack TypeScript monorepo and deliver the thinnest end-to-end working path for the daily all-languages **Board**. A maintainer can execute a single sync cycle that fetches official GitHub Trending HTML and GitHub REST metadata, materializes the latest Board read model and Repository records into CloudBase, and passes automated end-to-end sync tests against recorded HTML fixtures and an in-memory store. A **Reader** can open the native WeChat Mini Program with zero login wall and browse the live daily all-languages **Board** with rank, Repository `owner/name`, primary language, total stars, Period stars gained, original description fallback, Snapshot timestamp, and pull-to-refresh.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [x] Monorepo workspace builds cleanly with strict TypeScript across the shared domain package, data collection pipeline, and native WeChat Mini Program client (using TDesign components and light-mode CSS custom properties).
- [x] A top-level sync orchestrator (`runSyncCycle`) accepts injected outer ports (GitHub Data Source, Ranking Store, Clock) and parses recorded GitHub Trending HTML fixtures into ordered **Rank Entry** records, including Repositories with missing descriptions and varied star count formats.
- [ ] Running a live sync cycle writes the daily all-languages **Board** into CloudBase (`board_latest` and `repositories`) idempotently via CloudBase Admin credentials without exposing any public write endpoint. *(Implemented; awaiting live CloudBase env credentials to run `pnpm sync`.)*
- [ ] Opening the Mini Program renders the live daily all-languages **Board** in a single `board_latest` read via `wx.cloud` with no login gate, displaying rank, `owner/name`, language, total stars, Period stars gained, description fallback, and latest **Snapshot** timestamp. *(Implemented; awaiting WeChat DevTools `Build npm` + preview against live CloudBase.)*
- [ ] Pull-to-refresh on the Board tab reloads the latest published `board_latest` document and handles loading and empty/error states gracefully. *(Implemented; awaiting WeChat DevTools manual check.)*
- [x] Vitest tests at the `runSyncCycle` seam pass deterministically using recorded HTML fixtures and an in-memory store.

## Comments

- Implemented walking skeleton across `shared/`, `pipeline/`, and `miniprogram/` (`pnpm typecheck` and `pnpm test` 5/5 passing), followed by two-axis Standards & Spec code review and fixes.
