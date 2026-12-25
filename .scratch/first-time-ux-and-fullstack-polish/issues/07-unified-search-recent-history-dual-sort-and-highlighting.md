# 07: Unified Search Masthead, Recent History, Dual-Sort Index & Keyword Highlighting

**What to build:** Unify Search visually and functionally with the rest of the Mini Program by adopting the custom polar masthead, adding local recent search history and transparent corpus-scope messaging, enabling dual server-side sorting ("总 Star 最高" vs "最近上榜" backed by a new CloudBase composite index) plus Language Scope filtering, highlighting matched query terms safely across results, and surfacing Read Marker, Bookmark, and quick-bookmark actions directly on Search cards.

**Blocked by:** 01: Dual Light/Dark Theme, Monochrome Icons, Typography Floor & Plain-Language System

**Status:** done

- [x] Parent spec: `.scratch/first-time-ux-and-fullstack-polish/spec.md`.
- [x] The CloudBase index manifest, provisioning documentation, and launch-readiness audit declare and verify the new `repositories` composite index `idx_repositories_latest_ranked_id` (`{ latestRankedAt: -1, _id: 1 }`) alongside `idx_repositories_stars_id` (zero new collections, upholding ADR-0004).
- [x] Shared Search logic provides pure, case-insensitive `buildHighlightedTextSegments(text, rawQuery)` (handling multi-token queries and special regex characters safely without HTML concatenation) and pure recent-search list normalization (trim, case-insensitive deduplication, cap at 8 entries).
- [x] The Search service extends `searchCollectedRepositories` to accept `{ sortBy: "stars" | "recentRanked", primaryLanguage?: string }` using the matching `repositories` index for server-side pagination, and persists/clears local recent searches via Mini Program storage.
- [x] The Search page enables custom navigation (`navigationStyle: "custom"`) with the unified polar masthead, adaptive back capsule, and "搜索收录仓库" header.
- [x] The idle Search view renders local "最近搜索" chips (with a one-tap clear action), cleanly titled "主流编程语言" and "热门技术方向" suggestions (removing `FREQ.01` / `FREQ.02`), and explicit corpus-scope guidance ("检索范围涵盖曾登上 GitHub Trending 的已收录仓库"); zero-result states provide clear recovery actions to clear active filters or try related terms.
- [x] Search results display a compact toolbar with loaded count, "总 Star 最高" / "最近上榜" sort toggle, and Language Scope filter; each result card safely highlights matched terms across `owner/name`, Brief/description, and tech tags, shows Read Marker, Bookmark, and latest-ranked-date indicators, and provides an inline quick-bookmark toggle.
- [x] Automated Vitest coverage on the shared Search seam and `launch-readiness` audit passes alongside `pnpm build:shared`, shared npm sync, `pnpm typecheck`, `pnpm test`, and `pnpm audit:launch`.
