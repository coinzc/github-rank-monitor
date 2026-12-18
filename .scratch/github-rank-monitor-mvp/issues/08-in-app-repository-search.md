# 08: In-App Search Across Collected Repositories

**What to build:** Add an in-app search experience accessible from the Board tab header so a **Reader** can rediscover any previously collected **Repository** by `owner/name`, primary language, technology tags, or Chinese **Brief** one-line positioning through debounced, paginated CloudBase queries, and jump straight into its Repository detail page.

**Blocked by:** 05: Repository Detail Page, 30-Day Recorded Trajectory Chart & Sharing

**Status:** ready-for-agent

- [x] The sync pipeline maintains normalized lowercase search fields/tokens on `repositories` (covering `owner/name`, primary language, technology tags, and Brief positioning) so collected Repositories are efficiently queryable in CloudBase NoSQL.
- [ ] Tapping the search entry on the Board tab opens the search experience where input is debounced before issuing CloudBase queries. *(Implemented with 350ms debounce and debounce-window pagination guard; awaiting WeChat DevTools manual check.)*
- [ ] Search queries are paginated and capped at 20–30 results per page with "load more" support, matching against `owner/name`, primary language, tags, and Chinese **Brief** positioning. *(Implemented with 20-doc CloudBase client cap and deterministic `totalStars` + `_id` ordering; awaiting WeChat DevTools manual check.)*
- [ ] Search displays clear initial, loading, empty-result, and error states, and tapping any result opens its **Repository** detail page. *(Implemented and typechecked; awaiting WeChat DevTools manual check.)*
- [x] Vitest tests verify search token normalization during sync and query input/pagination boundary handling in the shared logic.

## Comments

- Implemented `buildRepositorySearchIndex`, `normalizeSearchQuery`, and pagination helpers in `shared/src/search.ts`, wired `searchText` + `searchTokens` generation into `runSyncCycle`, built `search-service.ts` (20-doc CloudBase cap + deterministic tie-breaking sort), dedicated `pages/search/` with 350ms debounce, race-safe load-more pagination, and Board tab search entry (`pnpm typecheck` and `pnpm test` 35/35 passing), followed by two-axis Standards & Spec review and fixes.
