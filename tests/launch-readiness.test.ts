import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { extname, join, resolve } from "node:path";
import { describe, expect, test } from "vitest";
import { COLLECTIONS } from "../shared/src/index";

const REPO_ROOT = resolve(__dirname, "..");
const MINIPROGRAM_DIR = join(REPO_ROOT, "miniprogram");
const TWO_MEGABYTES = 2 * 1024 * 1024;

function walkFiles(
  dir: string,
  options: { excludeDirs?: ReadonlySet<string> } = {},
): string[] {
  if (!existsSync(dir)) {
    return [];
  }
  const results: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (options.excludeDirs?.has(entry.name)) {
        continue;
      }
      results.push(...walkFiles(join(dir, entry.name), options));
    } else if (entry.isFile()) {
      results.push(join(dir, entry.name));
    }
  }
  return results;
}

function sumFileBytes(filePaths: readonly string[]): number {
  return filePaths.reduce((total, filePath) => total + statSync(filePath).size, 0);
}

describe("CloudBase security rules and indexes manifests", () => {
  const rankingCollections = [
    COLLECTIONS.BOARD_LATEST,
    COLLECTIONS.SNAPSHOTS,
    COLLECTIONS.REPOSITORIES,
  ] as const;
  const readerCollections = [
    COLLECTIONS.READER_PREFERENCES,
    COLLECTIONS.READER_BOOKMARKS,
    COLLECTIONS.READER_READ_MARKERS,
  ] as const;

  test("declares public-read/admin-write rules for ranking collections and _openid rules for Reader collections", () => {
    const manifestPath = join(
      REPO_ROOT,
      "docs",
      "cloudbase",
      "security-rules.json",
    );
    expect(existsSync(manifestPath)).toBe(true);

    const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as {
      collections: Record<
        string,
        {
          accessModel: string;
          rules: { read: boolean | string; write: boolean | string };
        }
      >;
    };

    const expectedCollections = Object.values(COLLECTIONS).sort();
    expect(Object.keys(manifest.collections).sort()).toEqual(expectedCollections);

    for (const collectionName of rankingCollections) {
      expect(manifest.collections[collectionName]?.rules).toEqual({
        read: true,
        write: false,
      });
    }

    for (const collectionName of readerCollections) {
      expect(manifest.collections[collectionName]?.rules).toEqual({
        read: "doc._openid == auth.openid",
        write: "doc._openid == auth.openid",
      });
    }
  });

  test("documents required composite and single-field indexes matching actual CloudBase queries", () => {
    const indexesPath = join(REPO_ROOT, "docs", "cloudbase", "indexes.json");
    expect(existsSync(indexesPath)).toBe(true);

    const manifest = JSON.parse(readFileSync(indexesPath, "utf8")) as {
      collections: Record<
        string,
        {
          indexes: Array<{
            name: string;
            keys: Record<string, 1 | -1>;
            unique: boolean;
            purpose: string;
          }>;
        }
      >;
    };

    const expectedCollections = Object.values(COLLECTIONS).sort();
    expect(Object.keys(manifest.collections).sort()).toEqual(expectedCollections);

    expect(manifest.collections[COLLECTIONS.SNAPSHOTS]?.indexes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          keys: { boardKey: 1, isDailyArchive: 1, dateKey: -1 },
        }),
      ]),
    );

    expect(manifest.collections[COLLECTIONS.REPOSITORIES]?.indexes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          keys: { totalStars: -1, _id: 1 },
        }),
        expect.objectContaining({
          keys: { searchTokens: 1 },
        }),
      ]),
    );

    expect(manifest.collections[COLLECTIONS.READER_PREFERENCES]?.indexes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          keys: { _openid: 1, updatedAt: -1 },
        }),
      ]),
    );

    expect(manifest.collections[COLLECTIONS.READER_BOOKMARKS]?.indexes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          keys: { _openid: 1, bookmarkedAt: -1 },
        }),
        expect.objectContaining({
          keys: { _openid: 1, slugKey: 1 },
        }),
      ]),
    );

    expect(
      manifest.collections[COLLECTIONS.READER_READ_MARKERS]?.indexes,
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          keys: { _openid: 1, lastReadAt: -1 },
        }),
        expect.objectContaining({
          keys: { _openid: 1, slugKey: 1 },
        }),
      ]),
    );
  });
});

