import {
  BOOKMARK_SHELF_DEFINITIONS,
  BOOKMARK_SORT_MODE_DEFINITIONS,
  DEFAULT_BOOKMARK_SHELF,
  filterBookmarksByShelfAndKeyword,
  formatGrowthPercentage,
  getBookmarkShelfDefinition,
  isBookmarkShelf,
  isBookmarkSortMode,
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
  type RepositorySlug,
} from "@github-rank-monitor/shared";
import {
  loadEnrichedBookmarks,
  removeBookmark,
  updateBookmarkShelf,
} from "../../services/bookmark-service";
import { formatCompactNumber, formatUtc8MonthDay } from "../../utils/format";
import { getLanguageColor } from "../../utils/language-colors";
import {
  DEFAULT_NAV_METRICS_DATA,
  syncPageNavMetrics,
} from "../../utils/nav-metrics";

type PageStatus = "loading" | "ready" | "error";

const REMOVE_UNDO_DURATION_MS = 5000;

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
}

interface PendingBookmarkRemoval {
  readonly entry: EnrichedBookmark;
  readonly docId: string;
  readonly timer: ReturnType<typeof setTimeout>;
}

interface LoadBookmarksOptions {
  readonly forceRefresh: boolean;
  readonly showLoading: boolean;
  readonly stopPullDown: boolean;
}

interface BookmarksPageData {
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
  pendingRemoval: PendingBookmarkRemoval | null;
  removingDocIds: Set<string>;
  updatingShelfDocIds: Set<string>;
  shelfMutationTokenByDocId: Map<string, number>;
  loadBookmarks(options: LoadBookmarksOptions): Promise<void>;
  buildCurrentPortfolioViewData(): ReturnType<typeof buildPortfolioViewData>;
  restoreBookmarkIfMissing(entry: EnrichedBookmark, docId: string): boolean;
  applyFilter(): void;
  flushPendingRemoval(options?: { readonly hideUndo?: boolean }): void;
  commitRemoval(entry: EnrichedBookmark, docId: string): Promise<void>;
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

  return {
    keyword: nextKeyword,
    selectedShelf: nextShelf,
    shelfTabs: buildShelfTabs(summary.totalCount, summary.shelfCounts),
    hasActiveFilter: hasKeyword || hasShelfFilter,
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
  pendingRemoval: null,
  removingDocIds: new Set<string>(),
  updatingShelfDocIds: new Set<string>(),
  shelfMutationTokenByDocId: new Map<string, number>(),

  data: {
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
  },

  onShow() {
    this.pageActive = true;
    syncPageNavMetrics(this);
    void this.loadBookmarks({
      forceRefresh: false,
      showLoading: this.allBookmarks.length === 0 && this.removingDocIds.size === 0,
      stopPullDown: false,
    });
  },

  onHide() {
    this.pageActive = false;
    this.onCloseShelfSheet();
    this.flushPendingRemoval();
  },

  onUnload() {
    this.pageActive = false;
    this.flushPendingRemoval();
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
    if (this.updatingShelfDocIds.has(docId) || this.removingDocIds.has(docId)) {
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
    if (this.updatingShelfDocIds.has(docId) || this.removingDocIds.has(docId)) {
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
    if (
      this.removingDocIds.has(docId) ||
      this.updatingShelfDocIds.has(docId)
    ) {
      return;
    }

    const removedEntry = this.allBookmarks.find(
      (entry) => repositoryDocId(entry.slug) === docId,
    );
    if (!removedEntry) {
      return;
    }

    // Commit any previously staged pending deletion before staging the next one
    // without flickering the Undo bar off and back on in separate setData calls.
    this.flushPendingRemoval({ hideUndo: false });

    this.shelfMutationTokenByDocId.set(docId, ++this.shelfMutationSequence);
    const shouldCloseSheet =
      this.data.sheetVisible && this.data.sheetSlug === removedEntry.slug;

    this.allBookmarks = this.allBookmarks.filter(
      (entry) => repositoryDocId(entry.slug) !== docId,
    );

    const timer = setTimeout(() => {
      this.flushPendingRemoval();
    }, REMOVE_UNDO_DURATION_MS);

    this.pendingRemoval = {
      entry: removedEntry,
      docId,
      timer,
    };

    this.setData({
      ...this.buildCurrentPortfolioViewData(),
      ...(shouldCloseSheet ? { sheetVisible: false } : {}),
      undoVisible: true,
      undoMessage: `已移除 ${removedEntry.slug}`,
    });
  },

  onUndoRemoveBookmark() {
    const pending = this.pendingRemoval;
    if (!pending) {
      if (this.data.undoVisible) {
        this.setData({ undoVisible: false, undoMessage: "" });
      }
      return;
    }

    clearTimeout(pending.timer);
    this.pendingRemoval = null;
    this.restoreBookmarkIfMissing(pending.entry, pending.docId);

    this.setData({
      status: "ready",
      ...this.buildCurrentPortfolioViewData(),
      undoVisible: false,
      undoMessage: "",
    });
  },

  flushPendingRemoval(options) {
    const pending = this.pendingRemoval;
    if (!pending) {
      return;
    }

    clearTimeout(pending.timer);
    this.pendingRemoval = null;

    if (options?.hideUndo !== false && this.data.undoVisible) {
      this.setData({ undoVisible: false, undoMessage: "" });
    }

    void this.commitRemoval(pending.entry, pending.docId);
  },

  async commitRemoval(entry, docId) {
    if (this.removingDocIds.has(docId)) {
      return;
    }

    this.removingDocIds.add(docId);
    try {
      await removeBookmark(entry.slug);
    } catch (error) {
      console.error("Failed to remove bookmark:", entry.slug, error);
      if (this.pageActive) {
        if (this.restoreBookmarkIfMissing(entry, docId)) {
          this.setData({
            status: "ready",
            ...this.buildCurrentPortfolioViewData(),
          });
        }
        wx.showToast({ title: "取消收藏失败，请重试", icon: "none" });
      }
    } finally {
      this.removingDocIds.delete(docId);
    }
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

      const pendingDocId = this.pendingRemoval?.docId ?? null;
      this.allBookmarks = enriched.filter((entry) => {
        const docId = repositoryDocId(entry.slug);
        return !this.removingDocIds.has(docId) && docId !== pendingDocId;
      });
      this.setData({
        status: "ready",
        ...this.buildCurrentPortfolioViewData(),
      });
    } catch (error) {
      if (requestId !== this.requestSequence) {
        return;
      }

      console.error("Failed to load bookmarks:", error);
      if (
        !options.showLoading &&
        (this.allBookmarks.length > 0 || this.pendingRemoval !== null)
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
