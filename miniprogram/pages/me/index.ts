import {
  DEFAULT_PINNED_LANGUAGE_SCOPES,
  movePinnedLanguageScope,
  partitionLanguageScopes,
  togglePinnedLanguageScope,
  type LanguageScope,
  type LanguageScopeDefinition,
  type ReadMarker,
  type RepositorySlug,
} from "@github-rank-monitor/shared";
import {
  ensurePreferencesHydrated,
  getCachedPinnedLanguageScopes,
  isPreferencesHydrated,
  savePinnedLanguageScopes,
} from "../../services/preferences-service";
import {
  MAX_HYDRATED_READ_MARKERS,
  clearAllReadMarkers,
  ensureReadMarkersHydrated,
  isReadMarkersHydrated,
  listRecentReadMarkers,
} from "../../services/read-marker-service";
import { formatUtc8DateTime } from "../../utils/format";
import { getLanguageColor } from "../../utils/language-colors";
import {
  DEFAULT_NAV_METRICS,
  getNavMetrics,
  pickNavMetricsPatch,
} from "../../utils/nav-metrics";

const READ_MARKER_PAGE_STEP = 20;

type DisplayLanguageSlot = LanguageScopeDefinition & {
  readonly channelCode: string;
  readonly dotColor: string;
};

interface DisplayReadMarker {
  readonly slug: RepositorySlug;
  readonly owner: string;
  readonly name: string;
  readonly lastReadAtLabel: string;
}

interface MePageData {
  navTopPx: number;
  navHeightPx: number;
  capsuleRightPx: number;
  preferencesReady: boolean;
  isLoadingPreferences: boolean;
  preferencesLoadError: string;
  pinnedScopes: readonly DisplayLanguageSlot[];
  unpinnedScopes: readonly DisplayLanguageSlot[];
  isDefaultPinned: boolean;
  isLoadingReadMarkers: boolean;
  readMarkerLoadError: string;
  isClearingReadMarkers: boolean;
  totalReadCount: number;
  readCountLabel: string;
  visibleReadMarkers: readonly DisplayReadMarker[];
  hasMoreReadMarkers: boolean;
}

interface MePageCustom {
  visibleReadLimit: number;
  preferenceSaveSequence: number;
  refreshLanguageView(): void;
  refreshReadMarkerView(): void;
  hydratePreferences(forceRefresh?: boolean): Promise<void>;
  hydrateReadMarkers(forceRefresh?: boolean): Promise<void>;
  persistPinnedScopes(nextScopes: readonly LanguageScope[]): Promise<void>;
  onRetryPreferences(): void;
  onToggleLanguageScope(
    event: WechatMiniprogram.TouchEvent<{ scope?: LanguageScope }>,
  ): void;
  onMovePinnedScope(
    event: WechatMiniprogram.TouchEvent<{
      scope?: LanguageScope;
      direction?: "up" | "down";
    }>,
  ): void;
  onResetDefaultLanguages(): void;
  onTapReadMarker(
    event: WechatMiniprogram.TouchEvent<{ slug?: RepositorySlug }>,
  ): void;
  onShowMoreReadMarkers(): void;
  onRetryReadMarkers(): void;
  onClearAllReadMarkers(): void;
  executeClearAllReadMarkers(): Promise<void>;
}

function toLanguageSlots(
  items: readonly LanguageScopeDefinition[],
): DisplayLanguageSlot[] {
  return items.map((item, index) => ({
    ...item,
    channelCode: `CH.${String(index + 1).padStart(2, "0")}`,
    dotColor: getLanguageColor(item.scope),
  }));
}

function isMatchingDefaultPinned(
  pinnedScopes: readonly LanguageScopeDefinition[],
): boolean {
  if (pinnedScopes.length !== DEFAULT_PINNED_LANGUAGE_SCOPES.length) {
    return false;
  }
  return pinnedScopes.every(
    (definition, index) =>
      definition.scope === DEFAULT_PINNED_LANGUAGE_SCOPES[index],
  );
}

function formatReadCountLabel(totalReadCount: number): string {
  if (totalReadCount >= MAX_HYDRATED_READ_MARKERS) {
    return `最近 ${totalReadCount}+ 条已读记录`;
  }
  return `共 ${totalReadCount} 条已读记录`;
}

