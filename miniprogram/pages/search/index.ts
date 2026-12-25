import {
  DEFAULT_BOOKMARK_SHELF,
  LANGUAGE_SCOPE_DEFINITIONS,
  SEARCH_SORT_MODE_DEFINITIONS,
  buildHighlightedSlugSegments,
  buildHighlightedTextSegments,
  formatActivePlacementLabel,
  getBookmarkShelfDefinition,
  getFreshActivePlacements,
  getLanguageScopeDefinition,
  isBookmarkShelf,
  isLanguageScope,
  isSearchSortMode,
  normalizeBookmarkShelf,
  normalizeSearchQuery,
  repositoryDocId,
  resolvePrimaryLanguageForScope,
  type BookmarkShelf,
  type HighlightedTextSegment,
  type LanguageScope,
  type Repository,
  type RepositorySlug,
  type SearchSortMode,
  type SearchSortModeDefinition,
} from "@github-rank-monitor/shared";
import { fetchLatestCycleCapturedAt } from "../../services/board-service";
import {
  addBookmark,
  ensureBookmarksHydrated,
  getBookmarkInCache,
  isBookmarksHydrated,
  isSlugBookmarkedInCache,
  removeBookmark,
  updateBookmarkShelf,
} from "../../services/bookmark-service";
import {
  ensureReadMarkersHydrated,
  getCachedReadMarkers,
  isReadMarkersHydrated,
} from "../../services/read-marker-service";
import {
  clearRecentSearchQueries,
  loadRecentSearchQueries,
  saveRecentSearchQuery,
  searchCollectedRepositories,
} from "../../services/search-service";
import { formatCompactNumber, formatUtc8MonthDay } from "../../utils/format";
import { getLanguageColor } from "../../utils/language-colors";
import {
  DEFAULT_NAV_METRICS_DATA,
  getNavMetricsData,
  syncPageNavMetrics,
  type NavMetricsData,
} from "../../utils/nav-metrics";
import {
  getThemeRootClass,
  subscribeThemeChange,
  syncThemeFromSystem,
} from "../../utils/theme";

type SearchStatus = "idle" | "loading" | "ready" | "empty" | "error";

const SEARCH_DEBOUNCE_MS = 350;
const BOOKMARK_SHELF_BAR_MS = 3200;

interface LanguageFilterOption {
  readonly scope: LanguageScope;
  readonly label: string;
  readonly color: string;
}

interface DisplayTextSegment extends HighlightedTextSegment {
  readonly key: number;
}

interface DisplayHighlightedTag {
  readonly text: string;
  readonly segments: readonly DisplayTextSegment[];
}

interface DisplaySearchResult {
  readonly docId: string;
  readonly slug: RepositorySlug;
  readonly owner: string;
  readonly name: string;
  readonly ownerSegments: readonly DisplayTextSegment[];
  readonly nameSegments: readonly DisplayTextSegment[];
  readonly primaryLanguage: string;
  readonly languageColor: string;
  readonly totalStarsLabel: string;
  readonly latestRankedLabel: string;
  readonly displaySummary: string;
  readonly summarySegments: readonly DisplayTextSegment[];
  readonly hasBrief: boolean;
  readonly displayTags: readonly DisplayHighlightedTag[];
  readonly activePlacementLabel: string;
  readonly isArchived: boolean;
  readonly isRead: boolean;
  readonly isBookmarked: boolean;
}

const LANGUAGE_SUGGESTION_SCOPES: readonly LanguageScope[] = [
  "typescript",
  "python",
  "rust",
  "go",
  "cpp",
  "vue",
];

const LANGUAGE_SUGGESTIONS: readonly LanguageFilterOption[] =
  LANGUAGE_SUGGESTION_SCOPES.map((scope) => ({
    scope,
    label: getLanguageScopeDefinition(scope).label,
    color: getLanguageColor(scope),
  }));

const TOPIC_SUGGESTIONS: readonly string[] = [
  "Agent",
  "CLI",
  "终端",
  "知识库",
  "自动化",
  "3D",
];

const RECOVERY_KEYWORDS: readonly string[] = [
  "Agent",
  "CLI",
  "Python",
  "TypeScript",
  "Rust",
  "Go",
];

