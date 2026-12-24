import {
  LANGUAGE_SCOPE_DEFINITIONS,
  type LanguageScope,
  type LanguageScopeDefinition,
} from "./index";

export interface ReaderPreferences {
  readonly pinnedLanguageScopes: readonly LanguageScope[];
  readonly updatedAt: string;
}

export const DEFAULT_PINNED_LANGUAGE_SCOPES: readonly LanguageScope[] = [
  "python",
  "typescript",
  "go",
  "rust",
];

let cachedScopeDefinitionMap: ReadonlyMap<
  string,
  LanguageScopeDefinition
> | null = null;

function getScopeDefinitionMap(): ReadonlyMap<string, LanguageScopeDefinition> {
  if (!cachedScopeDefinitionMap) {
    const map = new Map<string, LanguageScopeDefinition>();
    for (const definition of LANGUAGE_SCOPE_DEFINITIONS) {
      map.set(definition.scope, definition);
    }
    cachedScopeDefinitionMap = map;
  }
  return cachedScopeDefinitionMap;
}

export function normalizePinnedLanguageScopes(
  pinnedScopes?: readonly unknown[] | null,
): LanguageScope[] {
  if (!Array.isArray(pinnedScopes)) {
    return [...DEFAULT_PINNED_LANGUAGE_SCOPES];
  }

  const validScopes = getScopeDefinitionMap();
  const seen = new Set<LanguageScope>();
  const normalized: LanguageScope[] = [];

  for (const rawScope of pinnedScopes) {
    if (typeof rawScope !== "string") {
      continue;
    }
    const scope = rawScope.trim().toLowerCase() as LanguageScope;
    if (scope === "all" || !validScopes.has(scope) || seen.has(scope)) {
      continue;
    }
    seen.add(scope);
    normalized.push(scope);
  }

  return normalized;
}

export function orderLanguageScopes(
  pinnedScopes?: readonly unknown[] | null,
): LanguageScopeDefinition[] {
  const normalizedPinned = normalizePinnedLanguageScopes(pinnedScopes);
  const definitionMap = getScopeDefinitionMap();
  const ordered: LanguageScopeDefinition[] = [];
  const placed = new Set<LanguageScope>();

  const allDefinition = definitionMap.get("all");
  if (allDefinition) {
    ordered.push(allDefinition);
    placed.add("all");
  }

  for (const scope of normalizedPinned) {
    const definition = definitionMap.get(scope);
    if (definition && !placed.has(scope)) {
      ordered.push(definition);
      placed.add(scope);
    }
  }

  for (const definition of LANGUAGE_SCOPE_DEFINITIONS) {
    if (!placed.has(definition.scope)) {
      ordered.push(definition);
      placed.add(definition.scope);
    }
  }

  return ordered;
}

export function partitionLanguageScopes(
  pinnedScopes?: readonly unknown[] | null,
): {
  pinned: LanguageScopeDefinition[];
  unpinned: LanguageScopeDefinition[];
} {
  const normalizedPinned = normalizePinnedLanguageScopes(pinnedScopes);
  const definitionMap = getScopeDefinitionMap();
  const pinnedSet = new Set<LanguageScope>(normalizedPinned);
  const pinned: LanguageScopeDefinition[] = [];

  for (const scope of normalizedPinned) {
    const definition = definitionMap.get(scope);
    if (definition) {
      pinned.push(definition);
    }
  }

  const unpinned = LANGUAGE_SCOPE_DEFINITIONS.filter(
    (definition) =>
      definition.scope !== "all" && !pinnedSet.has(definition.scope),
  );

  return { pinned, unpinned };
}

export function togglePinnedLanguageScope(
  pinnedScopes: readonly LanguageScope[],
  scope: LanguageScope,
): LanguageScope[] {
  const normalized = normalizePinnedLanguageScopes(pinnedScopes);
  const validScopes = getScopeDefinitionMap();
  if (scope === "all" || !validScopes.has(scope)) {
    return normalized;
  }

  const existingIndex = normalized.indexOf(scope);
  if (existingIndex >= 0) {
    return normalized.filter((pinnedScope) => pinnedScope !== scope);
  }

  return [...normalized, scope];
}

export function movePinnedLanguageScope(
  pinnedScopes: readonly LanguageScope[],
  scope: LanguageScope,
  direction: "up" | "down",
): LanguageScope[] {
  const normalized = normalizePinnedLanguageScopes(pinnedScopes);
  const currentIndex = normalized.indexOf(scope);
  if (currentIndex < 0) {
    return normalized;
  }

  const targetIndex = direction === "up" ? currentIndex - 1 : currentIndex + 1;
  if (targetIndex < 0 || targetIndex >= normalized.length) {
    return normalized;
  }

  const reordered = [...normalized];
  const [moved] = reordered.splice(currentIndex, 1);
  if (moved !== undefined) {
    reordered.splice(targetIndex, 0, moved);
  }
  return reordered;
}

export function reorderPinnedLanguageScope(
  pinnedScopes: readonly LanguageScope[],
  fromIndex: number,
  toIndex: number,
): LanguageScope[] {
  const normalized = normalizePinnedLanguageScopes(pinnedScopes);
  if (
    !Number.isInteger(fromIndex) ||
    !Number.isInteger(toIndex) ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= normalized.length ||
    toIndex >= normalized.length ||
    fromIndex === toIndex
  ) {
    return normalized;
  }

  const reordered = [...normalized];
  const [moved] = reordered.splice(fromIndex, 1);
  if (moved !== undefined) {
    reordered.splice(toIndex, 0, moved);
  }
  return reordered;
}

export function pinLanguageScopeToTop(
  pinnedScopes: readonly LanguageScope[],
  scope: LanguageScope,
): LanguageScope[] {
  const normalized = normalizePinnedLanguageScopes(pinnedScopes);
  const currentIndex = normalized.indexOf(scope);
  if (currentIndex <= 0) {
    return normalized;
  }
  return reorderPinnedLanguageScope(normalized, currentIndex, 0);
}
