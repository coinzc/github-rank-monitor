import {
  isNonNegativeFiniteNumber,
  normalizeIsoTimestamp,
  sanitizeHomepageUrl,
  type Board,
  type LanguageScope,
} from "@github-rank-monitor/shared";
import type {
  GitHubDataSource,
  GitHubRepositoryMetadata,
} from "../ports.js";

export interface GitHubHttpOptions {
  readonly token?: string;
  readonly timeoutMs?: number;
  readonly fetch?: typeof globalThis.fetch;
}

interface GitHubRepositoryApiPayload {
  description?: string | null;
  language?: string | null;
  stargazers_count?: number;
  forks_count?: number;
  open_issues_count?: number;
  archived?: boolean;
  license?: { spdx_id?: string | null; name?: string | null } | null;
  topics?: string[];
  created_at?: string | null;
  pushed_at?: string | null;
  homepage?: string | null;
}

const GITHUB_TRENDING_LANGUAGE_SLUGS: Readonly<Record<LanguageScope, string>> =
  {
    all: "",
    python: "python",
    typescript: "typescript",
    javascript: "javascript",
    go: "go",
    rust: "rust",
    java: "java",
    cpp: "c++",
    c: "c",
    csharp: "c#",
    swift: "swift",
    kotlin: "kotlin",
    vue: "vue",
    shell: "shell",
    dart: "dart",
    php: "php",
    ruby: "ruby",
    "jupyter-notebook": "jupyter-notebook",
  };

function buildTrendingUrl(board: Board): string {
  const slug = GITHUB_TRENDING_LANGUAGE_SLUGS[board.languageScope];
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
  const fetchImpl = options.fetch ?? globalThis.fetch;

  async function fetchRepositoryEndpoint(
    owner: string,
    name: string,
    suffix: string,
    accept: string,
    label: string,
  ): Promise<Response | null> {
    const url = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}${suffix}`;
    const headers: Record<string, string> = {
      "User-Agent": "github-rank-monitor/0.1",
      Accept: accept,
    };
    if (options.token) {
      headers.Authorization = `Bearer ${options.token}`;
    }

    const response = await fetchImpl(url, {
      headers,
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (response.status === 404) {
      return null;
    }

    if (!response.ok) {
      throw new Error(
        `Failed to fetch GitHub ${label} (${owner}/${name}): HTTP ${response.status}`,
      );
    }

    return response;
  }

  return {
    async fetchTrendingHtml(board: Board): Promise<string> {
      const url = buildTrendingUrl(board);
      const response = await fetchImpl(url, {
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
      const response = await fetchRepositoryEndpoint(
        owner,
        name,
        "",
        "application/vnd.github+json",
        "metadata",
      );
      if (!response) {
        return null;
      }

      const payload = (await response.json()) as GitHubRepositoryApiPayload;
      return {
        description: payload.description?.trim() || null,
        primaryLanguage: payload.language ?? null,
        totalStars: payload.stargazers_count ?? 0,
        forks: payload.forks_count ?? 0,
        ...(isNonNegativeFiniteNumber(payload.open_issues_count)
          ? { openIssues: payload.open_issues_count }
          : {}),
        ...(typeof payload.archived === "boolean"
          ? { isArchived: payload.archived }
          : {}),
        license: normalizeLicense(payload.license),
        topics: Array.isArray(payload.topics) ? payload.topics : [],
        createdAt: normalizeIsoTimestamp(payload.created_at),
        pushedAt: normalizeIsoTimestamp(payload.pushed_at),
        homepage: sanitizeHomepageUrl(payload.homepage),
      };
    },

    async fetchRepositoryReadmeExcerpt(
      owner: string,
      name: string,
      maxChars: number,
    ): Promise<string | null> {
      const response = await fetchRepositoryEndpoint(
        owner,
        name,
        "/readme",
        "application/vnd.github.raw+json",
        "README",
      );
      if (!response) {
        return null;
      }

      const text = (await response.text()).trim();
      if (text.length === 0) {
        return null;
      }
      return text.slice(0, maxChars);
    },
  };
}
