import {
  BOOKMARK_SHELF_DEFINITIONS,
  BOOKMARK_SORT_MODE_DEFINITIONS,
  DEFAULT_BOOKMARK_SHELF,
  filterBookmarksByShelfAndKeyword,
  formatGrowthPercentage,
  getBookmarkShelfDefinition,
  isBookmarkShelf,
  isBookmarkSortMode,
  isLanguageScope,
  isPeriod,
  normalizeBookmarkShelf,
  repositoryDocId,
  sortBookmarksNewestFirst,
  sortEnrichedBookmarks,
  summarizeBookmarkPortfolio,
  type BookmarkShelf,
  type BookmarkShelfFilter,
  type BookmarkShelfIconName,
  type BookmarkSortMode,
  type BookmarkSortModeDefinition,
  type EnrichedBookmark,
  type LanguageScope,
  type Period,
  type RepositorySlug,
} from "@github-rank-monitor/shared";
import {
  getPendingDeferredBookmarkRemoval,
  loadEnrichedBookmarks,
  stageDeferredBookmarkRemoval,
  subscribeDeferredBookmarkRemoval,
  undoDeferredBookmarkRemoval,
  updateBookmarkShelf,
} from "../../services/bookmark-service";
import { formatCompactNumber, formatUtc8MonthDay } from "../../utils/format";
import { getLanguageColor } from "../../utils/language-colors";
import {
  DEFAULT_NAV_METRICS_DATA,
  syncPageNavMetrics,
} from "../../utils/nav-metrics";
import {
  clearBoardTabTarget,
  requestBoardTabTarget,
} from "../../utils/tab-focus";
import {
  getThemeRootClass,
  subscribeThemeChange,
  syncThemeFromSystem,
} from "../../utils/theme";

type PageStatus = "loading" | "ready" | "error";

const MANAGEMENT_TOOLS_THRESHOLD = 4;

interface ShelfFilterTab {
  readonly value: BookmarkShelfFilter;
  readonly iconName: BookmarkShelfIconName | "";
  readonly label: string;
  readonly count: number;
}

interface DisplayBookmark extends EnrichedBookmark {
  readonly totalStarsLabel: string;
  readonly briefOneLineText: string;
  readonly displaySummary: string;
  readonly hasBrief: boolean;
  readonly languageColor: string;
  readonly bookmarkedAtLabel: string;
  readonly hasStarGain: boolean;
  readonly starGainBadgeText: string;
  readonly lastRankedNotice: string;
  readonly shelfIconName: BookmarkShelfIconName;
  readonly shelfLabel: string;
  readonly canJumpPlacement: boolean;
}

interface LoadBookmarksOptions {
  readonly forceRefresh: boolean;
  readonly showLoading: boolean;
  readonly stopPullDown: boolean;
}

interface BookmarksPageData {
  themeClass: string;
  navTopPx: number;
  navHeightPx: number;
  capsuleRightPx: number;
  status: PageStatus;
  keyword: string;
  selectedShelf: BookmarkShelfFilter;
  sortMode: BookmarkSortMode;
  shelfTabs: ShelfFilterTab[];
  sortOptions: readonly BookmarkSortModeDefinition[];
  hasActiveFilter: boolean;
  showManagementTools: boolean;
  emptyFilterDescription: string;
  emptyFilterActionLabel: string;
  totalCount: number;
  rankedCount: number;
  totalWitnessedStarsDelta: number;
  totalWitnessedDeltaLabel: string;
  bookmarks: DisplayBookmark[];
  undoVisible: boolean;
  undoMessage: string;
  sheetVisible: boolean;
  sheetSlug: RepositorySlug | "";
  sheetCurrentShelf: BookmarkShelf;
  errorMessage: string;
}

