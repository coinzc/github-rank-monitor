import {
  existsSync,
  readdirSync,
  readFileSync,
  realpathSync,
  statSync,
} from "node:fs";
import { createRequire } from "node:module";
import {
  dirname,
  extname,
  isAbsolute,
  join,
  relative,
  resolve,
} from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";
import { COLLECTIONS } from "../shared/src/index";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const MINIPROGRAM_DIR = join(REPO_ROOT, "miniprogram");
const TWO_MEGABYTES = 2 * 1024 * 1024;

function walkFiles(
  dir: string,
  options: { excludeDirs?: ReadonlySet<string> } = {},
  visitedDirs: Set<string> = new Set(),
): string[] {
  if (!existsSync(dir)) {
    return [];
  }
  const canonicalDir = realpathSync(dir);
  if (visitedDirs.has(canonicalDir)) {
    return [];
  }
  visitedDirs.add(canonicalDir);

  const results: string[] = [];
  for (const entry of readdirSync(dir)) {
    if (options.excludeDirs?.has(entry)) {
      continue;
    }
    const fullPath = join(dir, entry);
    const stats = statSync(fullPath);
    if (stats.isDirectory()) {
      results.push(...walkFiles(fullPath, options, visitedDirs));
    } else if (stats.isFile()) {
      results.push(fullPath);
    }
  }
  return results;
}

function sumFileBytes(filePaths: readonly string[]): number {
  return filePaths.reduce(
    (total, filePath) => total + statSync(filePath).size,
    0,
  );
}

