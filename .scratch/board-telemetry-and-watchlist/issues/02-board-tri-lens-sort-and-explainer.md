# 02: Board Tri-Lens Sort Switcher & Official Order Explainer

**What to build:** Give Readers a zero-latency Tri-Lens Sort Switcher on the Board (`官方热度` / `增量峰值` / `超新星倍率`) plus a lightweight official-order explanation popover so they immediately understand why native GitHub Trending order can rank a lower-gain Repository above a higher-gain one and can switch lenses on the spot to inspect peak star gainers or high-surge early-stage breakouts without any extra database reads.

**Blocked by:** None (can start immediately)

**Status:** done

- [x] Parent spec: `.scratch/board-telemetry-and-watchlist/spec.md`.
- [x] Shared pure domain logic defines `BoardSortMode` (`"official" | "starsGained" | "surgeRatio"`), computes surge ratio deterministically as `starsGained / Math.max(totalStars - starsGained, 100)`, and projects sorted Rank Entries with deterministic tie-breakers (descending `starsGained`, then ascending native `rank`).
- [x] Tri-Lens sorting composes cleanly with `newOnly`, `hideRead`, Period switching, Language Scope switching, and historical archived Snapshots with zero extra CloudBase reads.
- [x] The Board defaults to `"official"` order with the existing `1+2` podium intact when no filters are active; switching to `"starsGained"` or `"surgeRatio"` transitions cleanly to a uniform ranked telemetry stream showing active lens rank (`01`, `02`, ...) alongside the preserved native official rank badge (`官方 #NN`) and clear surge ratio indicators under `"surgeRatio"`.
- [x] A compact toggleable explanation popover on the Board clarifies GitHub's native ranking factors (short-window velocity, recency decay, activity weighting, and anti-gaming adjustments) without any forbidden ADR-0001 AI branding terms and lets Readers jump straight to `"starsGained"` or `"surgeRatio"`.
- [x] Automated Vitest tests in the shared Board projection seam cover all three sort modes, floor-guarded surge ratios, tie-breaking, and composition with `newOnly` and `hideRead`, passing alongside `pnpm typecheck` and `pnpm audit:launch`.