interface BookmarksPageCustom {
  pageActive: boolean;
  requestSequence: number;
  shelfMutationSequence: number;
  allBookmarks: EnrichedBookmark[];
  updatingShelfDocIds: Set<string>;
  shelfMutationTokenByDocId: Map<string, number>;
  unsubscribeTheme: (() => void) | null;
  unsubscribeDeferredRemoval: (() => void) | null;
  loadBookmarks(options: LoadBookmarksOptions): Promise<void>;
  buildCurrentPortfolioViewData(): ReturnType<typeof buildPortfolioViewData>;
  restoreBookmarkIfMissing(entry: EnrichedBookmark, docId: string): boolean;
  syncUndoBarFromService(): void;
  applyFilter(): void;
  onGoToBoard(): void;
  onKeywordInput(event: WechatMiniprogram.Input): void;
  onClearKeyword(): void;
  onResetFilters(): void;
  onSelectShelfFilter(
    event: WechatMiniprogram.TouchEvent<{ shelf?: BookmarkShelfFilter }>,
  ): void;
  onSelectSortMode(
    event: WechatMiniprogram.TouchEvent<{ mode?: BookmarkSortMode }>,
  ): void;
  onOpenShelfSheet(
    event: WechatMiniprogram.TouchEvent<{ slug?: RepositorySlug }>,
  ): void;
  onCloseShelfSheet(): void;
  onSelectBookmarkShelf(
    event: WechatMiniprogram.CustomEvent<{ shelf?: BookmarkShelf }>,
  ): Promise<void>;
  onTapRankedPlacement(
    event: WechatMiniprogram.TouchEvent<{
      period?: Period | "";
      scope?: LanguageScope | "";
    }>,
  ): void;
  onTapBookmark(
    event: WechatMiniprogram.TouchEvent<{ slug?: RepositorySlug }>,
  ): void;
  onRemoveBookmark(
    event: WechatMiniprogram.TouchEvent<{ slug?: RepositorySlug }>,
  ): void;
  onUndoRemoveBookmark(): void;
  onRetry(): void;
}

function formatStarGainBadge(
  starsDelta: number,
  starsGrowthPct: number | null,
): string {
  if (!Number.isFinite(starsDelta) || starsDelta <= 0) {
    return "";
  }
  const deltaLabel = `+${formatCompactNumber(starsDelta)}`;
  const pctLabel = formatGrowthPercentage(starsGrowthPct);
  return pctLabel
    ? `自收藏 ▲ ${deltaLabel} (${pctLabel})`
    : `自收藏 ▲ ${deltaLabel}`;
}

function toDisplayBookmarks(
  bookmarks: readonly EnrichedBookmark[],
): DisplayBookmark[] {
  return bookmarks.map((entry) => {
    const totalStarsLabel = formatCompactNumber(entry.totalStars);
    const briefOneLineText =
      typeof entry.briefOneLine === "string" ? entry.briefOneLine.trim() : "";
    const fallbackDesc =
      typeof entry.description === "string" ? entry.description.trim() : "";
    const starGainBadgeText = formatStarGainBadge(
      entry.starsDeltaSinceBookmark,
      entry.starsGrowthPct,
    );
    const hasStarGain = starGainBadgeText.length > 0;
    const latestRankedDate = entry.isCurrentlyRanked
      ? ""
      : formatUtc8MonthDay(entry.latestRankedAt);
    const lastRankedNotice = latestRankedDate
      ? `最近上榜 ${latestRankedDate}`
      : "";
    const shelf = normalizeBookmarkShelf(entry.shelf);
    const shelfDef = getBookmarkShelfDefinition(shelf);
    const canJumpPlacement = Boolean(
      entry.topPlacementPeriod && entry.topPlacementLanguageScope,
    );

    return {
      ...entry,
      shelf,
      totalStarsLabel,
      briefOneLineText,
      displaySummary: briefOneLineText || fallbackDesc,
      hasBrief: Boolean(briefOneLineText),
      languageColor: getLanguageColor(entry.primaryLanguage),
      bookmarkedAtLabel: formatUtc8MonthDay(entry.bookmarkedAt),
      hasStarGain,
      starGainBadgeText,
      lastRankedNotice,
      shelfIconName: shelfDef.iconName,
      shelfLabel: shelfDef.label,
      canJumpPlacement,
    };
  });
}

