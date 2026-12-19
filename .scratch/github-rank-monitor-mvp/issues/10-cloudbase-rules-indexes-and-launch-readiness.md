# 10: CloudBase Security Rules, Index Provisioning & Launch Readiness

**What to build:** Finalize production readiness for solo launch under a personal WeChat Mini Program entity by documenting and verifying CloudBase collection security rules, required database indexes, GitHub Actions Secrets setup, main-package size compliance (< 2 MB), personal Mini Program review constraints (ADR-0001), and a complete end-to-end verification run across the pipeline and WeChat DevTools.

**Blocked by:** 06: Silent Reader Identity, Bookmarks Tab & Instant Local Filtering; 08: In-App Search Across Collected Repositories; 09: Me Tab — Pinned Language Preferences, Read Marker Management & About

**Status:** ready-for-agent

- [ ] CloudBase collection security rules are documented and verified: ranking collections (`board_latest`, `snapshots`, `repositories`) are public-read and admin-write only; Reader collections (`reader_preferences`, `reader_bookmarks`, `reader_read_markers`) are strictly scoped to owner `_openid` read/write. *(Documented in `docs/cloudbase/security-rules.json` and `docs/launch-and-provisioning.md` using Custom Security Rules `{ read: true, write: false }` for ranking collections and built-in `仅创建者可读写` for Reader collections, verified by `pnpm audit:launch`; awaiting live CloudBase console verification.)*
- [x] Required CloudBase composite and single-field indexes for `snapshots`, `repositories`, and Reader collections are documented so historical date lookups and search stay fast and bounded.
- [x] A concise maintainer setup guide documents provisioning the CloudBase environment, configuring GitHub Actions Secrets (`TCB_ENV_ID`, `TCB_SECRET_ID`, `TCB_SECRET_KEY`, `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL`), and triggering the first sync run.
- [x] Mini Program production build passes strict TypeScript checks, keeps the main package safely below WeChat's 2 MB limit, contains zero `<web-view>` usages, zero GitHub OAuth flows, zero UGC inputs, and neutral editorial copy for **Briefs**.
- [ ] All Vitest suites pass cleanly, and a manual end-to-end acceptance checklist in WeChat DevTools and real-device preview confirms all three tabs, Repository detail, historical date picker, search, Bookmarks, Read Markers, clipboard copy, and WeChat sharing. *(All 8 Vitest files / 48 tests pass cleanly and the manual end-to-end acceptance checklist is documented in `docs/launch-and-provisioning.md`; awaiting manual execution in WeChat DevTools and real-device preview against live CloudBase.)*

## Comments

- Added `docs/cloudbase/security-rules.json`, `docs/cloudbase/indexes.json`, `docs/launch-and-provisioning.md`, root `README.md`, root `tsconfig.json`, upload-pruning settings in `project.config.json`, optional root `.env` loading in `pipeline/src/cli.ts`, and automated launch-readiness audit suite `tests/launch-readiness.test.ts` (`pnpm typecheck`, `pnpm test` 48/48, `pnpm audit:launch` 6/6 passing), followed by two-axis Standards & Spec code review and fixes.
