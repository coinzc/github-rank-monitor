# 04: Structured Chinese Brief Generation, 30-Day Cache & Non-Blocking Fallback

**What to build:** Enrich ranked **Repositories** with concise, structured Chinese **Briefs** generated from GitHub metadata and truncated README excerpts via a configurable OpenAI-compatible LLM endpoint, cached for 30 days per Repository, and displayed neutrally on Board cards ("项目速览 / 中文解读") while never letting LLM failures block timely Board updates.

**Blocked by:** 01: Walking Skeleton — Live Daily All-Languages Board

**Status:** ready-for-agent

- [ ] The pipeline fetches each **Repository**'s README excerpt (truncated to roughly 4,000 characters) alongside its GitHub metadata when no fresh **Brief** exists.
- [ ] An injected Brief Generator port calls an OpenAI-compatible chat completions endpoint configured through environment secrets (`LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL`), parses structured JSON output (one-line positioning, 2–4 core highlights, typical use cases, technology tags), and rejects malformed payloads.
- [ ] Valid **Briefs** are persisted on `repositories` with a `generatedAt` timestamp and reused across all Boards and Periods for 30 days without re-calling the LLM; expired Briefs refresh automatically when the Repository next appears.
- [ ] LLM timeouts, HTTP errors, rate limits, or malformed outputs are logged and skipped non-blockingly so the **Board** still publishes on time with the Repository's original GitHub description as fallback, and missing Briefs backfill automatically on the next sync cycle.
- [ ] `board_latest` embeds each Repository's Chinese **Brief** one-line positioning, and Board cards render it cleanly with neutral editorial copy (avoiding overt "AI generation" branding per ADR-0001).
- [ ] Vitest tests at the `runSyncCycle` seam prove 30-day Brief cache reuse, post-30-day refresh, malformed/timeout fallback without blocking Board publication, and automatic backfill on a subsequent sync cycle.