const LANGUAGE_FILTER_OPTIONS: readonly LanguageFilterOption[] =
  LANGUAGE_SCOPE_DEFINITIONS.map((definition) => ({
    scope: definition.scope,
    label: definition.label,
    color:
      definition.scope === "all" ? "" : getLanguageColor(definition.scope),
  }));

interface ExecuteSearchOptions {
  readonly recordRecent?: boolean;
}

interface SearchPageData extends NavMetricsData {
  themeClass: string;
  canNavigateBack: boolean;
  status: SearchStatus;
  query: string;
  autoFocus: boolean;
  sortMode: SearchSortMode;
  sortModeOptions: readonly SearchSortModeDefinition[];
  activeLanguageScope: LanguageScope;
  activeLanguageLabel: string;
  languageScrollIntoView: string;
  languageFilterOptions: readonly LanguageFilterOption[];
  recentSearches: readonly string[];
  languageSuggestions: readonly LanguageFilterOption[];
  topicSuggestions: readonly string[];
  recoveryKeywords: readonly string[];
  results: DisplaySearchResult[];
  hasMore: boolean;
  loadingMore: boolean;
  errorMessage: string;
  shelfBarVisible: boolean;
  shelfBarSlug: RepositorySlug | "";
  shelfBarMessage: string;
  shelfSheetVisible: boolean;
  shelfSheetSlug: RepositorySlug | "";
  shelfSheetCurrent: BookmarkShelf;
}

interface SearchPageCustom {
  debounceTimer: ReturnType<typeof setTimeout> | null;
  shelfBarTimer: ReturnType<typeof setTimeout> | null;
  requestSequence: number;
  currentPage: number;
  activeExecutedQuery: string;
  activeRequestKey: string;
  latestCycleCapturedAt: string | null;
  loadedDocIds: Set<string>;
  repositoriesByDocId: Map<string, Repository>;
  inFlightBookmarkSlugs: Set<string>;
  isPageActive: boolean;
  isUnloaded: boolean;
  unsubscribeTheme: (() => void) | null;
  clearDebounceTimer(): void;
  clearShelfBar(): void;
  showBookmarkShelfBar(slug: RepositorySlug, shelf: BookmarkShelf): void;
  buildRequestKey(
    query: string,
    sortMode: SearchSortMode,
    scope: LanguageScope,
  ): string;
  applyLanguageScope(scope: LanguageScope, triggerSearch?: boolean): void;
  syncReaderBadges(): void;
  syncRecentSearches(): void;
  hydrateReaderCaches(): void;
  resetToIdle(clearQuery: boolean): void;
  scheduleSearch(rawQuery: string): void;
  executeSearch(
    rawQuery: string,
    pageIndex: number,
    options?: ExecuteSearchOptions,
  ): Promise<void>;
  onNavigateBack(): void;
  onQueryInput(event: WechatMiniprogram.Input): void;
  onConfirmSearch(): void;
  onClearQuery(): void;
  onClearRecentSearches(): void;
  onTapSuggestion(
    event: WechatMiniprogram.TouchEvent<{ keyword?: string }>,
  ): void;
  onTapLanguageSuggestion(
    event: WechatMiniprogram.TouchEvent<{ scope?: LanguageScope }>,
  ): void;
  onSelectSortMode(
    event: WechatMiniprogram.TouchEvent<{ sort?: SearchSortMode }>,
  ): void;
  onSelectLanguageScope(
    event: WechatMiniprogram.TouchEvent<{ scope?: LanguageScope }>,
  ): void;
  onClearLanguageFilter(): void;
  onToggleBookmark(
    event: WechatMiniprogram.TouchEvent<{ slug?: RepositorySlug }>,
  ): Promise<void>;
  onOpenShelfFromBar(): void;
  onCloseShelfSheet(): void;
  onSelectBookmarkShelf(
    event: WechatMiniprogram.CustomEvent<{ shelf?: BookmarkShelf }>,
  ): Promise<void>;
  onLoadMore(): void;
  onRetry(): void;
  onTapResult(
    event: WechatMiniprogram.TouchEvent<{ slug?: RepositorySlug }>,
  ): void;
}

