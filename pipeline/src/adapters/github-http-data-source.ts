import {
  getLanguageScopeDefinition,
  type Board,
} from "@github-rank-monitor/shared";
import type {
  GitHubDataSource,
  GitHubRepositoryMetadata,
} from "../ports.js";

export interface GitHubHttpOptions {
  readonly token?: string;
  readonly timeoutMs?: number;
}

interface GitHubRepositoryApiPayload {
  description?: string | null;
  language?: string | null;
  stargazers_count?: number;
  forks_count?: number;
  license?: { spdx_id?: string | null; name?: string | null } | null;
  topics?: string[];
}

function buildTrendingUrl(board: Board): string {
  const slug = getLanguageScopeDefinition(
    board.languageScope,
  ).githubTrendingSlug;
  const basePath =
    slug.length === 0
      ? "https://github.com/trending"
      : `https://github.com/trending/${encodeURIComponent(slug)}`;
  return `${basePath}?since=${encodeURIComponent(board.period)}`;
}

function normalizeLicense(
  license: GitHubRepositoryApiPayload["license"],
): string | null {
  if (!license) {
    return null;
  }
  if (license.spdx_id && license.spdx_id !== "NOASSERTION") {
    return license.spdx_id;
  }
  return license.name ?? null;
}

export function createGitHubHttpDataSource(
  options: GitHubHttpOptions = {},
): GitHubDataSource {
  const timeoutMs = options.timeoutMs ?? 15_000;

  return {
    async fetchTrendingHtml(board: Board): Promise<string> {
      const url = buildTrendingUrl(board);
      const response = await fetch(url, {
        headers: {
          "User-Agent": "github-rank-monitor/0.1",
          Accept: "text/html,application/xhtml+xml",
        },
        signal: AbortSignal.timeout(timeoutMs),
      });

      if (!response.ok) {
        throw new Error(
          `Failed to fetch GitHub Trending (${url}): HTTP ${response.status}`,
        );
      }

      return response.text();
    },

    async fetchRepositoryMetadata(
      owner: string,
      name: string,
    ): Promise<GitHubRepositoryMetadata | null> {
      const url = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`;
      const headers: Record<string, string> = {
        "User-Agent": "github-rank-monitor/0.1",
        Accept: "application/vnd.github+json",
      };
      if (options.token) {
        headers.Authorization = `Bearer ${options.token}`;
      }

      const response = await fetch(url, {
        headers,
        signal: AbortSignal.timeout(timeoutMs),
      });

      if (response.status === 404) {
        return null;
      }

      if (!response.ok) {
        throw new Error(
          `Failed to fetch GitHub metadata (${owner}/${name}): HTTP ${response.status}`,
        );
      }

      const payload = (await response.json()) as GitHubRepositoryApiPayload;
      return {
        description: payload.description?.trim() || null,
        primaryLanguage: payload.language ?? null,
        totalStars: payload.stargazers_count ?? 0,
        forks: payload.forks_count ?? 0,
        license: normalizeLicense(payload.license),
        topics: Array.isArray(payload.topics) ? payload.topics : [],
      };
    },
  };
}
