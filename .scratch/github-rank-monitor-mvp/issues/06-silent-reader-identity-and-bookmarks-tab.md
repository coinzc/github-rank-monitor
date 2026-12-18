# 06: Silent Reader Identity, Bookmarks Tab & Instant Local Filtering

**What to build:** Enable seamless cross-device **Bookmark** persistence using silent WeChat `_openid` identity in CloudBase (`reader_bookmarks`), add a Bookmark toggle to the Repository detail page, and launch the **Bookmarks** bottom tab with instant in-memory keyword filtering and one-tap removal.

**Blocked by:** 05: Repository Detail Page, 30-Day Recorded Trajectory Chart & Sharing

**Status:** ready-for-agent

- [ ] A **Reader**'s Bookmarks hydrate silently in the background via `_openid`-scoped CloudBase queries with no login modal blocking initial browsing.
- [ ] A **Reader** can add or remove a **Bookmark** from the Repository detail page with immediate optimistic UI feedback and durable persistence in `reader_bookmarks`.
- [ ] The **Bookmarks** bottom tab lists saved **Repositories** in reverse chronological order of saving, displaying latest star count, Chinese **Brief** positioning (or description fallback), and whether the Repository is currently ranked on any live Board.
- [ ] Tapping a Bookmark navigates to its Repository detail page, and a one-tap remove action deletes it from the Bookmark list and CloudBase.
- [ ] Typing in the Bookmarks search bar filters saved Repositories instantaneously in memory across `owner/name`, primary language, technology tags, and Brief positioning with zero extra CloudBase read requests, including clear empty states for both "no bookmarks yet" and "no matches".
- [ ] Vitest tests at the shared view-model seam verify reverse-chronological Bookmark ordering and case-insensitive local keyword filtering across name, language, tags, and Brief positioning.
