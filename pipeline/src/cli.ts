import { createCloudBaseRankingStore } from "./adapters/cloudbase-ranking-store.js";
import { createGitHubHttpDataSource } from "./adapters/github-http-data-source.js";
import { runSyncCycle } from "./run-sync-cycle.js";

function requireEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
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

  const boardLatest = await runSyncCycle({
    github,
    store,
    clock: { now: () => new Date() },
  });

  console.log(
    `Synced ${boardLatest.boardKey} (${boardLatest.entries.length} entries) at ${boardLatest.capturedAt}`,
  );
}

main().catch((error: unknown) => {
  console.error("Sync cycle failed:", error);
  process.exitCode = 1;
});