function buildShelfTabs(
  totalCount: number,
  shelfCounts: Readonly<Record<BookmarkShelf, number>>,
): ShelfFilterTab[] {
  return [
    {
      value: "all",
      iconName: "",
      label: "全部",
      count: totalCount,
    },
    ...BOOKMARK_SHELF_DEFINITIONS.map((definition) => ({
      value: definition.shelf,
      iconName: definition.iconName,
      label: definition.label,
      count: shelfCounts[definition.shelf] ?? 0,
    })),
  ];
}

function patchBookmarkShelf(
  bookmarks: readonly EnrichedBookmark[],
  docId: string,
  shelf: BookmarkShelf,
): EnrichedBookmark[] {
  return bookmarks.map((entry) =>
    repositoryDocId(entry.slug) === docId ? { ...entry, shelf } : entry,
  );
}

function resolveEmptyFilterCopy(
  hasShelfFilter: boolean,
  hasKeyword: boolean,
): Pick<
  BookmarksPageData,
  "emptyFilterDescription" | "emptyFilterActionLabel"
> {
  if (hasShelfFilter && hasKeyword) {
    return {
      emptyFilterDescription: "当前分组下没有匹配的收藏仓库",
      emptyFilterActionLabel: "清空筛选条件",
    };
  }
  if (hasShelfFilter) {
    return {
      emptyFilterDescription: "该跟进分组暂时为空",
      emptyFilterActionLabel: "查看全部收藏",
    };
  }
  return {
    emptyFilterDescription: "没有匹配的收藏仓库",
    emptyFilterActionLabel: "清空筛选词",
  };
}

function buildPortfolioViewData(
  allBookmarks: readonly EnrichedBookmark[],
  keyword: string,
  selectedShelf: BookmarkShelfFilter,
  sortMode: BookmarkSortMode,
): Pick<
  BookmarksPageData,
  | "keyword"
  | "selectedShelf"
  | "shelfTabs"
  | "hasActiveFilter"
  | "showManagementTools"
  | "emptyFilterDescription"
  | "emptyFilterActionLabel"
  | "totalCount"
  | "rankedCount"
  | "totalWitnessedStarsDelta"
  | "totalWitnessedDeltaLabel"
  | "bookmarks"
> {
  const nextKeyword = allBookmarks.length === 0 ? "" : keyword;
  const nextShelf: BookmarkShelfFilter =
    allBookmarks.length === 0 ? "all" : selectedShelf;
  const summary = summarizeBookmarkPortfolio(allBookmarks);
  const filtered = filterBookmarksByShelfAndKeyword(allBookmarks, {
    shelf: nextShelf,
    keyword: nextKeyword,
  });
  const sorted = sortEnrichedBookmarks(filtered, sortMode);
  const totalWitnessedDeltaLabel =
    summary.totalWitnessedStarsDelta > 0
      ? `+${formatCompactNumber(summary.totalWitnessedStarsDelta)}`
      : "0";
  const hasKeyword = nextKeyword.trim().length > 0;
  const hasShelfFilter = nextShelf !== "all";
  const hasActiveFilter = hasKeyword || hasShelfFilter;
  const showManagementTools =
    summary.totalCount >= MANAGEMENT_TOOLS_THRESHOLD || hasActiveFilter;

  return {
    keyword: nextKeyword,
    selectedShelf: nextShelf,
    shelfTabs: buildShelfTabs(summary.totalCount, summary.shelfCounts),
    hasActiveFilter,
    showManagementTools,
    ...resolveEmptyFilterCopy(hasShelfFilter, hasKeyword),
    totalCount: summary.totalCount,
    rankedCount: summary.rankedCount,
    totalWitnessedStarsDelta: summary.totalWitnessedStarsDelta,
    totalWitnessedDeltaLabel,
    bookmarks: toDisplayBookmarks(sorted),
  };
}