function toDisplayReadMarker(marker: ReadMarker): DisplayReadMarker {
  const slashIndex = marker.slug.indexOf("/");
  const owner = slashIndex > 0 ? marker.slug.slice(0, slashIndex) : "";
  const name =
    slashIndex > 0 ? marker.slug.slice(slashIndex + 1) : marker.slug;
  return {
    slug: marker.slug,
    owner,
    name,
    lastReadAtLabel: formatUtc8DateTime(marker.lastReadAt),
  };
}

const initialPartition = partitionLanguageScopes(
  getCachedPinnedLanguageScopes(),
);

Page<MePageData, MePageCustom>({
  visibleReadLimit: READ_MARKER_PAGE_STEP,
  preferenceSaveSequence: 0,

  data: {
    navTopPx: DEFAULT_NAV_METRICS.navTopPx,
    navHeightPx: DEFAULT_NAV_METRICS.navHeightPx,
    capsuleRightPx: DEFAULT_NAV_METRICS.capsuleRightPx,
    preferencesReady: isPreferencesHydrated(),
    isLoadingPreferences: false,
    preferencesLoadError: "",
    pinnedScopes: toLanguageSlots(initialPartition.pinned),
    unpinnedScopes: toLanguageSlots(initialPartition.unpinned),
    isDefaultPinned: isMatchingDefaultPinned(initialPartition.pinned),
    isLoadingReadMarkers: false,
    readMarkerLoadError: "",
    isClearingReadMarkers: false,
    totalReadCount: 0,
    readCountLabel: formatReadCountLabel(0),
    visibleReadMarkers: [],
    hasMoreReadMarkers: false,
  },

  onLoad() {
    const metrics = getNavMetrics();
    this.setData({
      navTopPx: metrics.navTopPx,
      navHeightPx: metrics.navHeightPx,
      capsuleRightPx: metrics.capsuleRightPx,
    });
    this.visibleReadLimit = READ_MARKER_PAGE_STEP;
    this.preferenceSaveSequence = 0;
    this.refreshLanguageView();
    this.refreshReadMarkerView();
    void this.hydratePreferences(false);
    void this.hydrateReadMarkers(false);
  },

  onShow() {
    const navPatch = pickNavMetricsPatch(this.data);
    if (navPatch) {
      this.setData(navPatch);
    }
    this.refreshLanguageView();
    this.refreshReadMarkerView();
    if (!isPreferencesHydrated()) {
      void this.hydratePreferences(false);
    }
    if (!isReadMarkersHydrated()) {
      void this.hydrateReadMarkers(false);
    }
  },

  async onPullDownRefresh() {
    await Promise.allSettled([
      this.hydratePreferences(true),
      this.hydrateReadMarkers(true),
    ]);
    this.refreshLanguageView();
    this.refreshReadMarkerView();
    wx.stopPullDownRefresh();
  },

  refreshLanguageView() {
    const { pinned, unpinned } = partitionLanguageScopes(
      getCachedPinnedLanguageScopes(),
    );
    this.setData({
      pinnedScopes: toLanguageSlots(pinned),
      unpinnedScopes: toLanguageSlots(unpinned),
      isDefaultPinned: isMatchingDefaultPinned(pinned),
    });
  },

  refreshReadMarkerView() {
    const allMarkers = listRecentReadMarkers();
    const visible = allMarkers
      .slice(0, this.visibleReadLimit)
      .map(toDisplayReadMarker);
    this.setData({
      totalReadCount: allMarkers.length,
      readCountLabel: formatReadCountLabel(allMarkers.length),
      visibleReadMarkers: visible,
      hasMoreReadMarkers: allMarkers.length > visible.length,
    });
  },

  async hydratePreferences(forceRefresh = false) {
    if (!forceRefresh && !this.data.preferencesReady) {
      this.setData({
        isLoadingPreferences: true,
        preferencesLoadError: "",
      });
    }

    try {
      await ensurePreferencesHydrated(forceRefresh);
      this.setData({
        preferencesReady: true,
        isLoadingPreferences: false,
        preferencesLoadError: "",
      });
      this.refreshLanguageView();
    } catch (error) {
      console.error("Failed to hydrate reader preferences:", error);
      if (this.data.preferencesReady) {
        wx.showToast({
          title: "置顶语言刷新失败，请稍后重试",
          icon: "none",
        });
        return;
      }
      this.setData({
        isLoadingPreferences: false,
        preferencesLoadError: "置顶语言加载失败，请重试后再编辑",
      });
    }
  },

  async hydrateReadMarkers(forceRefresh = false) {
    if (
      !forceRefresh &&
      !isReadMarkersHydrated() &&
      listRecentReadMarkers().length === 0
    ) {
      this.setData({
        isLoadingReadMarkers: true,
        readMarkerLoadError: "",
      });
    }

    try {
      await ensureReadMarkersHydrated(forceRefresh);
      this.setData({
        isLoadingReadMarkers: false,
        readMarkerLoadError: "",
      });
      this.refreshReadMarkerView();
    } catch (error) {
      console.error("Failed to load read markers:", error);
      const hasLocalMarkers = listRecentReadMarkers().length > 0;
      this.setData({
        isLoadingReadMarkers: false,
        readMarkerLoadError: hasLocalMarkers
          ? ""
          : "已读记录加载失败，请稍后重试",
      });
      this.refreshReadMarkerView();
    }
  },

  async persistPinnedScopes(nextScopes) {
    const mySaveSequence = ++this.preferenceSaveSequence;
    const savePromise = savePinnedLanguageScopes(nextScopes);
    this.refreshLanguageView();

    try {
      await savePromise;
      this.refreshLanguageView();
    } catch (error) {
      console.error("Failed to save pinned language scopes:", error);
      this.refreshLanguageView();
      if (mySaveSequence === this.preferenceSaveSequence) {
        wx.showToast({
          title: "置顶语言保存失败，请重试",
          icon: "none",
        });
      }
    }
  },

  onRetryPreferences() {
    void this.hydratePreferences(false);
  },

  onToggleLanguageScope(event) {
    if (!this.data.preferencesReady) {
      return;
    }
    const scope = event.currentTarget.dataset.scope;
    if (!scope) {
      return;
    }
    const nextScopes = togglePinnedLanguageScope(
      getCachedPinnedLanguageScopes(),
      scope,
    );
    void this.persistPinnedScopes(nextScopes);
  },

  onMovePinnedScope(event) {
    if (!this.data.preferencesReady) {
      return;
    }
    const scope = event.currentTarget.dataset.scope;
    const direction = event.currentTarget.dataset.direction;
    if (!scope || (direction !== "up" && direction !== "down")) {
      return;
    }

    const current = getCachedPinnedLanguageScopes();
    const nextScopes = movePinnedLanguageScope(current, scope, direction);
    const unchanged =
      nextScopes.length === current.length &&
      nextScopes.every((candidate, index) => candidate === current[index]);
    if (unchanged) {
      return;
    }

    void this.persistPinnedScopes(nextScopes);
  },

  onResetDefaultLanguages() {
    if (!this.data.preferencesReady || this.data.isDefaultPinned) {
      return;
    }
    void this.persistPinnedScopes(DEFAULT_PINNED_LANGUAGE_SCOPES);
  },

  onTapReadMarker(event) {
    const slug = event.currentTarget.dataset.slug;
    if (!slug) {
      return;
    }
    wx.navigateTo({
      url: `/pages/repository-detail/index?slug=${encodeURIComponent(slug)}`,
    });
  },

  onShowMoreReadMarkers() {
    this.visibleReadLimit += READ_MARKER_PAGE_STEP;
    this.refreshReadMarkerView();
  },

  onRetryReadMarkers() {
    void this.hydrateReadMarkers(false);
  },

  onShareAppMessage() {
    return {
      title: "星标雷达 · 发现热门开源仓库",
      path: "/pages/board/index",
    };
  },

  onClearAllReadMarkers() {
    if (this.data.totalReadCount === 0 || this.data.isClearingReadMarkers) {
      return;
    }

    wx.showModal({
      title: "清空全部已读记录",
      content:
        "清空后，榜单页中所有已读仓库将立即恢复为未读状态，且该操作不可恢复。",
      confirmText: "确认清空",
      confirmColor: "#FF6B5B",
      cancelText: "取消",
      success: (res) => {
        if (res.confirm) {
          void this.executeClearAllReadMarkers();
        }
      },
    });
  },

  async executeClearAllReadMarkers() {
    this.setData({ isClearingReadMarkers: true });

    try {
      await clearAllReadMarkers();
      this.visibleReadLimit = READ_MARKER_PAGE_STEP;
      this.setData({
        isClearingReadMarkers: false,
        readMarkerLoadError: "",
      });
      this.refreshReadMarkerView();
      wx.showToast({
        title: "已清空全部已读记录",
        icon: "success",
      });
    } catch (error) {
      console.error("Failed to clear all read markers:", error);
      this.setData({ isClearingReadMarkers: false });
      await this.hydrateReadMarkers(true);
      wx.showToast({
        title: "清空失败，请稍后重试",
        icon: "none",
      });
    }
  },
});