function safeDecodeParam(raw: string | undefined): string {
  if (!raw) {
    return "";
  }
  try {
    return decodeURIComponent(raw).trim();
  } catch {
    return raw.trim();
  }
}

function buildRecoveryKeywords(rawQuery: string): string[] {
  const normalized = normalizeSearchQuery(rawQuery).normalizedQuery;
  return RECOVERY_KEYWORDS.filter(
    (keyword) => keyword.toLowerCase() !== normalized,
  ).slice(0, 5);
}

function toDisplaySegments(
  segments: readonly HighlightedTextSegment[],
): DisplayTextSegment[] {
  return segments.map((segment, index) => ({
    key: index,
    text: segment.text,
    matched: segment.matched,
  }));
}

function areStringListsEqual(
  left: readonly string[],
  right: readonly string[],
): boolean {
  if (left.length !== right.length) {
    return false;
  }
  for (let index = 0; index < left.length; index += 1) {
    if (left[index] !== right[index]) {
      return false;
    }
  }
  return true;
}

function toDisplayResult(
  repository: Repository,
  activeQuery: string,
  readMarkerDocIds: ReadonlyMap<string, unknown>,
  latestCycleCapturedAt: string | null,
): DisplaySearchResult {
  const docId = repositoryDocId(repository.slug);
  const totalStarsLabel = formatCompactNumber(repository.totalStars);
  const briefOneLineText =
    typeof repository.brief?.oneLinePositioning === "string"
      ? repository.brief.oneLinePositioning.trim()
      : "";
  const fallbackDesc =
    typeof repository.description === "string"
      ? repository.description.trim()
      : "";
  const displaySummary = briefOneLineText || fallbackDesc;
  const rawTags = repository.brief?.technologyTags?.length
    ? repository.brief.technologyTags
    : repository.topics;
  const displayTags: DisplayHighlightedTag[] = rawTags
    .slice(0, 3)
    .map((tag) => ({
      text: tag,
      segments: toDisplaySegments(
        buildHighlightedTextSegments(tag, activeQuery),
      ),
    }));
  const slugSegments = buildHighlightedSlugSegments(
    repository.owner,
    repository.name,
    activeQuery,
  );
  const freshPlacements = getFreshActivePlacements(
    repository,
    latestCycleCapturedAt,
  );
  const topPlacement = freshPlacements[0];
  const activePlacementLabel = topPlacement
    ? formatActivePlacementLabel(topPlacement)
    : "";

  return {
    docId,
    slug: repository.slug,
    owner: repository.owner,
    name: repository.name,
    ownerSegments: toDisplaySegments(slugSegments.ownerSegments),
    nameSegments: toDisplaySegments(slugSegments.nameSegments),
    primaryLanguage: repository.primaryLanguage ?? "",
    languageColor: getLanguageColor(repository.primaryLanguage),
    totalStarsLabel,
    latestRankedLabel: formatUtc8MonthDay(repository.latestRankedAt),
    displaySummary,
    summarySegments: displaySummary
      ? toDisplaySegments(
          buildHighlightedTextSegments(displaySummary, activeQuery),
        )
      : [],
    hasBrief: Boolean(briefOneLineText),
    displayTags,
    activePlacementLabel,
    isArchived: repository.isArchived === true,
    isRead: readMarkerDocIds.has(docId),
    isBookmarked: isSlugBookmarkedInCache(repository.slug),
  };
}