Page<BookmarksPageData, BookmarksPageCustom>({
  pageActive: false,
  requestSequence: 0,
  shelfMutationSequence: 0,
  allBookmarks: [],
  updatingShelfDocIds: new Set<string>(),
  shelfMutationTokenByDocId: new Map<string, number>(),
  unsubscribeTheme: null,
  unsubscribeDeferredRemoval: null,

  data: {
    themeClass: getThemeRootClass(),
    ...DEFAULT_NAV_METRICS_DATA,
    status: "loading",
    sortMode: "recent",
    sortOptions: BOOKMARK_SORT_MODE_DEFINITIONS,
    ...buildPortfolioViewData([], "", "all", "recent"),
    undoVisible: false,
    undoMessage: "",
    sheetVisible: false,
    sheetSlug: "",
    sheetCurrentShelf: DEFAULT_BOOKMARK_SHELF,
    errorMessage: "",
  },

  onLoad() {
    syncPageNavMetrics(this);
    this.setData({ themeClass: getThemeRootClass() });
    this.unsubscribeTheme = subscribeThemeChange((nextTheme) => {
      this.setData({ themeClass: getThemeRootClass(nextTheme) });
    });
    this.unsubscribeDeferredRemoval = subscribeDeferredBookmarkRemoval(
      (event) => {
        if (event.kind === "committed") {
          this.syncUndoBarFromService();
          return;
        }
        if (event.kind === "failed") {
          const docId = repositoryDocId(event.entry.slug);
          this.restoreBookmarkIfMissing(event.entry, docId);
          this.setData({
            status: "ready",
            ...this.buildCurrentPortfolioViewData(),
            undoVisible: false,
            undoMessage: "",
          });
          if (this.pageActive) {
            wx.showToast({ title: "取消收藏失败，请重试", icon: "none" });
          }
        }
      },
    );
  },

  onShow() {
    this.pageActive = true;
    syncPageNavMetrics(this);
    const activeTheme = syncThemeFromSystem();
    const nextThemeClass = getThemeRootClass(activeTheme);
    if (this.data.themeClass !== nextThemeClass) {
      this.setData({ themeClass: nextThemeClass });
    }
    this.syncUndoBarFromService();
    void this.loadBookmarks({
      forceRefresh: false,
      showLoading:
        this.allBookmarks.length === 0 &&
        getPendingDeferredBookmarkRemoval() === null,
      stopPullDown: false,
    });
  },

  onHide() {
    this.pageActive = false;
    this.onCloseShelfSheet();
    // Do NOT flush pending deferred removal on brief tab switch; keep 5s Undo window alive!
  },

  onUnload() {
    this.pageActive = false;
    if (this.unsubscribeTheme) {
      this.unsubscribeTheme();
      this.unsubscribeTheme = null;
    }
    if (this.unsubscribeDeferredRemoval) {
      this.unsubscribeDeferredRemoval();
      this.unsubscribeDeferredRemoval = null;
    }
  },

  onPullDownRefresh() {
    void this.loadBookmarks({
      forceRefresh: true,
      showLoading: false,
      stopPullDown: true,
    });
  },

  onRetry() {
    void this.loadBookmarks({
      forceRefresh: true,
      showLoading: true,
      stopPullDown: false,
    });
  },

  onShareAppMessage() {
    return {
      title: "星标雷达 · 发现热门开源仓库",
      path: "/pages/board/index",
    };
  },

  onGoToBoard() {
    wx.switchTab({ url: "/pages/board/index" });
  },

  syncUndoBarFromService() {
    const pending = getPendingDeferredBookmarkRemoval();
    if (pending) {
      const nextMessage = `已移除 ${pending.entry.slug}`;
      if (!this.data.undoVisible || this.data.undoMessage !== nextMessage) {
        this.setData({
          undoVisible: true,
          undoMessage: nextMessage,
        });
      }
    } else if (this.data.undoVisible) {
      this.setData({
        undoVisible: false,
        undoMessage: "",
      });
    }
  },

  onKeywordInput(event) {
    this.setData({ keyword: event.detail.value ?? "" });
    this.applyFilter();
  },

  onClearKeyword() {
    if (!this.data.keyword) {
      return;
    }
    this.setData({ keyword: "" });
    this.applyFilter();
  },

  onResetFilters() {
    if (!this.data.keyword && this.data.selectedShelf === "all") {
      return;
    }
    this.setData({ keyword: "", selectedShelf: "all" });
    this.applyFilter();
  },

  onSelectShelfFilter(event) {
    const rawShelf = event.currentTarget.dataset.shelf;
    const nextShelf: BookmarkShelfFilter =
      rawShelf === "all" || isBookmarkShelf(rawShelf) ? rawShelf : "all";
    if (nextShelf === this.data.selectedShelf) {
      return;
    }
    this.setData({ selectedShelf: nextShelf });
    this.applyFilter();
  },

  onSelectSortMode(event) {
    const mode = event.currentTarget.dataset.mode;
    if (!isBookmarkSortMode(mode) || mode === this.data.sortMode) {
      return;
    }
    this.setData({ sortMode: mode });
    this.applyFilter();
  },

  onOpenShelfSheet(event) {
    const slug = event.currentTarget.dataset.slug;
    if (!slug) {
      return;
    }
    const docId = repositoryDocId(slug);
    if (this.updatingShelfDocIds.has(docId)) {
      return;
    }
    const entry = this.allBookmarks.find(
      (candidate) => repositoryDocId(candidate.slug) === docId,
    );
    if (!entry) {
      return;
    }
    this.setData({
      sheetVisible: true,
      sheetSlug: entry.slug,
      sheetCurrentShelf: normalizeBookmarkShelf(entry.shelf),
    });
  },

  onCloseShelfSheet() {
    if (!this.data.sheetVisible) {
      return;
    }
    this.setData({ sheetVisible: false });
  },

  async onSelectBookmarkShelf(event) {
    const nextShelf = event.detail?.shelf;
    const slug = this.data.sheetSlug;
    this.setData({ sheetVisible: false });

    if (!slug || !isBookmarkShelf(nextShelf)) {
      return;
    }

    const docId = repositoryDocId(slug);
    if (this.updatingShelfDocIds.has(docId)) {
      return;
    }

    const targetEntry = this.allBookmarks.find(
      (entry) => repositoryDocId(entry.slug) === docId,
    );
    if (!targetEntry) {
      return;
    }

    const previousShelf = normalizeBookmarkShelf(targetEntry.shelf);
    if (previousShelf === nextShelf) {
      return;
    }

    const token = ++this.shelfMutationSequence;
    this.shelfMutationTokenByDocId.set(docId, token);
    this.updatingShelfDocIds.add(docId);

    this.allBookmarks = patchBookmarkShelf(this.allBookmarks, docId, nextShelf);
    this.applyFilter();

    try {
      await updateBookmarkShelf(slug, nextShelf);
      if (this.shelfMutationTokenByDocId.get(docId) === token) {
        const def = getBookmarkShelfDefinition(nextShelf);
        wx.showToast({
          title: `已移至 ${def.label}`,
          icon: "none",
        });
      }
    } catch (error) {
      console.error("Failed to update bookmark shelf:", slug, error);
      if (this.shelfMutationTokenByDocId.get(docId) === token) {
        this.allBookmarks = patchBookmarkShelf(
          this.allBookmarks,
          docId,
          previousShelf,
        );
        this.applyFilter();
        wx.showToast({ title: "分组更新失败，请重试", icon: "none" });
      }
    } finally {
      this.updatingShelfDocIds.delete(docId);
    }
  },

  onTapRankedPlacement(event) {
    const { period, scope } = event.currentTarget.dataset;
    if (!isPeriod(period) || !isLanguageScope(scope)) {
      return;
    }
    requestBoardTabTarget({ period, languageScope: scope });
    wx.switchTab({
      url: "/pages/board/index",
      fail: () => {
        clearBoardTabTarget();
      },
    });
  },

  onTapBookmark(event) {
    const slug = event.currentTarget.dataset.slug;
    if (!slug) {
      return;
    }
    wx.navigateTo({
      url: `/pages/repository-detail/index?slug=${encodeURIComponent(slug)}`,
    });
  },

  onRemoveBookmark(event) {
    const slug = event.currentTarget.dataset.slug;
    if (!slug) {
      return;
    }
    const docId = repositoryDocId(slug);
    if (this.updatingShelfDocIds.has(docId)) {
      return;
    }

    const removedEntry = this.allBookmarks.find(
      (entry) => repositoryDocId(entry.slug) === docId,
    );
    if (!removedEntry) {
      return;
    }

    this.shelfMutationTokenByDocId.set(docId, ++this.shelfMutationSequence);
    const shouldCloseSheet =
      this.data.sheetVisible && this.data.sheetSlug === removedEntry.slug;

    this.allBookmarks = this.allBookmarks.filter(
      (entry) => repositoryDocId(entry.slug) !== docId,
    );
    stageDeferredBookmarkRemoval(removedEntry);

    this.setData({
      ...this.buildCurrentPortfolioViewData(),
      ...(shouldCloseSheet ? { sheetVisible: false } : {}),
      undoVisible: true,
      undoMessage: `已移除 ${removedEntry.slug}`,
    });
  },

  onUndoRemoveBookmark() {
    const restored = undoDeferredBookmarkRemoval();
    if (!restored) {
      if (this.data.undoVisible) {
        this.setData({ undoVisible: false, undoMessage: "" });
      }
      return;
    }

    this.restoreBookmarkIfMissing(restored, repositoryDocId(restored.slug));
    this.setData({
      status: "ready",
      ...this.buildCurrentPortfolioViewData(),
      undoVisible: false,
      undoMessage: "",
    });
  },

  buildCurrentPortfolioViewData() {
    return buildPortfolioViewData(
      this.allBookmarks,
      this.data.keyword,
      this.data.selectedShelf,
      this.data.sortMode,
    );
  },

  restoreBookmarkIfMissing(entry, docId) {
    const alreadyPresent = this.allBookmarks.some(
      (candidate) => repositoryDocId(candidate.slug) === docId,
    );
    if (alreadyPresent) {
      return false;
    }
    this.allBookmarks = sortBookmarksNewestFirst([...this.allBookmarks, entry]);
    return true;
  },

  applyFilter() {
    this.setData(this.buildCurrentPortfolioViewData());
  },

  async loadBookmarks(options) {
    const requestId = ++this.requestSequence;
    if (options.showLoading) {
      this.setData({ status: "loading", errorMessage: "" });
    }

    try {
      const enriched = await loadEnrichedBookmarks(options.forceRefresh);
      if (requestId !== this.requestSequence) {
        return;
      }

      const pendingDocId = getPendingDeferredBookmarkRemoval()?.docId ?? null;
      this.allBookmarks = enriched.filter((entry) => {
        const docId = repositoryDocId(entry.slug);
        return docId !== pendingDocId;
      });
      this.setData({
        status: "ready",
        ...this.buildCurrentPortfolioViewData(),
      });
      this.syncUndoBarFromService();
    } catch (error) {
      if (requestId !== this.requestSequence) {
        return;
      }

      console.error("Failed to load bookmarks:", error);
      if (
        !options.showLoading &&
        (this.allBookmarks.length > 0 ||
          getPendingDeferredBookmarkRemoval() !== null)
      ) {
        wx.showToast({ title: "刷新收藏失败", icon: "none" });
        return;
      }

      this.setData({
        status: "error",
        errorMessage: "收藏列表加载失败，请点击重试",
      });
    } finally {
      if (options.stopPullDown) {
        wx.stopPullDownRefresh();
      }
    }
  },
});
