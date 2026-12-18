# 07: Read Markers, 7-Day Re-Surface Wake-Up & Board Unread Filtering

**What to build:** Deliver the complete **Read Marker** lifecycle so a **Reader** never loses track of what they have already inspected on fast-moving Boards. Opening a Repository detail page or explicitly marking a Rank Entry as read persists `lastReadAt` per Reader and Repository in CloudBase (`reader_read_markers`); read items appear visually muted on Boards or disappear when "Hide read" is toggled; and any previously read Repository that re-enters a Board as a new entry more than 7 days later automatically re-surfaces as unread.

**Blocked by:** 05: Repository Detail Page, 30-Day Recorded Trajectory Chart & Sharing

**Status:** ready-for-agent

- [ ] Opening a Repository detail page or triggering an explicit "Mark as read" action on a **Rank Entry** creates or updates a **Read Marker** (`lastReadAt`) in `reader_read_markers` scoped to the Reader's `_openid`; passive scrolling never marks Repositories as read. *(Implemented with per-slug write serialization and detail-page confirmation pill; awaiting WeChat DevTools manual check.)*
- [ ] When a Repository has an active **Read Marker**, it renders visually muted on the Board when "Hide read" is off, and is filtered out completely when "Hide read" is enabled (combining cleanly with "New entries only"). *(Implemented and typechecked; awaiting WeChat DevTools manual check.)*
- [x] If a previously read Repository re-enters a **Board** as a new entry more than 7 days after its `lastReadAt` timestamp, it automatically evaluates as unread and highlights normally again.
- [ ] Optimistic local state updates immediately on tap and syncs silently to CloudBase so toggling filters or navigating back from a detail page reflects the updated Read Marker without jarring full-list reloads. *(Implemented with separated hydrated/confirmed/pending cache layers; awaiting WeChat DevTools manual check.)*
- [x] Vitest tests at the shared view-model seam cover explicit Read Marker creation/update, boundary behavior at <= 7 days vs > 7 days on new-entry re-appearance, and all filter combinations ("All", "New only", "Hide read", muted display state).

## Comments

- Implemented `ReadMarker` 7-day wake-up & Board view projection in `shared/src/read-markers.ts`, extracted shared CloudBase pagination/upsert helpers (`reader-store-utils.ts`), built race-safe `_openid`-scoped `read-marker-service.ts` (separated hydrated/confirmed/pending state + per-slug write serialization + 400-doc cap), wired Board muted UI / explicit "标为已读" / "隐藏已读" + "仅新上榜" filtering (using Snapshot `capturedAt` in historical mode), and decoupled detail-page automatic read recording + confirmation tag (`pnpm typecheck` and `pnpm test` 31/31 passing), followed by two-axis Standards & Spec review and fixes.
