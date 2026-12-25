import {
  READ_HISTORY_PAGE_STEP,
  collectReadMarkerLanguages,
  filterReadMarkerItems,
  type ReadMarker,
  type RepositorySlug,
} from "@github-rank-monitor/shared";
import {
  clearAllReadMarkers,
  ensureAllReadMarkersHydrated,
  ensureReadMarkerMetadataBackfilled,
  getBackfilledReadMarkerMetaMap,
  getCachedReadMarkerBySlug,
  hasMoreRemoteReadMarkers,
  invalidateReadMarkerMetadataBackfill,
  isAllReadMarkersHydrated,
  listRecentReadMarkers,
  restoreReadMarker,
  unmarkRepositoryAsRead,
} from "../../services/read-marker-service";
import { getLanguageColor } from "../../utils/language-colors";
import {
  DEFAULT_NAV_METRICS_DATA,
  getNavMetricsData,
  syncPageNavMetrics,
  type NavMetricsData,
} from "../../utils/nav-metrics";
import {
  formatReadCountSummary,
  groupDisplayReadMarkersByTimeBucket,
  toDisplayReadMarker,
  type DisplayReadHistoryGroup,
  type DisplayReadMarker,
} from "../../utils/read-history-view";
import {
  getThemeRootClass,
  subscribeThemeChange,
  syncThemeFromSystem,
} from "../../utils/theme";

const UNDO_UNMARK_DURATION_MS = 4000;

interface LanguageFilterPill {
  readonly key: string;
  readonly label: string;
  readonly count: number;
  readonly color: string;
}

interface ReadHistoryPageData extends NavMetricsData {
  themeClass: string;
  canNavigateBack: boolean;
  isLoading: boolean;
  isExpandingAll: boolean;
  loadError: string;
  isClearingAll: boolean;
  keyword: string;
  isKeywordActive: boolean;
  activeLanguage: string;
  languageFilters: readonly LanguageFilterPill[];
  totalReadCount: number;
  filteredCount: number;
  visibleCount: number;
  toolbarCountLabel: string;
  hasMore: boolean;
  groupedSections: readonly DisplayReadHistoryGroup[];
  flatResults: readonly DisplayReadMarker[];
  undoBarVisible: boolean;
  undoBarMessage: string;
}

interface ReadHistoryPageCustom {
  visibleLimit: number;
  clearGeneration: number;
  undoTimer: ReturnType<typeof setTimeout> | null;
  pendingUndoMarker: ReadMarker | null;
  isRestoringUndo: boolean;
  lastInspectedSlug: RepositorySlug | "";
  isPageActive: boolean;
  isUnloaded: boolean;
  inFlightUnmarkSlugs: Set<string>;
  unsubscribeTheme: (() => void) | null;
  clearUndoBar(): void;
  showUndoBar(marker: ReadMarker): void;
  refreshView(triggerBackfill?: boolean): void;
  hydrateAllReadMarkers(forceRefresh?: boolean): Promise<void>;
  onNavigateBack(): void;
  onExploreBoards(): void;
  onKeywordInput(event: WechatMiniprogram.Input): void;
  onClearKeyword(): void;
  onSelectLanguage(
    event: WechatMiniprogram.TouchEvent<{ language?: string }>,
  ): void;
  onClearAllFilters(): void;
  onTapReadMarker(
    event: WechatMiniprogram.TouchEvent<{ slug?: RepositorySlug }>,
  ): void;
  onUnmarkRead(
    event: WechatMiniprogram.TouchEvent<{ slug?: RepositorySlug }>,
  ): Promise<void>;
  onUndoUnmarkRead(): Promise<void>;
  onLoadMore(): void;
  onRetry(): void;
  onClearAllReadMarkers(): void;
  executeClearAllReadMarkers(): Promise<void>;
}

