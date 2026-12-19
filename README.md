# GitHub Rank Monitor

A personal-entity WeChat Mini Program for continuously monitoring GitHub Trending **Boards** across daily, weekly, and monthly **Periods** and 18 curated **Language Scopes**, backed by a scheduled 2-hour GitHub Actions pipeline and WeChat CloudBase NoSQL.

## Workspace Structure

- [`shared/`](./shared): Pure TypeScript domain models, UTC+8 calendar helpers, **Baseline Snapshot** diffing, 30-day **Trajectory** projection, **Bookmark** filtering, **Read Marker** evaluation, search query normalization, and pinned **Language Scope** ordering.
- [`pipeline/`](./pipeline): Node.js 22 collection pipeline (`runSyncCycle`), GitHub Trending HTML parser, GitHub REST metadata/README adapter, OpenAI-compatible **Brief** generator, and CloudBase Admin SDK store adapter.
- [`miniprogram/`](./miniprogram): Native TypeScript + TDesign WeChat Mini Program (**Board**, **Bookmarks**, **Me**, **Repository Detail**, and **Search** pages).
- [`docs/`](./docs): Architecture Decision Records ([`docs/adr/`](./docs/adr)), CloudBase security rules & index manifests ([`docs/cloudbase/`](./docs/cloudbase)), and the solo maintainer [Launch & Provisioning Guide](./docs/launch-and-provisioning.md).
- [`GLOSSARY.md`](./GLOSSARY.md): Canonical domain terminology.

## Common Scripts

```bash
pnpm install        # Install workspace dependencies
pnpm typecheck      # Build @github-rank-monitor/shared and typecheck all packages
pnpm test           # Run all Vitest suites (shared, pipeline, launch readiness)
pnpm audit:launch   # Run CloudBase manifest, ADR-0001 compliance, and 2 MB package checks
pnpm sync           # Run one pipeline sync cycle locally (requires .env credentials)
```

## Production Provisioning & Launch

See [`docs/launch-and-provisioning.md`](./docs/launch-and-provisioning.md) for CloudBase collection setup, security rules, database indexes, GitHub Actions Secrets, WeChat DevTools npm build steps, and the full manual acceptance checklist.
