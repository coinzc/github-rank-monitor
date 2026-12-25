# 01: Dual Light/Dark Theme, Monochrome Icons, Typography Floor & Plain-Language System

**What to build:** Establish a daylight-and-nighttime adaptive precision-instrument design system across the Mini Program so Readers get automatic WeChat Light/Dark theme switching (including live theme notifications for 2D Canvas views), WCAG AA contrast and a `22rpx` minimum typography floor (`28rpx` body) with ergonomic touch targets (`>= 72–88rpx`), crisp monochrome inline-SVG icons replacing all colorful system Emojis (including Tactical Shelf presets and the retitled "设置跟进分组" sheet), a reusable bottom Undo snackbar primitive, and aligned domain glossary terminology.

**Blocked by:** None (can start immediately)

**Status:** done

- [x] Parent spec: `.scratch/first-time-ux-and-fullstack-polish/spec.md`.
- [x] Native WeChat Light/Dark theming is enabled (`darkmode: true` with a coordinated theme variable manifest covering navigation bar, window background, and TabBar light/dark colors) while keeping literal TabBar icon paths compatible with existing launch-readiness checks and avoiding `"style": "v2"`.
- [x] The Mini Program app lifecycle subscribes to live WeChat theme changes and exposes a lightweight subscription hook so open 2D Canvas pages can redraw immediately when appearance flips between light and dark.
- [x] Global semantic style tokens brighten weak dark-mode secondary/muted inks to satisfy WCAG AA contrast (`>= 4.5:1`), add a cool-white daylight palette under `@media (prefers-color-scheme: light)` with synchronized TDesign variables, enforce `--fs-body: 28rpx`, `--fs-meta: 24rpx`, and `--fs-micro: 22rpx` (zero text under `22rpx`), and provide reusable ergonomic touch-target and `.undo-bar` snackbar primitives.
- [x] Reusable monochrome inline-SVG CSS mask icon classes (`currentColor`) replace colored system Emojis across shared Tactical Shelf definitions (`"bolt"`, `"tool"`, `"book"`, `"radar"`) and the Tactical Shelf action sheet (retitled "设置跟进分组" with plain-language copy and Light/Dark frosted styling).
- [x] Domain glossary documentation is updated to reflect the plain-language Tactical Shelf UI display label ("跟进分组", monochrome vector semantics instead of Emoji hardcoding) and to define **Active Placement** (`ActiveBoardPlacement`).
- [x] Automated verification passes cleanly (`pnpm build:shared`, shared npm sync, `pnpm typecheck`, `pnpm test`, and `pnpm audit:launch` validating the dual-theme configuration, ADR-0001 compliance, and `< 2 MB` main package size).