Page<SearchPageData, SearchPageCustom>({
  debounceTimer: null,
  shelfBarTimer: null,
  requestSequence: 0,
  currentPage: 0,
  activeExecutedQuery: "",
  activeRequestKey: "",
  latestCycleCapturedAt: null,
  loadedDocIds: new Set<string>(),
  repositoriesByDocId: new Map<string, Repository>(),
  inFlightBookmarkSlugs: new Set<string>(),
  isPageActive: false,
  isUnloaded: false,
  unsubscribeTheme: null,

  data: {
    themeClass: getThemeRootClass(),
    ...DEFAULT_NAV_METRICS_DATA,
    canNavigateBack: true,
    status: "idle",
    query: "",
    autoFocus: true,
    sortMode: "stars",
    sortModeOptions: SEARCH_SORT_MODE_DEFINITIONS,
    activeLanguageScope: "all",
    activeLanguageLabel: getLanguageScopeDefinition("all").label,
    languageScrollIntoView: "",
    languageFilterOptions: LANGUAGE_FILTER_OPTIONS,
    recentSearches: [],
    languageSuggestions: LANGUAGE_SUGGESTIONS,
    topicSuggestions: TOPIC_SUGGESTIONS,
    recoveryKeywords: RECOVERY_KEYWORDS.slice(0, 5),
    results: [],
    hasMore: false,
    loadingMore: false,
    errorMessage: "",
    shelfBarVisible: false,
    shelfBarSlug: "",
    shelfBarMessage: "",
    shelfSheetVisible: false,
    shelfSheetSlug: "",
    shelfSheetCurrent: DEFAULT_BOOKMARK_SHELF,
  },

  onLoad(options?: Record<string, string | undefined>) {
    this.isPageActive = true;
    this.isUnloaded = false;
    this.loadedDocIds = new Set<string>();
    this.repositoriesByDocId = new Map<string, Repository>();
    this.inFlightBookmarkSlugs = new Set<string>();
    this.activeExecutedQuery = "";
    this.activeRequestKey = "";
    this.latestCycleCapturedAt = null;
    this.currentPage = 0;
    this.shelfBarTimer = null;
    this.unsubscribeTheme = subscribeThemeChange((nextTheme) => {
      this.setData({ themeClass: getThemeRootClass(nextTheme) });
    });

    const canNavigateBack = getCurrentPages().length > 1;
    const recentSearches = loadRecentSearchQueries();
    const initialQuery = safeDecodeParam(options?.q);
    const decodedSort = safeDecodeParam(options?.sort);
    const decodedScope = safeDecodeParam(options?.scope);
    const initialSortMode: SearchSortMode = isSearchSortMode(decodedSort)
      ? decodedSort
      : "stars";
    const initialScope: LanguageScope = isLanguageScope(decodedScope)
      ? decodedScope
      : "all";

    this.setData({
      themeClass: getThemeRootClass(),
      ...getNavMetricsData(),
      canNavigateBack,
      recentSearches,
      sortMode: initialSortMode,
      activeLanguageScope: initialScope,
      activeLanguageLabel: getLanguageScopeDefinition(initialScope).label,
      languageScrollIntoView:
        initialScope !== "all" ? `lang-filter-${initialScope}` : "",
      recoveryKeywords: buildRecoveryKeywords(initialQuery),
      ...(initialQuery || initialScope !== "all"
        ? { query: initialQuery, autoFocus: false }
        : {}),
    });

    this.hydrateReaderCaches();

    if (initialQuery || initialScope !== "all") {
      void this.executeSearch(initialQuery, 0, {
        recordRecent: Boolean(initialQuery),
      });
    }
  },

  onShow() {
    this.isPageActive = true;
    syncPageNavMetrics(this);
    const activeTheme = syncThemeFromSystem();
    const nextThemeClass = getThemeRootClass(activeTheme);
    if (this.data.themeClass !== nextThemeClass) {
      this.setData({ themeClass: nextThemeClass });
    }
    this.syncRecentSearches();
    this.syncReaderBadges();
  },

  onHide() {
    this.isPageActive = false;
    this.clearDebounceTimer();
    this.clearShelfBar();
    if (this.data.shelfSheetVisible) {
      this.setData({ shelfSheetVisible: false });
    }
  },

  onUnload() {
    this.isPageActive = false;
    this.isUnloaded = true;
    this.clearDebounceTimer();
    this.clearShelfBar();
    this.requestSequence += 1;
    this.loadedDocIds.clear();
    this.repositoriesByDocId.clear();
    this.inFlightBookmarkSlugs.clear();
    if (this.unsubscribeTheme) {
      this.unsubscribeTheme();
      this.unsubscribeTheme = null;
    }
  },

  onReachBottom() {
    this.onLoadMore();
  },

  clearDebounceTimer() {
    if (this.debounceTimer !== null) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
  },

  clearShelfBar() {
    if (this.shelfBarTimer !== null) {
      clearTimeout(this.shelfBarTimer);
      this.shelfBarTimer = null;
    }
    if (this.data.shelfBarVisible || this.data.shelfBarSlug) {
      this.setData({
        shelfBarVisible: false,
        shelfBarSlug: "",
        shelfBarMessage: "",
      });
    }
  },

  showBookmarkShelfBar(slug, shelf) {
    if (this.shelfBarTimer !== null) {
      clearTimeout(this.shelfBarTimer);
      this.shelfBarTimer = null;
    }
    const label = getBookmarkShelfDefinition(normalizeBookmarkShelf(shelf)).label;
    this.setData({
      shelfBarVisible: true,
      shelfBarSlug: slug,
      shelfBarMessage: `已加入收藏（${label}）`,
    });
    this.shelfBarTimer = setTimeout(() => {
      this.shelfBarTimer = null;
      this.setData({
        shelfBarVisible: false,
        shelfBarSlug: "",
        shelfBarMessage: "",
      });
    }, BOOKMARK_SHELF_BAR_MS);
  },

  buildRequestKey(query, sortMode, scope) {
    return `${normalizeSearchQuery(query).normalizedQuery}|${sortMode}|${scope}`;
  },

  applyLanguageScope(scope, triggerSearch = true) {
    if (scope === this.data.activeLanguageScope) {
      return;
    }
    this.clearDebounceTimer();
    const isQueryEmpty = normalizeSearchQuery(this.data.query).isEmpty;
    if (scope === "all" && isQueryEmpty) {
      this.resetToIdle(false);
      return;
    }

    this.setData({
      activeLanguageScope: scope,
      activeLanguageLabel: getLanguageScopeDefinition(scope).label,
      languageScrollIntoView: `lang-filter-${scope}`,
    });
    if (triggerSearch && (!isQueryEmpty || scope !== "all")) {
      void this.executeSearch(this.data.query, 0);
    }
  },

  syncRecentSearches() {
    const latest = loadRecentSearchQueries();
    if (!areStringListsEqual(latest, this.data.recentSearches)) {
      this.setData({ recentSearches: latest });
    }
  },

  hydrateReaderCaches() {
    if (!isBookmarksHydrated()) {
      void ensureBookmarksHydrated()
        .then(() => {
          if (!this.isUnloaded) {
            this.syncReaderBadges();
          }
        })
        .catch((error) => {
          console.warn("Search bookmark hydration failed:", error);
        });
    }

    if (!isReadMarkersHydrated()) {
      void ensureReadMarkersHydrated()
        .then(() => {
          if (!this.isUnloaded) {
            this.syncReaderBadges();
          }
        })
        .catch((error) => {
          console.warn("Search read-marker hydration failed:", error);
        });
    }
  },

  syncReaderBadges() {
    if (this.data.results.length === 0) {
      return;
    }
    const readMarkers = getCachedReadMarkers();
    let changed = false;
    const updatedResults = this.data.results.map((item) => {
      const nextRead = readMarkers.has(item.docId);
      const nextBookmarked = isSlugBookmarkedInCache(item.slug);
      if (nextRead === item.isRead && nextBookmarked === item.isBookmarked) {
        return item;
      }
      changed = true;
      return {
        ...item,
        isRead: nextRead,
        isBookmarked: nextBookmarked,
      };
    });
    if (changed) {
      this.setData({ results: updatedResults });
    }
  },

  resetToIdle(clearQuery) {
    this.clearDebounceTimer();
    this.requestSequence += 1;
    this.currentPage = 0;
    this.activeExecutedQuery = "";
    this.activeRequestKey = "";
    this.loadedDocIds.clear();
    this.repositoriesByDocId.clear();
    this.setData({
      status: "idle",
      ...(clearQuery ? { query: "" } : {}),
      activeLanguageScope: "all",
      activeLanguageLabel: getLanguageScopeDefinition("all").label,
      languageScrollIntoView: "lang-filter-all",
      results: [],
      hasMore: false,
      loadingMore: false,
      errorMessage: "",
      recoveryKeywords: buildRecoveryKeywords(""),
    });
  },

  scheduleSearch(rawQuery) {
    this.clearDebounceTimer();
    const parsed = normalizeSearchQuery(rawQuery);
    const hasLanguageFilter = this.data.activeLanguageScope !== "all";

    if (parsed.isEmpty && !hasLanguageFilter) {
      this.resetToIdle(false);
      return;
    }

    // Eliminate 350ms idle dead-zone: transition immediately to active searching feedback
    if (this.data.status === "idle") {
      this.setData({ status: "loading", errorMessage: "" });
    }

    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null;
      void this.executeSearch(rawQuery, 0);
    }, SEARCH_DEBOUNCE_MS);
  },

  onNavigateBack() {
    if (this.data.canNavigateBack) {
      wx.navigateBack({
        fail: () => {
          wx.switchTab({ url: "/pages/board/index" });
        },
      });
      return;
    }
    wx.switchTab({ url: "/pages/board/index" });
  },

  onQueryInput(event) {
    const query = event.detail.value ?? "";
    this.setData({ query });
    this.scheduleSearch(query);
  },

  onConfirmSearch() {
    this.clearDebounceTimer();
    void this.executeSearch(this.data.query, 0, { recordRecent: true });
  },

  onClearQuery() {
    this.resetToIdle(true);
  },

  onClearRecentSearches() {
    const cleared = clearRecentSearchQueries();
    this.setData({ recentSearches: cleared });
  },

  onTapSuggestion(event) {
    const keyword = event.currentTarget.dataset.keyword;
    if (!keyword) {
      return;
    }
    this.clearDebounceTimer();
    this.setData({
      query: keyword,
      autoFocus: false,
      activeLanguageScope: "all",
      activeLanguageLabel: getLanguageScopeDefinition("all").label,
      languageScrollIntoView: "lang-filter-all",
    });
    void this.executeSearch(keyword, 0, { recordRecent: true });
  },

  onTapLanguageSuggestion(event) {
    const scope = event.currentTarget.dataset.scope;
    if (!isLanguageScope(scope) || scope === "all") {
      return;
    }
    this.clearDebounceTimer();
    this.setData({
      query: "",
      autoFocus: false,
      activeLanguageScope: scope,
      activeLanguageLabel: getLanguageScopeDefinition(scope).label,
      languageScrollIntoView: `lang-filter-${scope}`,
    });
    void this.executeSearch("", 0);
  },

  onSelectSortMode(event) {
    const nextSort = event.currentTarget.dataset.sort;
    if (!isSearchSortMode(nextSort) || nextSort === this.data.sortMode) {
      return;
    }
    this.clearDebounceTimer();
    this.setData({ sortMode: nextSort });
    if (
      !normalizeSearchQuery(this.data.query).isEmpty ||
      this.data.activeLanguageScope !== "all"
    ) {
      void this.executeSearch(this.data.query, 0);
    }
  },

  onSelectLanguageScope(event) {
    const nextScope = event.currentTarget.dataset.scope;
    if (!isLanguageScope(nextScope)) {
      return;
    }
    this.applyLanguageScope(nextScope, true);
  },

  onClearLanguageFilter() {
    this.applyLanguageScope("all", true);
  },

  async onToggleBookmark(event) {
    const slug = event.currentTarget.dataset.slug;
    if (!slug || this.inFlightBookmarkSlugs.has(slug)) {
      return;
    }

    const docId = repositoryDocId(slug);
    const repository = this.repositoriesByDocId.get(docId);
    if (!repository) {
      return;
    }

    this.inFlightBookmarkSlugs.add(slug);
    let wasBookmarked = false;
    try {
      if (!isBookmarksHydrated()) {
        try {
          await ensureBookmarksHydrated();
        } catch (hydrationError) {
          console.error(
            "Failed to hydrate bookmarks before toggling in search:",
            slug,
            hydrationError,
          );
          if (this.isPageActive) {
            wx.showToast({
              title: "收藏状态同步中，请稍后重试",
              icon: "none",
            });
          }
          return;
        }
      }

      if (this.isUnloaded) {
        return;
      }

      wasBookmarked = isSlugBookmarkedInCache(slug);
      const syncPromise = wasBookmarked
        ? removeBookmark(slug)
        : addBookmark(repository);
      this.syncReaderBadges();

      await syncPromise;
      if (!this.isUnloaded) {
        this.syncReaderBadges();
        if (!wasBookmarked) {
          const bookmark = getBookmarkInCache(slug);
          this.showBookmarkShelfBar(
            slug,
            normalizeBookmarkShelf(bookmark?.shelf),
          );
        } else if (this.data.shelfBarSlug === slug) {
          this.clearShelfBar();
        }
      }
    } catch (error) {
      console.error("Failed to toggle bookmark in search:", slug, error);
      if (!this.isUnloaded) {
        this.syncReaderBadges();
      }
      if (this.isPageActive) {
        wx.showToast({
          title: wasBookmarked ? "取消收藏失败，请重试" : "收藏失败，请重试",
          icon: "none",
        });
      }
    } finally {
      this.inFlightBookmarkSlugs.delete(slug);
    }
  },

  onOpenShelfFromBar() {
    const slug = this.data.shelfBarSlug;
    this.clearShelfBar();
    if (!slug) {
      return;
    }
    const bookmark = getBookmarkInCache(slug);
    if (!bookmark) {
      return;
    }
    this.setData({
      shelfSheetVisible: true,
      shelfSheetSlug: slug,
      shelfSheetCurrent: normalizeBookmarkShelf(bookmark.shelf),
    });
  },

  onCloseShelfSheet() {
    if (!this.data.shelfSheetVisible) {
      return;
    }
    this.setData({
      shelfSheetVisible: false,
      shelfSheetSlug: "",
    });
  },

  async onSelectBookmarkShelf(event) {
    const nextShelf = event.detail?.shelf;
    const slug = this.data.shelfSheetSlug;
    this.setData({
      shelfSheetVisible: false,
      shelfSheetSlug: "",
    });
    if (!slug || !isBookmarkShelf(nextShelf)) {
      return;
    }
    try {
      await updateBookmarkShelf(slug, nextShelf);
      const label = getBookmarkShelfDefinition(nextShelf).label;
      wx.showToast({ title: `已归类到「${label}」`, icon: "none" });
    } catch (error) {
      console.error("Failed to update bookmark shelf from search:", slug, error);
      wx.showToast({ title: "分组更新失败，请重试", icon: "none" });
    }
  },

  onLoadMore() {
    const expectedKey = this.buildRequestKey(
      this.data.query,
      this.data.sortMode,
      this.data.activeLanguageScope,
    );
    if (
      this.debounceTimer !== null ||
      this.data.status !== "ready" ||
      !this.data.hasMore ||
      this.data.loadingMore ||
      this.activeRequestKey !== expectedKey
    ) {
      return;
    }
    void this.executeSearch(this.activeExecutedQuery, this.currentPage + 1);
  },

  onRetry() {
    this.clearDebounceTimer();
    void this.executeSearch(this.data.query, 0);
  },

  onTapResult(event) {
    const slug = event.currentTarget.dataset.slug;
    if (!slug) {
      return;
    }
    this.clearDebounceTimer();
    const queryToRecord = this.activeExecutedQuery.trim();
    if (queryToRecord) {
      const nextRecent = saveRecentSearchQuery(queryToRecord);
      this.setData({ recentSearches: nextRecent });
    }
    wx.navigateTo({
      url: `/pages/repository-detail/index?slug=${encodeURIComponent(slug)}`,
    });
  },

  async executeSearch(rawQuery, pageIndex, options = {}) {
    const parsed = normalizeSearchQuery(rawQuery);
    const sortMode = this.data.sortMode;
    const scope = this.data.activeLanguageScope;
    const primaryLanguage = resolvePrimaryLanguageForScope(scope);

    if (parsed.isEmpty && !primaryLanguage) {
      this.resetToIdle(true);
      return;
    }

    const requestKey = this.buildRequestKey(rawQuery, sortMode, scope);
    const requestId = ++this.requestSequence;
    const isInitialPage = pageIndex === 0;

    if (isInitialPage && options.recordRecent && !parsed.isEmpty) {
      const nextRecent = saveRecentSearchQuery(rawQuery);
      this.setData({ recentSearches: nextRecent });
    }

    if (isInitialPage) {
      this.currentPage = 0;
      this.activeExecutedQuery = rawQuery;
      this.activeRequestKey = requestKey;
      this.loadedDocIds.clear();
      this.repositoriesByDocId.clear();
      this.setData({
        status: "loading",
        results: [],
        hasMore: false,
        loadingMore: false,
        errorMessage: "",
        recoveryKeywords: buildRecoveryKeywords(rawQuery),
      });
    } else {
      this.setData({ loadingMore: true });
    }

    try {
      const watermarkPromise =
        this.latestCycleCapturedAt !== null
          ? Promise.resolve(this.latestCycleCapturedAt)
          : fetchLatestCycleCapturedAt().catch(() => null);
      const [response, latestCycleCapturedAt] = await Promise.all([
        searchCollectedRepositories(rawQuery, pageIndex, {
          sortBy: sortMode,
          primaryLanguage,
        }),
        watermarkPromise,
      ]);
      if (requestId !== this.requestSequence || this.isUnloaded) {
        return;
      }

      if (latestCycleCapturedAt) {
        this.latestCycleCapturedAt = latestCycleCapturedAt;
      }

      const readMarkers = getCachedReadMarkers();
      const freshResults: DisplaySearchResult[] = [];
      for (const repository of response.repositories) {
        const docId = repositoryDocId(repository.slug);
        if (this.loadedDocIds.has(docId)) {
          continue;
        }
        this.loadedDocIds.add(docId);
        this.repositoriesByDocId.set(docId, repository);
        freshResults.push(
          toDisplayResult(
            repository,
            rawQuery,
            readMarkers,
            this.latestCycleCapturedAt,
          ),
        );
      }

      const combined = isInitialPage
        ? freshResults
        : [...this.data.results, ...freshResults];
      this.currentPage = pageIndex;

      if (combined.length === 0) {
        this.setData({
          status: "empty",
          results: [],
          hasMore: false,
          loadingMore: false,
        });
        return;
      }

      // Automatically record successful debounced keyword searches into recent history
      const recentPatch =
        isInitialPage && !parsed.isEmpty
          ? { recentSearches: saveRecentSearchQuery(rawQuery) }
          : {};

      this.setData({
        status: "ready",
        results: combined,
        hasMore: response.hasMore,
        loadingMore: false,
        ...recentPatch,
      });
    } catch (error) {
      if (requestId !== this.requestSequence || this.isUnloaded) {
        return;
      }

      console.error("Repository search failed:", rawQuery, pageIndex, error);
      if (!isInitialPage) {
        this.setData({ loadingMore: false });
        if (this.isPageActive) {
          wx.showToast({ title: "加载更多失败，请重试", icon: "none" });
        }
        return;
      }

      this.setData({
        status: "error",
        results: [],
        hasMore: false,
        loadingMore: false,
        errorMessage: "搜索请求失败，请点击重试",
      });
    }
  },

  onShareAppMessage() {
    const trimmed = this.data.query.trim();
    if (!trimmed && this.data.activeLanguageScope === "all") {
      return {
        title: "星标雷达 · 搜索收录的 GitHub 热门开源仓库",
        path: "/pages/search/index",
      };
    }

    const params: string[] = [];
    if (trimmed) {
      params.push(`q=${encodeURIComponent(trimmed)}`);
    }
    if (this.data.sortMode !== "stars") {
      params.push(`sort=${this.data.sortMode}`);
    }
    if (this.data.activeLanguageScope !== "all") {
      params.push(`scope=${this.data.activeLanguageScope}`);
    }

    return {
      title: trimmed
        ? `在星标雷达搜索「${trimmed}」`
        : `在星标雷达浏览 ${this.data.activeLanguageLabel} 开源仓库`,
      path: `/pages/search/index?${params.join("&")}`,
    };
  },
});