function collectUsedTDesignDirs(
  miniprogramJsonFiles: readonly string[],
  tdesignDistDir: string,
): string[] {
  const queue: string[] = [];
  const visitedDirs = new Set<string>();

  for (const jsonPath of miniprogramJsonFiles) {
    const parsed = JSON.parse(readFileSync(jsonPath, "utf8")) as {
      usingComponents?: Record<string, string>;
    };
    for (const target of Object.values(parsed.usingComponents ?? {})) {
      if (target.startsWith("tdesign-miniprogram/")) {
        const componentDir = target.split("/")[1];
        if (componentDir) {
          queue.push(componentDir);
        }
      }
    }
  }

  for (const sharedRuntimeDir of ["common", "mixins"]) {
    if (existsSync(join(tdesignDistDir, sharedRuntimeDir))) {
      queue.push(sharedRuntimeDir);
    }
  }

  while (queue.length > 0) {
    const dirName = queue.shift()!;
    if (visitedDirs.has(dirName)) {
      continue;
    }
    const absDir = join(tdesignDistDir, dirName);
    if (!existsSync(absDir)) {
      continue;
    }
    visitedDirs.add(dirName);

    for (const filePath of walkFiles(absDir)) {
      if (extname(filePath) !== ".json") {
        continue;
      }
      try {
        const parsed = JSON.parse(readFileSync(filePath, "utf8")) as {
          usingComponents?: Record<string, string>;
        };
        for (const target of Object.values(parsed.usingComponents ?? {})) {
          if (target.startsWith(".")) {
            const resolvedTarget = resolve(dirname(filePath), target);
            const relFromDist = relative(tdesignDistDir, resolvedTarget);
            if (!relFromDist.startsWith("..") && !isAbsolute(relFromDist)) {
              const siblingDir = relFromDist.split(/[\\/]/)[0];
              if (siblingDir && !visitedDirs.has(siblingDir)) {
                queue.push(siblingDir);
              }
            }
          }
        }
      } catch {
        // Skip non-component JSON files
      }
    }
  }

  return Array.from(visitedDirs);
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

  test("declares custom public-read/admin-write rules for ranking collections and built-in creator-only permission for Reader collections", () => {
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
          permissionMode: string;
          builtinPreset?: string;
          rules?: { read: boolean | string; write: boolean | string };
        }
      >;
    };

    const expectedCollections = Object.values(COLLECTIONS).sort();
    expect(Object.keys(manifest.collections).sort()).toEqual(
      expectedCollections,
    );

    for (const collectionName of rankingCollections) {
      expect(manifest.collections[collectionName]).toEqual(
        expect.objectContaining({
          accessModel: "public-read-admin-write",
          permissionMode: "custom-security-rules",
          rules: { read: true, write: false },
        }),
      );
    }

    for (const collectionName of readerCollections) {
      expect(manifest.collections[collectionName]).toEqual(
        expect.objectContaining({
          accessModel: "owner-openid-read-write",
          permissionMode: "builtin-creator-only",
          builtinPreset: "仅创建者可读写",
        }),
      );
      expect(manifest.collections[collectionName]?.rules).toBeUndefined();
    }
  });

  test("documents required composite indexes matching actual CloudBase queries", () => {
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
            required: boolean;
            purpose: string;
          }>;
        }
      >;
    };

    const expectedCollections = Object.values(COLLECTIONS).sort();
    expect(Object.keys(manifest.collections).sort()).toEqual(
      expectedCollections,
    );

    expect(manifest.collections[COLLECTIONS.SNAPSHOTS]?.indexes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          keys: { boardKey: 1, isDailyArchive: 1, dateKey: -1 },
          required: true,
        }),
        expect.objectContaining({
          keys: { boardKey: 1, capturedAt: -1 },
          required: false,
        }),
      ]),
    );

    expect(manifest.collections[COLLECTIONS.REPOSITORIES]?.indexes).toEqual([
      expect.objectContaining({
        name: "idx_repositories_stars_id",
        keys: { totalStars: -1, _id: 1 },
        required: true,
      }),
      expect.objectContaining({
        name: "idx_repositories_latest_ranked_id",
        keys: { latestRankedAt: -1, _id: 1 },
        required: true,
      }),
    ]);

    expect(manifest.collections[COLLECTIONS.READER_PREFERENCES]?.indexes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          keys: { _openid: 1, updatedAt: -1 },
          required: true,
        }),
      ]),
    );

    expect(manifest.collections[COLLECTIONS.READER_BOOKMARKS]?.indexes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          keys: { _openid: 1, bookmarkedAt: -1 },
          required: true,
        }),
        expect.objectContaining({
          keys: { _openid: 1, slugKey: 1 },
          required: true,
        }),
      ]),
    );

    expect(
      manifest.collections[COLLECTIONS.READER_READ_MARKERS]?.indexes,
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          keys: { _openid: 1, lastReadAt: -1 },
          required: true,
        }),
        expect.objectContaining({
          keys: { _openid: 1, slugKey: 1 },
          required: true,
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
      {
        label: "Overt AI generation branding",
        pattern: /AI\s*(生成|摘要|总结|解读|助手|对话)/i,
      },
      {
        label: "ChatGPT/OpenAI/DeepSeek branding",
        pattern: /\b(ChatGPT|OpenAI|DeepSeek)\b/i,
      },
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

  test("configures native WeChat Light/Dark darkmode and valid @ theme tokens across app.json, theme.json, and page configs", () => {
    const appJson = JSON.parse(
      readFileSync(join(MINIPROGRAM_DIR, "app.json"), "utf8"),
    ) as {
      darkmode?: boolean;
      themeLocation?: string;
      style?: string;
      window: Record<string, string>;
      tabBar: Record<string, unknown>;
    };

    expect(appJson.darkmode).toBe(true);
    expect(appJson.themeLocation).toBe("theme.json");
    expect(appJson.style).not.toBe("v2");

    const themeJsonPath = join(MINIPROGRAM_DIR, appJson.themeLocation!);
    expect(existsSync(themeJsonPath)).toBe(true);

    const themeJson = JSON.parse(readFileSync(themeJsonPath, "utf8")) as {
      light?: Record<string, string>;
      dark?: Record<string, string>;
    };

    expect(themeJson.light).toBeDefined();
    expect(themeJson.dark).toBeDefined();

    const lightTokens = themeJson.light!;
    const darkTokens = themeJson.dark!;
    expect(Object.keys(lightTokens).sort()).toEqual(
      Object.keys(darkTokens).sort(),
    );

    const requiredTokenKeys = [
      "navBgColor",
      "navTxtStyle",
      "bgColor",
      "bgTxtStyle",
      "bgColorTop",
      "bgColorBottom",
      "tabFontColor",
      "tabSelectedColor",
      "tabBgColor",
      "tabBorderStyle",
    ] as const;

    for (const key of requiredTokenKeys) {
      expect(lightTokens[key], `light.${key} must be defined`).toBeTruthy();
      expect(darkTokens[key], `dark.${key} must be defined`).toBeTruthy();
    }

    expect(["black", "white"]).toContain(lightTokens.navTxtStyle);
    expect(["black", "white"]).toContain(darkTokens.navTxtStyle);
    expect(lightTokens.navTxtStyle).not.toBe(darkTokens.navTxtStyle);
    expect(["dark", "light"]).toContain(lightTokens.bgTxtStyle);
    expect(["dark", "light"]).toContain(darkTokens.bgTxtStyle);
    expect(lightTokens.bgTxtStyle).not.toBe(darkTokens.bgTxtStyle);
    expect(["black", "white"]).toContain(lightTokens.tabBorderStyle);
    expect(["black", "white"]).toContain(darkTokens.tabBorderStyle);

    const assertThemeTokenRef = (
      sourceLabel: string,
      value: unknown,
    ): void => {
      expect(typeof value, `${sourceLabel} must be a string`).toBe("string");
      expect(
        (value as string).startsWith("@"),
        `${sourceLabel} must reference a @ theme variable`,
      ).toBe(true);
      const tokenKey = (value as string).slice(1);
      expect(lightTokens[tokenKey], `${sourceLabel} missing in light`).toBeTruthy();
      expect(darkTokens[tokenKey], `${sourceLabel} missing in dark`).toBeTruthy();
    };

    for (const windowKey of [
      "navigationBarBackgroundColor",
      "navigationBarTextStyle",
      "backgroundColor",
      "backgroundTextStyle",
      "backgroundColorTop",
      "backgroundColorBottom",
    ] as const) {
      assertThemeTokenRef(`app.json window.${windowKey}`, appJson.window[windowKey]);
    }

    for (const tabBarKey of [
      "color",
      "selectedColor",
      "backgroundColor",
      "borderStyle",
    ] as const) {
      assertThemeTokenRef(`app.json tabBar.${tabBarKey}`, appJson.tabBar[tabBarKey]);
    }

    const pageJsonFiles = walkFiles(join(MINIPROGRAM_DIR, "pages")).filter(
      (filePath) => extname(filePath) === ".json",
    );
    expect(pageJsonFiles.length).toBeGreaterThanOrEqual(5);

    for (const pageJsonPath of pageJsonFiles) {
      const pageConfig = JSON.parse(readFileSync(pageJsonPath, "utf8")) as Record<
        string,
        unknown
      >;
      for (const themeField of [
        "backgroundColor",
        "backgroundTextStyle",
        "navigationBarBackgroundColor",
        "navigationBarTextStyle",
      ] as const) {
        if (pageConfig[themeField] !== undefined) {
          assertThemeTokenRef(
            `${relative(REPO_ROOT, pageJsonPath)} ${themeField}`,
            pageConfig[themeField],
          );
        }
      }
    }
  });

  test("configures app.json and project.config.json cleanly and keeps main package safely below 2 MB", () => {
    const appJson = JSON.parse(
      readFileSync(join(MINIPROGRAM_DIR, "app.json"), "utf8"),
    ) as {
      style?: string;
      pages: string[];
      tabBar: {
        list: Array<{
          pagePath: string;
          text: string;
          iconPath?: string;
          selectedIconPath?: string;
        }>;
      };
    };

    expect(appJson.style).not.toBe("v2");
    expect(appJson.pages).toEqual(
      expect.arrayContaining([
        "pages/board/index",
        "pages/bookmarks/index",
        "pages/me/index",
        "pages/read-history/index",
        "pages/repository-detail/index",
        "pages/search/index",
      ]),
    );
    expect(appJson.tabBar.list).toEqual([
      {
        pagePath: "pages/board/index",
        text: "榜单",
        iconPath: "assets/tabbar/board.png",
        selectedIconPath: "assets/tabbar/board-active.png",
      },
      {
        pagePath: "pages/bookmarks/index",
        text: "收藏",
        iconPath: "assets/tabbar/bookmarks.png",
        selectedIconPath: "assets/tabbar/bookmarks-active.png",
      },
      {
        pagePath: "pages/me/index",
        text: "我的",
        iconPath: "assets/tabbar/me.png",
        selectedIconPath: "assets/tabbar/me-active.png",
      },
    ]);
    for (const tab of appJson.tabBar.list) {
      expect(existsSync(join(MINIPROGRAM_DIR, tab.iconPath!))).toBe(true);
      expect(existsSync(join(MINIPROGRAM_DIR, tab.selectedIconPath!))).toBe(
        true,
      );
    }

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

    const ignoredEntries = projectConfig.packOptions.ignore.map(
      (rule) => rule.value,
    );
    expect(ignoredEntries).toEqual(
      expect.arrayContaining(["tsconfig.json", "package.json"]),
    );

    const miniprogramSourceBytes = sumFileBytes(miniprogramSourceFiles);
    const sharedRuntimeFiles = walkFiles(
      join(REPO_ROOT, "shared", "dist"),
    ).filter((filePath) => filePath.endsWith(".js"));
    const sharedRuntimeBytes = sumFileBytes(sharedRuntimeFiles);

    const miniprogramRequire = createRequire(
      join(MINIPROGRAM_DIR, "package.json"),
    );
    const tdesignPackageJsonPath = miniprogramRequire.resolve(
      "tdesign-miniprogram/package.json",
    );
    const tdesignDistDir = join(
      dirname(tdesignPackageJsonPath),
      "miniprogram_dist",
    );
    expect(existsSync(tdesignDistDir)).toBe(true);

    const miniprogramJsonFiles = miniprogramSourceFiles.filter(
      (filePath) => extname(filePath) === ".json",
    );
    const usedTDesignDirs = collectUsedTDesignDirs(
      miniprogramJsonFiles,
      tdesignDistDir,
    );
    expect(usedTDesignDirs).toEqual(
      expect.arrayContaining(["loading", "empty", "button", "common"]),
    );

    const usedTDesignBytes = usedTDesignDirs.reduce(
      (total, dirName) =>
        total + sumFileBytes(walkFiles(join(tdesignDistDir, dirName))),
      0,
    );

    expect(miniprogramSourceBytes).toBeGreaterThan(0);
    expect(sharedRuntimeBytes).toBeGreaterThan(0);
    expect(usedTDesignBytes).toBeGreaterThan(0);

    // With ignoreUploadUnusedFiles enabled, WeChat DevTools uploads source + shared runtime +
    // referenced TDesign components (well below 1 MB even before minification).
    const activeMainPackageBytes =
      miniprogramSourceBytes + sharedRuntimeBytes + usedTDesignBytes;
    expect(activeMainPackageBytes).toBeLessThan(TWO_MEGABYTES);

    // If miniprogram_npm has been built in DevTools, verify its referenced subset too.
    const builtNpmTDesignDir = join(
      MINIPROGRAM_DIR,
      "miniprogram_npm",
      "tdesign-miniprogram",
    );
    if (existsSync(builtNpmTDesignDir)) {
      const builtUsedBytes = usedTDesignDirs.reduce(
        (total, dirName) =>
          total + sumFileBytes(walkFiles(join(builtNpmTDesignDir, dirName))),
        0,
      );
      expect(
        miniprogramSourceBytes + sharedRuntimeBytes + builtUsedBytes,
      ).toBeLessThan(TWO_MEGABYTES);
    }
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

  test("wires all required secrets, brief budget, workflow_dispatch, and Cloudflare Workers Cron scheduler", () => {
    const workflow = readFileSync(
      join(REPO_ROOT, ".github", "workflows", "sync-boards.yml"),
      "utf8",
    );

    expect(workflow).not.toMatch(/^\s*schedule:/m);
    expect(workflow).toContain("MAX_BRIEFS_PER_CYCLE");
    expect(workflow).toContain("workflow_dispatch:");
    expect(workflow).toContain("secrets.GITHUB_TOKEN");
    for (const secretName of requiredSecrets) {
      expect(workflow).toContain(`secrets.${secretName}`);
    }

    const wranglerToml = readFileSync(
      join(REPO_ROOT, "workers", "sync-scheduler", "wrangler.toml"),
      "utf8",
    );
    expect(wranglerToml).toContain('crons = ["50 11,23 * * *"]');
    expect(wranglerToml).toContain('GITHUB_WORKFLOW_ID = "sync-boards.yml"');
    expect(wranglerToml).toContain('GITHUB_REF = "main"');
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
    expect(guide).toContain("idx_repositories_stars_id");
    expect(guide).toContain("idx_repositories_latest_ranked_id");
    expect(guide).toContain("仅创建者可读写");
    expect(guide).toContain("workflow_dispatch");
    expect(guide).toContain("WeChat DevTools");
  });
});
