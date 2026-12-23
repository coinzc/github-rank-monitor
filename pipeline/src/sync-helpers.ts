import {
  isNonNegativeFiniteNumber,
  type Repository,
} from "@github-rank-monitor/shared";
import type { GitHubRepositoryMetadata } from "./ports.js";

export async function mapWithConcurrency<TInput, TOutput>(
  items: readonly TInput[],
  concurrency: number,
  worker: (value: TInput, index: number) => Promise<TOutput>,
): Promise<TOutput[]> {
  if (items.length === 0) {
    return [];
  }
  const limit = Math.max(1, Math.min(Math.floor(concurrency), items.length));
  const results = new Array<TOutput>(items.length);
  let nextIndex = 0;

  async function runWorker(): Promise<void> {
    while (nextIndex < items.length) {
      const currentIndex = nextIndex++;
      results[currentIndex] = await worker(items[currentIndex]!, currentIndex);
    }
  }

  await Promise.all(Array.from({ length: limit }, () => runWorker()));
  return results;
}

export function resolveHealthSignals(
  metadata: GitHubRepositoryMetadata | null | undefined,
  existing: Pick<Repository, "openIssues" | "isArchived"> | null | undefined,
): { readonly openIssues?: number; readonly isArchived?: boolean } {
  const openIssues = isNonNegativeFiniteNumber(metadata?.openIssues)
    ? metadata.openIssues
    : isNonNegativeFiniteNumber(existing?.openIssues)
      ? existing.openIssues
      : undefined;
  const isArchived =
    typeof metadata?.isArchived === "boolean"
      ? metadata.isArchived
      : typeof existing?.isArchived === "boolean"
        ? existing.isArchived
        : undefined;
  return {
    ...(openIssues !== undefined ? { openIssues } : {}),
    ...(isArchived !== undefined ? { isArchived } : {}),
  };
}