describe("Personal Mini Program compliance (ADR-0001) and package budget", () => {
  const miniprogramSourceFiles = walkFiles(MINIPROGRAM_DIR, {
    excludeDirs: new Set(["node_modules", "miniprogram_npm"]),
  });

  test("contains zero <web-view>, zero UGC textareas, zero GitHub OAuth, and zero overt AI branding", () => {
    const wxmlFiles = miniprogramSourceFiles.filter(
      (filePath) => extname(filePath) === ".wxml",
    );
    expect(wxmlFiles.length).toBeGreaterThanOrEqual(5);

    for (const filePath of wxmlFiles) {
      const content = readFileSync(filePath, "utf8");
      expect(content, `${filePath} must not use <web-view>`).not.toMatch(
        /<\s*web-view\b/i,
      );
      expect(
        content,
        `${filePath} must not introduce UGC <textarea> inputs`,
      ).not.toMatch(/<\s*textarea\b/i);
    }

    const forbiddenPatterns: ReadonlyArray<{ label: string; pattern: RegExp }> = [
      { label: "GitHub OAuth URL", pattern: /github\.com\/login\/oauth/i },
      { label: "OAuth authorize endpoint", pattern: /oauth\/authorize/i },
      { label: "Overt AI generation branding", pattern: /AI\s*(生成|摘要|总结|解读|助手|对话)/i },
      { label: "ChatGPT/OpenAI/DeepSeek branding", pattern: /\b(ChatGPT|OpenAI|DeepSeek)\b/i },
      { label: "Explicit LLM branding in UI", pattern: /(人工智能|大模型)/ },
    ];

    let foundNeutralBriefLabel = false;
    for (const filePath of miniprogramSourceFiles) {
      const ext = extname(filePath);
      if (![".ts", ".wxml", ".json", ".wxss"].includes(ext)) {
        continue;
      }
      const content = readFileSync(filePath, "utf8");
      if (content.includes("项目速览")) {
        foundNeutralBriefLabel = true;
      }
      for (const { label, pattern } of forbiddenPatterns) {
        expect(content, `${filePath} violated ADR-0001 (${label})`).not.toMatch(
          pattern,
        );
      }
    }

    expect(foundNeutralBriefLabel).toBe(true);
  });

  test("configures app.json and project.config.json cleanly and keeps main package safely below 2 MB", () => {
    const appJson = JSON.parse(
      readFileSync(join(MINIPROGRAM_DIR, "app.json"), "utf8"),
    ) as {
      style?: string;
      pages: string[];
      tabBar: { list: Array<{ pagePath: string; text: string }> };
    };

    expect(appJson.style).not.toBe("v2");
    expect(appJson.pages).toEqual(
      expect.arrayContaining([
        "pages/board/index",
        "pages/bookmarks/index",
        "pages/me/index",
        "pages/repository-detail/index",
        "pages/search/index",
      ]),
    );
    expect(appJson.tabBar.list).toEqual([
      { pagePath: "pages/board/index", text: "榜单" },
      { pagePath: "pages/bookmarks/index", text: "收藏" },
      { pagePath: "pages/me/index", text: "我的" },
    ]);

    const projectConfig = JSON.parse(
      readFileSync(join(REPO_ROOT, "project.config.json"), "utf8"),
    ) as {
      miniprogramRoot: string;
      packOptions: { ignore: Array<{ value: string; type: string }> };
      setting: {
        minified?: boolean;
        ignoreUploadUnusedFiles?: boolean;
        minifyWXML?: boolean;
        minifyWXSS?: boolean;
      };
    };

    expect(projectConfig.miniprogramRoot).toBe("miniprogram/");
    expect(projectConfig.setting.minified).toBe(true);
    expect(projectConfig.setting.ignoreUploadUnusedFiles).toBe(true);
    expect(projectConfig.setting.minifyWXML).toBe(true);
    expect(projectConfig.setting.minifyWXSS).toBe(true);

    const ignoredFolders = projectConfig.packOptions.ignore.map(
      (rule) => rule.value,
    );
    expect(ignoredFolders).toEqual(
      expect.arrayContaining(["pipeline", "shared", "docs", ".scratch"]),
    );

    const miniprogramSourceBytes = sumFileBytes(miniprogramSourceFiles);
    const sharedRuntimeFiles = walkFiles(join(REPO_ROOT, "shared", "dist")).filter(
      (filePath) => filePath.endsWith(".js"),
    );
    const sharedRuntimeBytes = sumFileBytes(sharedRuntimeFiles);

    const tdesignDistDir = join(
      MINIPROGRAM_DIR,
      "node_modules",
      "tdesign-miniprogram",
      "miniprogram_dist",
    );
    const tdesignFullBytes = sumFileBytes(walkFiles(tdesignDistDir));

    // Even the worst-case uncompressed bundle (before DevTools minification and unused-file pruning)
    // must remain strictly below WeChat's 2 MB main package ceiling.
    const worstCaseUncompressedBytes =
      miniprogramSourceBytes + sharedRuntimeBytes + tdesignFullBytes;
    expect(miniprogramSourceBytes).toBeGreaterThan(0);
    expect(sharedRuntimeBytes).toBeGreaterThan(0);
    expect(worstCaseUncompressedBytes).toBeLessThan(TWO_MEGABYTES);
  });
});

describe("Maintainer provisioning guide and GitHub Actions workflow", () => {
  const requiredSecrets = [
    "TCB_ENV_ID",
    "TCB_SECRET_ID",
    "TCB_SECRET_KEY",
    "LLM_BASE_URL",
    "LLM_API_KEY",
    "LLM_MODEL",
  ] as const;

  test("wires all required secrets, 2-hour schedule, and manual dispatch in sync-boards.yml", () => {
    const workflow = readFileSync(
      join(REPO_ROOT, ".github", "workflows", "sync-boards.yml"),
      "utf8",
    );

    expect(workflow).toContain('cron: "55 1-23/2 * * *"');
    expect(workflow).toContain("workflow_dispatch:");
    expect(workflow).toContain("secrets.GITHUB_TOKEN");
    for (const secretName of requiredSecrets) {
      expect(workflow).toContain(`secrets.${secretName}`);
    }
  });

  test("documents provisioning, all collections, all secrets, and the DevTools acceptance checklist", () => {
    const guidePath = join(REPO_ROOT, "docs", "launch-and-provisioning.md");
    expect(existsSync(guidePath)).toBe(true);

    const guide = readFileSync(guidePath, "utf8");
    for (const collectionName of Object.values(COLLECTIONS)) {
      expect(guide).toContain(collectionName);
    }
    for (const secretName of requiredSecrets) {
      expect(guide).toContain(secretName);
    }
    expect(guide).toContain("workflow_dispatch");
    expect(guide).toContain("WeChat DevTools");
  });
});
