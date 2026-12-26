import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createCloudBaseRankingStore } from "./adapters/cloudbase-ranking-store.js";
import { createGitHubHttpDataSource } from "./adapters/github-http-data-source.js";
import { createOpenAiCompatibleBriefGenerator } from "./adapters/openai-compatible-brief-generator.js";
import type { BriefGenerator } from "./ports.js";
import {
  DEFAULT_MAX_BOOKMARK_REFRESHES_PER_CYCLE,
  runSyncCycle,
} from "./run-sync-cycle.js";

function loadOptionalRootEnv(): void {
  const envPath = resolve(dirname(fileURLToPath(import.meta.url)), "../../.env");
  if (existsSync(envPath) && typeof process.loadEnvFile === "function") {
    process.loadEnvFile(envPath);
  }
}

loadOptionalRootEnv();

function requireEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

function buildOptionalBriefGenerator(): BriefGenerator | undefined {
  const baseUrl = process.env.LLM_BASE_URL?.trim();
  const apiKey = process.env.LLM_API_KEY?.trim();
  const model = process.env.LLM_MODEL?.trim();

  if (!baseUrl && !apiKey && !model) {
    console.warn(
      "LLM_BASE_URL / LLM_API_KEY / LLM_MODEL not configured; skipping Chinese Brief generation.",
    );
    return undefined;
  }

  if (!baseUrl || !apiKey || !model) {
    console.warn(
      "Incomplete LLM configuration (require LLM_BASE_URL, LLM_API_KEY, LLM_MODEL); skipping Chinese Brief generation.",
    );
    return undefined;
  }

  return createOpenAiCompatibleBriefGenerator({ baseUrl, apiKey, model });
}

function parsePositiveIntEnv(name: string, fallback: number): number {
  const raw = process.env[name]?.trim();
  if (!raw) {
    return fallback;
  }
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function parseNonNegativeIntEnv(name: string, fallback: number): number {
  const raw = process.env[name]?.trim();
  if (!raw) {
    return fallback;
  }
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

async function main(): Promise<void> {
  const store = createCloudBaseRankingStore({
    envId: requireEnv("TCB_ENV_ID"),
    secretId: requireEnv("TCB_SECRET_ID"),
    secretKey: requireEnv("TCB_SECRET_KEY"),
  });

  const github = createGitHubHttpDataSource({
    token: process.env.GITHUB_TOKEN?.trim() || undefined,
  });

  const briefGenerator = buildOptionalBriefGenerator();
  const repositoryConcurrency = parsePositiveIntEnv("SYNC_REPO_CONCURRENCY", 5);
  const maxBriefGenerationsPerCycle = parseNonNegativeIntEnv(
    "MAX_BRIEFS_PER_CYCLE",
    20,
  );
  const maxBookmarkRefreshesPerCycle = parseNonNegativeIntEnv(
    "MAX_BOOKMARK_REFRESHES_PER_CYCLE",
    DEFAULT_MAX_BOOKMARK_REFRESHES_PER_CYCLE,
  );

  const result = await runSyncCycle(
    {
      github,
      store,
      briefGenerator,
      clock: { now: () => new Date() },
    },
    {
      repositoryConcurrency,
      maxBriefGenerationsPerCycle,
      maxBookmarkRefreshesPerCycle,
      onBoardProgress(event) {
        if (event.status === "synced") {
          console.log(
            `[${event.completedCount}/${event.totalCount}] ${event.boardKey}: ${event.entryCount} entries (${event.briefCount} briefs)`,
          );
        } else {
          console.warn(
            `[${event.completedCount}/${event.totalCount}] ${event.boardKey} FAILED: ${event.reason}`,
          );
        }
      },
    },
  );

  console.log(
    `Synced ${result.syncedBoards.length} boards (${result.failedBoards.length} board failures, ${result.briefFailures.length} brief skips, ${result.activePlacementFailures.length} active placement failures, ${result.refreshedBookmarkedRepositoryCount} off-board bookmarked Repository refreshes) at ${result.capturedAt}`,
  );

  for (const failure of result.failedBoards) {
    console.error(`Failed board ${failure.boardKey}: ${failure.reason}`);
  }

  for (const briefFailure of result.briefFailures) {
    console.warn(
      `Skipped Brief for ${briefFailure.slug}: ${briefFailure.reason}`,
    );
  }

  for (const placementFailure of result.activePlacementFailures) {
    console.warn(
      `Skipped Active Placement update for ${placementFailure.slug}: ${placementFailure.reason}`,
    );
  }

  if (result.exceededFailureThreshold) {
    console.error(
      "Failure threshold exceeded; marking workflow run as failed.",
    );
    process.exitCode = 1;
  }
}

main().catch((error: unknown) => {
  console.error("Sync cycle failed:", error);
  process.exitCode = 1;
});
