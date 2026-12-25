# 03: Observatory Pulse Macro Strip & Standout Beacon Jumping

**What to build:** Add a compact, pure in-memory Observatory Pulse telemetry card at the top of the Board so Readers get a 3-second macro view of the active Snapshot—total Period stars gained, a clickable Top-3 chromatic language dominance spectrum bar on All-languages Boards, and up to three standout jump beacons (`⚡ 增量王`, `🚀 跃升王`, `🔥 超新星`) that scroll directly to and briefly highlight the corresponding Rank Entry card.

**Blocked by:** 02: Board Tri-Lens Sort Switcher & Official Order Explainer

**Status:** done

- [x] Parent spec: `.scratch/board-telemetry-and-watchlist/spec.md`.
- [x] Shared pure domain logic computes `ObservatoryPulse` from the active Snapshot's full `entries` (before `newOnly` / `hideRead` hiding): total Period stars gained, Top-3 primary languages + `"其他"` dominance shares summing cleanly to 100% (scoped to All-languages Boards), and standout beacon targets (`topGain`, `topClimber`, `topSupernova` reusing the surge ratio calculation from Ticket 02).
- [x] `topClimber` is automatically omitted during Day-1 cold-start Snapshots or whenever no Rank Entry has a positive `rankDelta`; empty Snapshots hide the Observatory Pulse strip cleanly.
- [x] On All-languages Boards, the chromatic language dominance bar renders matching language colors and tapping any tracked Language Scope segment switches the active Board directly to that Language Scope; on single-language Boards, the redundant dominance bar stays hidden.
- [x] Tapping any standout beacon smoothly scrolls to and briefly highlights the matching Rank Entry card on the Board; if restrictive `newOnly` or `hideRead` filters currently hide that entry, the jump automatically clears blocking filters first so navigation never silently fails.
- [x] Automated Vitest tests in the shared Board projection seam verify total gain sums, language share rounding and scoping, cold-start climber suppression, and beacon tie-breaking, passing alongside `pnpm typecheck` and `pnpm audit:launch`.
