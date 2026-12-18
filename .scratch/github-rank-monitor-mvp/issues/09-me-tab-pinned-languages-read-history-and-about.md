# 09: Me Tab — Pinned Language Preferences, Read Marker Management & About

**What to build:** Complete the third bottom tab (**Me**) so a **Reader** can personalize and reorder their pinned **Language Scopes** (synced via CloudBase `reader_preferences` and reflected immediately at the front of the Board language bar), review or bulk-clear their **Read Marker** history with confirmation, and read an About page explaining the data source and 2-hour update cadence.

**Blocked by:** 02: Multi-Period & Curated Language Scope Boards with Failure Isolation; 07: Read Markers, 7-Day Re-Surface Wake-Up & Board Unread Filtering

**Status:** ready-for-agent

- [ ] The **Me** tab provides a pinned **Language Scope** manager where a **Reader** can select, unpin, and reorder preferred mainstream languages, persisting changes silently to `reader_preferences` scoped by `_openid`.
- [ ] Returning to the Board tab immediately displays pinned **Language Scopes** first in the Reader's chosen order (with sensible defaults when no preferences are saved yet).
- [ ] The **Me** tab allows a **Reader** to inspect their recent **Read Marker** history (with navigation to Repository detail) and trigger a "Clear all read markers" action protected by a confirmation dialog that clears all records in `reader_read_markers` and updates Board read states immediately.
- [ ] An About section in the **Me** tab clearly communicates the GitHub Trending data source, 2-hour collection cadence, and UTC+8 archival rules using neutral, personal-Mini-Program-compliant wording.
- [ ] Vitest tests at the shared view-model seam verify pinned Language Scope ordering, deduplication, and fallback defaults.
