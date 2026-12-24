import { describe, expect, test } from "vitest";
import {
  DEFAULT_PINNED_LANGUAGE_SCOPES,
  LANGUAGE_SCOPE_DEFINITIONS,
  movePinnedLanguageScope,
  normalizePinnedLanguageScopes,
  orderLanguageScopes,
  partitionLanguageScopes,
  pinLanguageScopeToTop,
  reorderPinnedLanguageScope,
  togglePinnedLanguageScope,
} from "../src/index";

describe("Pinned Language Scope preferences", () => {
  test("falls back to sensible defaults when no preferences are saved", () => {
    expect(normalizePinnedLanguageScopes(undefined)).toEqual([
      ...DEFAULT_PINNED_LANGUAGE_SCOPES,
    ]);
    expect(normalizePinnedLanguageScopes(null)).toEqual([
      ...DEFAULT_PINNED_LANGUAGE_SCOPES,
    ]);

    const ordered = orderLanguageScopes(undefined);
    expect(ordered.map((definition) => definition.scope).slice(0, 5)).toEqual([
      "all",
      ...DEFAULT_PINNED_LANGUAGE_SCOPES,
    ]);
    expect(ordered).toHaveLength(LANGUAGE_SCOPE_DEFINITIONS.length);
  });

  test("preserves an explicit empty pinned list and places all followed by canonical curated order", () => {
    expect(normalizePinnedLanguageScopes([])).toEqual([]);

    const ordered = orderLanguageScopes([]);
    expect(ordered.map((definition) => definition.scope)).toEqual(
      LANGUAGE_SCOPE_DEFINITIONS.map((definition) => definition.scope),
    );
  });

  test("deduplicates pinned Language Scopes, strips 'all' and unknown scopes, normalizes casing/whitespace, and handles malformed values", () => {
    const input = [
      "all",
      " Rust ",
      "unknown-lang",
      42,
      null,
      "GO",
      "rust",
      "jupyter-notebook",
      "go",
    ];
    const normalized = normalizePinnedLanguageScopes(input);

    expect(normalized).toEqual(["rust", "go", "jupyter-notebook"]);
    expect(
      normalizePinnedLanguageScopes("invalid" as unknown as readonly unknown[]),
    ).toEqual([...DEFAULT_PINNED_LANGUAGE_SCOPES]);

    const ordered = orderLanguageScopes(normalized);
    expect(ordered.map((definition) => definition.scope).slice(0, 4)).toEqual([
      "all",
      "rust",
      "go",
      "jupyter-notebook",
    ]);
    // Every curated LanguageScope appears exactly once
    expect(ordered).toHaveLength(LANGUAGE_SCOPE_DEFINITIONS.length);
    expect(new Set(ordered.map((definition) => definition.scope)).size).toBe(
      LANGUAGE_SCOPE_DEFINITIONS.length,
    );
  });

  test("does not mutate input arrays during toggle or reorder", () => {
    const original = ["rust", "go", "swift"] as const;
    const mutableCopy = [...original];

    expect(togglePinnedLanguageScope(mutableCopy, "python")).toEqual([
      "rust",
      "go",
      "swift",
      "python",
    ]);
    expect(movePinnedLanguageScope(mutableCopy, "swift", "up")).toEqual([
      "rust",
      "swift",
      "go",
    ]);
    expect(mutableCopy).toEqual([...original]);
  });

  test("partitions curated mainstream languages into ordered pinned and canonical unpinned lists without 'all'", () => {
    const { pinned, unpinned } = partitionLanguageScopes(["vue", "rust"]);

    expect(pinned.map((definition) => definition.scope)).toEqual(["vue", "rust"]);
    expect(unpinned.some((definition) => definition.scope === "all")).toBe(false);
    expect(unpinned.some((definition) => definition.scope === "vue")).toBe(false);
    expect(unpinned.some((definition) => definition.scope === "rust")).toBe(false);
    expect(pinned.length + unpinned.length).toBe(
      LANGUAGE_SCOPE_DEFINITIONS.length - 1,
    );
  });

  test("toggles pinning and reorders pinned Language Scopes safely at boundaries", () => {
    const afterPin = togglePinnedLanguageScope(["rust", "go"], "swift");
    expect(afterPin).toEqual(["rust", "go", "swift"]);

    const afterUnpin = togglePinnedLanguageScope(afterPin, "go");
    expect(afterUnpin).toEqual(["rust", "swift"]);

    // Ignoring 'all' on toggle
    expect(togglePinnedLanguageScope(afterUnpin, "all")).toEqual([
      "rust",
      "swift",
    ]);

    // Move up / down
    expect(movePinnedLanguageScope(["rust", "go", "swift"], "swift", "up")).toEqual([
      "rust",
      "swift",
      "go",
    ]);
    expect(movePinnedLanguageScope(["rust", "go", "swift"], "rust", "down")).toEqual([
      "go",
      "rust",
      "swift",
    ]);

    // Boundary no-ops
    expect(movePinnedLanguageScope(["rust", "go"], "rust", "up")).toEqual([
      "rust",
      "go",
    ]);
    expect(movePinnedLanguageScope(["rust", "go"], "go", "down")).toEqual([
      "rust",
      "go",
    ]);
    expect(movePinnedLanguageScope(["rust", "go"], "python", "up")).toEqual([
      "rust",
      "go",
    ]);
  });

  test("reorders pinned Language Scopes by index for drag-to-reorder without mutating input", () => {
    const original = ["python", "typescript", "go", "rust"] as const;
    const copy = [...original];

    // Drag down (0 -> 2)
    expect(reorderPinnedLanguageScope(copy, 0, 2)).toEqual([
      "typescript",
      "go",
      "python",
      "rust",
    ]);
    // Drag up (3 -> 1)
    expect(reorderPinnedLanguageScope(copy, 3, 1)).toEqual([
      "python",
      "rust",
      "typescript",
      "go",
    ]);
    // Same index or invalid/out-of-range indices are no-ops
    expect(reorderPinnedLanguageScope(copy, 1, 1)).toEqual([...original]);
    expect(reorderPinnedLanguageScope(copy, -1, 2)).toEqual([...original]);
    expect(reorderPinnedLanguageScope(copy, 2, 10)).toEqual([...original]);
    expect(reorderPinnedLanguageScope(copy, 0, Number.NaN)).toEqual([...original]);
    expect(copy).toEqual([...original]);
  });

  test("pins an existing Language Scope to the top slot safely", () => {
    const original = ["python", "typescript", "go", "rust"] as const;
    const copy = [...original];

    expect(pinLanguageScopeToTop(copy, "go")).toEqual([
      "go",
      "python",
      "typescript",
      "rust",
    ]);
    // Already first is a no-op
    expect(pinLanguageScopeToTop(copy, "python")).toEqual([...original]);
    // Unpinned or 'all' scope is a no-op
    expect(pinLanguageScopeToTop(copy, "swift")).toEqual([...original]);
    expect(pinLanguageScopeToTop(copy, "all")).toEqual([...original]);
    expect(copy).toEqual([...original]);
  });
});
