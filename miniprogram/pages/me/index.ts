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
  clearAllReadMarkers,
  ensureReadMarkersHydrated,
  isReadMarkersHydrated,
  listRecentReadMarkers,
} from "../../services/read-marker-service";
import { formatUtc8DateTime } from "../../utils/format";

const READ_MARKER_PAGE_STEP = 20;

interface DisplayReadMarker {
  readonly slug: RepositorySlug;
  readonly owner: string;
  readonly name: string;
  readonly lastReadAtLabel: string;
}

interface MePageData {
  pinnedScopes: readonly LanguageScopeDefinition[];
  unpinnedScopes: readonly LanguageScopeDefinition[];
  isDefaultPinned: boolean;
  isLoadingReadMarkers: boolean;
  readMarkerLoadError: string;
  isClearingReadMarkers: boolean;
  totalReadCount: number;
  visibleReadMarkers: readonly DisplayReadMarker[];
  hasMoreReadMarkers: boolean;
}

interface MePageCustom {
  visibleReadLimit: number;
  refreshLanguageView(): void;
  refreshReadMarkerView(): void;
  hydratePreferences(): Promise<void>;
  hydrateReadMarkers(): Promise<void>;
  persistPinnedScopes(nextScopes: readonly LanguageScope[]): Promise<void>;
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

  data: {
    pinnedScopes: initialPartition.pinned,
    unpinnedScopes: initialPartition.unpinned,
    isDefaultPinned: isMatchingDefaultPinned(initialPartition.pinned),
    isLoadingReadMarkers: false,
    readMarkerLoadError: "",
    isClearingReadMarkers: false,
    totalReadCount: 0,
    visibleReadMarkers: [],
    hasMoreReadMarkers: false,
  },

  onLoad() {
    this.visibleReadLimit = READ_MARKER_PAGE_STEP;
    this.refreshLanguageView();
    this.refreshReadMarkerView();
    void this.hydratePreferences();
    void this.hydrateReadMarkers();
  },

  onShow() {
    this.refreshLanguageView();
    this.refreshReadMarkerView();
    if (!isPreferencesHydrated()) {
      void this.hydratePreferences();
    }
    if (!isReadMarkersHydrated()) {
      void this.hydrateReadMarkers();
    }
  },

  async onPullDownRefresh() {
    await Promise.allSettled([
      this.hydratePreferences(),
      this.hydrateReadMarkers(),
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
      pinnedScopes: pinned,
      unpinnedScopes: unpinned,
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
      visibleReadMarkers: visible,
      hasMoreReadMarkers: allMarkers.length > visible.length,
    });
  },

  async hydratePreferences() {
    try {
      await ensurePreferencesHydrated();
      this.refreshLanguageView();
    } catch (error) {
      console.warn("Failed to hydrate reader preferences:", error);
    }
  },

  async hydrateReadMarkers() {
    const alreadyHydrated = isReadMarkersHydrated();
    if (!alreadyHydrated && listRecentReadMarkers().length === 0) {
      this.setData({
        isLoadingReadMarkers: true,
        readMarkerLoadError: "",
      });
    }

    try {
      await ensureReadMarkersHydrated();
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
    const savePromise = savePinnedLanguageScopes(nextScopes);
    this.refreshLanguageView();

    try {
      await savePromise;
      this.refreshLanguageView();
    } catch (error) {
      console.error("Failed to save pinned language scopes:", error);
      this.refreshLanguageView();
      wx.showToast({
        title: "置顶语言保存失败，请重试",
        icon: "none",
      });
    }
  },

  onToggleLanguageScope(event) {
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
    if (this.data.isDefaultPinned) {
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
    void this.hydrateReadMarkers();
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
      confirmColor: "#cf222e",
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
      await this.hydrateReadMarkers();
      wx.showToast({
        title: "清空失败，请稍后重试",
        icon: "none",
      });
    }
  },
});