Page<ReadHistoryPageData, ReadHistoryPageCustom>({
  visibleLimit: READ_HISTORY_PAGE_STEP,
  clearGeneration: 0,
  undoTimer: null,
  pendingUndoMarker: null,
  isRestoringUndo: false,
  lastInspectedSlug: "",
  isPageActive: false,
  isUnloaded: false,
  inFlightUnmarkSlugs: new Set<string>(),
  unsubscribeTheme: null,

  data: {
    themeClass: getThemeRootClass(),
    ...DEFAULT_NAV_METRICS_DATA,
    canNavigateBack: true,
    isLoading: false,
    isExpandingAll: false,
    loadError: "",
    isClearingAll: false,
    keyword: "",
    isKeywordActive: false,
    activeLanguage: "all",
    languageFilters: [],
    totalReadCount: 0,
    filteredCount: 0,
    visibleCount: 0,
    toolbarCountLabel: "共 0 条已读",
    hasMore: false,
    groupedSections: [],
    flatResults: [],
    undoBarVisible: false,
    undoBarMessage: "",
  },

  onLoad() {
    this.isPageActive = true;
    this.isUnloaded = false;
    this.visibleLimit = READ_HISTORY_PAGE_STEP;
    this.clearGeneration = 0;
    this.lastInspectedSlug = "";
    this.isRestoringUndo = false;
    this.inFlightUnmarkSlugs = new Set<string>();
    this.clearUndoBar();
    this.unsubscribeTheme = subscribeThemeChange((nextTheme) => {
      this.setData({ themeClass: getThemeRootClass(nextTheme) });
    });

    const canNavigateBack = getCurrentPages().length > 1;
    this.setData({
      themeClass: getThemeRootClass(),
      ...getNavMetricsData(),
      canNavigateBack,
    });

    this.refreshView(true);
    void this.hydrateAllReadMarkers(false);
  },

  onShow() {
    this.isPageActive = true;
    syncPageNavMetrics(this);
    const activeTheme = syncThemeFromSystem();
    const nextThemeClass = getThemeRootClass(activeTheme);
    if (this.data.themeClass !== nextThemeClass) {
      this.setData({ themeClass: nextThemeClass });
    }

    // Re-project smoothly without forcing scroll jump when returning from repository detail
    this.lastInspectedSlug = "";
    this.refreshView(true);

    if (!isAllReadMarkersHydrated()) {
      void this.hydrateAllReadMarkers(false);
    }
  },

  onHide() {
    this.isPageActive = false;
    this.clearUndoBar();
  },

  onUnload() {
    this.isPageActive = false;
    this.isUnloaded = true;
    this.clearUndoBar();
    this.inFlightUnmarkSlugs.clear();
    if (this.unsubscribeTheme) {
      this.unsubscribeTheme();
      this.unsubscribeTheme = null;
    }
  },

  onReachBottom() {
    this.onLoadMore();
  },

  async onPullDownRefresh() {
    this.clearUndoBar();
    await this.hydrateAllReadMarkers(true);
    if (!this.isUnloaded) {
      invalidateReadMarkerMetadataBackfill();
      this.refreshView(true);
    }
    wx.stopPullDownRefresh();
  },

  clearUndoBar() {
    if (this.undoTimer !== null) {
      clearTimeout(this.undoTimer);
      this.undoTimer = null;
    }
    this.pendingUndoMarker = null;
    if (
      !this.isUnloaded &&
      (this.data.undoBarVisible || this.data.undoBarMessage)
    ) {
      this.setData({
        undoBarVisible: false,
        undoBarMessage: "",
      });
    }
  },

  showUndoBar(marker) {
    if (this.undoTimer !== null) {
      clearTimeout(this.undoTimer);
      this.undoTimer = null;
    }
    this.pendingUndoMarker = marker;
    const slashIndex = marker.slug.indexOf("/");
    const repoName =
      slashIndex > 0 ? marker.slug.slice(slashIndex + 1) : marker.slug;
    this.setData({
      undoBarVisible: true,
      undoBarMessage: `已将 ${repoName} 恢复为未读`,
    });
    this.undoTimer = setTimeout(() => {
      this.undoTimer = null;
      this.pendingUndoMarker = null;
      if (!this.isUnloaded) {
        this.setData({
          undoBarVisible: false,
          undoBarMessage: "",
        });
      }
    }, UNDO_UNMARK_DURATION_MS);
  },

  refreshView(triggerBackfill = true) {
    const allMarkers = listRecentReadMarkers();
    const backfilledMap = getBackfilledReadMarkerMetaMap();
    const trimmedKeyword = this.data.keyword.trim();
    const isKeywordActive = trimmedKeyword.length > 0;

    const allDisplay = allMarkers.map((marker) =>
      toDisplayReadMarker(marker, backfilledMap, trimmedKeyword),
    );

    const facets = collectReadMarkerLanguages(allDisplay);
    const languageFilters: LanguageFilterPill[] =
      facets.length >= 2
        ? [
            {
              key: "all",
              label: "全部",
              count: allDisplay.length,
              color: "",
            },
            ...facets.map((facet) => ({
              key: facet.language,
              label: facet.language,
              count: facet.count,
              color: getLanguageColor(facet.language),
            })),
          ]
        : [];

    let effectiveLanguage = this.data.activeLanguage;
    if (
      effectiveLanguage !== "all" &&
      !facets.some(
        (facet) =>
          facet.language.toLowerCase() === effectiveLanguage.toLowerCase(),
      )
    ) {
      effectiveLanguage = "all";
    }

    const filteredDisplay = filterReadMarkerItems(allDisplay, {
      keyword: trimmedKeyword,
      primaryLanguage: effectiveLanguage,
    });
    const visibleDisplay = filteredDisplay.slice(0, this.visibleLimit);
    const hasMore = filteredDisplay.length > visibleDisplay.length;
    const hasMoreRemote = hasMoreRemoteReadMarkers();
    const countSummary = formatReadCountSummary(allMarkers.length, hasMoreRemote);
    const isFiltering = isKeywordActive || effectiveLanguage !== "all";
    const toolbarCountLabel = isFiltering
      ? `匹配 ${filteredDisplay.length} / ${countSummary.countText} 条`
      : hasMoreRemote
        ? `最近 ${countSummary.countText} 条已读`
        : `共 ${countSummary.countText} 条已读`;

    const groupedSections = isKeywordActive
      ? []
      : groupDisplayReadMarkersByTimeBucket(visibleDisplay, new Date());

    this.setData({
      activeLanguage: effectiveLanguage,
      isKeywordActive,
      languageFilters,
      totalReadCount: allMarkers.length,
      filteredCount: filteredDisplay.length,
      visibleCount: visibleDisplay.length,
      toolbarCountLabel,
      hasMore,
      groupedSections,
      flatResults: isKeywordActive ? visibleDisplay : [],
    });

    if (triggerBackfill && visibleDisplay.length > 0) {
      const visibleSlugSet = new Set(visibleDisplay.map((item) => item.slug));
      const markersToBackfill = allMarkers.filter((marker) =>
        visibleSlugSet.has(marker.slug),
      );
      void ensureReadMarkerMetadataBackfilled(markersToBackfill).then(
        (updated) => {
          if (updated && !this.isUnloaded) {
            this.refreshView(false);
          }
        },
      );
    }
  },

  async hydrateAllReadMarkers(forceRefresh = false) {
    const existingCount = listRecentReadMarkers().length;
    if (!forceRefresh && existingCount === 0 && !isAllReadMarkersHydrated()) {
      this.setData({
        isLoading: true,
        loadError: "",
      });
    } else if (!forceRefresh && existingCount > 0 && hasMoreRemoteReadMarkers()) {
      this.setData({
        isExpandingAll: true,
        loadError: "",
      });
    }

    try {
      await ensureAllReadMarkersHydrated(forceRefresh);
      if (this.isUnloaded) {
        return;
      }
      this.setData({
        isLoading: false,
        isExpandingAll: false,
        loadError: "",
      });
      this.refreshView(true);
    } catch (error) {
      console.error("Failed to hydrate full read markers:", error);
      if (this.isUnloaded) {
        return;
      }
      const hasLocalMarkers = listRecentReadMarkers().length > 0;
      this.setData({
        isLoading: false,
        isExpandingAll: false,
        loadError: hasLocalMarkers ? "" : "已读记录加载失败，请稍后重试",
      });
      if (hasLocalMarkers && this.isPageActive) {
        wx.showToast({
          title: "同步更早记录失败，暂展示本地缓存",
          icon: "none",
        });
      }
      this.refreshView(true);
    }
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

  onExploreBoards() {
    wx.switchTab({ url: "/pages/board/index" });
  },

  onKeywordInput(event) {
    const keyword = event.detail.value ?? "";
    this.visibleLimit = READ_HISTORY_PAGE_STEP;
    this.setData({ keyword });
    this.refreshView(false);
  },

  onClearKeyword() {
    if (!this.data.keyword) {
      return;
    }
    this.visibleLimit = READ_HISTORY_PAGE_STEP;
    this.setData({ keyword: "" });
    this.refreshView(true);
  },

  onSelectLanguage(event) {
    const language = event.currentTarget.dataset.language;
    if (!language || language === this.data.activeLanguage) {
      return;
    }
    this.visibleLimit = READ_HISTORY_PAGE_STEP;
    this.setData({ activeLanguage: language });
    this.refreshView(true);
  },

  onClearAllFilters() {
    this.visibleLimit = READ_HISTORY_PAGE_STEP;
    this.setData({
      keyword: "",
      activeLanguage: "all",
    });
    this.refreshView(true);
  },

  onTapReadMarker(event) {
    const slug = event.currentTarget.dataset.slug;
    if (!slug) {
      return;
    }
    this.lastInspectedSlug = slug;
    wx.navigateTo({
      url: `/pages/repository-detail/index?slug=${encodeURIComponent(slug)}`,
    });
  },

  async onUnmarkRead(event) {
    const slug = event.currentTarget.dataset.slug;
    if (
      !slug ||
      this.inFlightUnmarkSlugs.has(slug) ||
      this.data.isClearingAll
    ) {
      return;
    }

    const myClearGeneration = this.clearGeneration;
    const savedMarker = getCachedReadMarkerBySlug(slug);
    this.inFlightUnmarkSlugs.add(slug);
    const removePromise = unmarkRepositoryAsRead(slug);
    this.refreshView(true);

    if (savedMarker && this.isPageActive) {
      this.showUndoBar(savedMarker);
    }

    try {
      await removePromise;
    } catch (error) {
      console.error("Failed to unmark read marker:", slug, error);
      if (this.pendingUndoMarker?.slug === slug) {
        this.clearUndoBar();
      }
      if (this.isPageActive && myClearGeneration === this.clearGeneration) {
        wx.showToast({
          title: "恢复未读失败，请重试",
          icon: "none",
        });
      }
    } finally {
      this.inFlightUnmarkSlugs.delete(slug);
      if (!this.isUnloaded && myClearGeneration === this.clearGeneration) {
        this.refreshView(true);
      }
    }
  },

  async onUndoUnmarkRead() {
    const marker = this.pendingUndoMarker;
    if (!marker || this.isRestoringUndo || this.data.isClearingAll) {
      return;
    }

    const myClearGeneration = this.clearGeneration;
    this.isRestoringUndo = true;
    this.clearUndoBar();

    const restorePromise = restoreReadMarker(marker);
    this.refreshView(true);

    try {
      await restorePromise;
      if (this.isPageActive && myClearGeneration === this.clearGeneration) {
        wx.showToast({
          title: "已撤销恢复未读",
          icon: "none",
          duration: 1400,
        });
      }
    } catch (error) {
      console.error("Failed to restore read marker:", marker.slug, error);
      if (this.isPageActive && myClearGeneration === this.clearGeneration) {
        wx.showToast({
          title: "撤销失败，请稍后重试",
          icon: "none",
        });
      }
    } finally {
      this.isRestoringUndo = false;
      if (!this.isUnloaded && myClearGeneration === this.clearGeneration) {
        this.refreshView(true);
      }
    }
  },

  onLoadMore() {
    if (
      !this.data.hasMore ||
      this.data.isLoading ||
      this.data.isClearingAll
    ) {
      return;
    }
    this.visibleLimit += READ_HISTORY_PAGE_STEP;
    this.refreshView(true);
  },

  onRetry() {
    void this.hydrateAllReadMarkers(false);
  },

  onClearAllReadMarkers() {
    if (this.data.totalReadCount === 0 || this.data.isClearingAll) {
      return;
    }

    wx.showModal({
      title: "清空全部已读记录",
      content:
        "清空后，榜单页中所有已读仓库将立即恢复为未读状态，且该操作不可恢复。",
      confirmText: "确认清空",
      confirmColor: "#D9483B",
      cancelText: "取消",
      success: (res) => {
        if (res.confirm) {
          void this.executeClearAllReadMarkers();
        }
      },
    });
  },

  async executeClearAllReadMarkers() {
    this.clearUndoBar();
    this.setData({ isClearingAll: true });

    try {
      await clearAllReadMarkers();
      this.visibleLimit = READ_HISTORY_PAGE_STEP;
      this.clearGeneration += 1;
      this.inFlightUnmarkSlugs.clear();
      if (!this.isUnloaded) {
        this.setData({
          isClearingAll: false,
          loadError: "",
          keyword: "",
          activeLanguage: "all",
        });
        this.refreshView(false);
      }
      if (this.isPageActive) {
        wx.showToast({
          title: "已清空全部已读记录",
          icon: "success",
        });
      }
    } catch (error) {
      console.error("Failed to clear all read markers:", error);
      if (!this.isUnloaded) {
        this.setData({ isClearingAll: false });
      }
      await this.hydrateAllReadMarkers(true);
      if (this.isPageActive) {
        wx.showToast({
          title: "清空失败，请稍后重试",
          icon: "none",
        });
      }
    }
  },

  onShareAppMessage() {
    return {
      title: "星标雷达 · 发现热门开源仓库",
      path: "/pages/board/index",
    };
  },
});
