import {
  DEFAULT_PINNED_LANGUAGE_SCOPES,
  ME_RECENT_READ_PREVIEW_LIMIT,
  partitionLanguageScopes,
  pinLanguageScopeToTop,
  reorderPinnedLanguageScope,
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
  ensureReadMarkerMetadataBackfilled,
  ensureReadMarkersHydrated,
  getBackfilledReadMarkerMetaMap,
  getCachedReadMarkerBySlug,
  hasMoreRemoteReadMarkers,
  invalidateReadMarkerMetadataBackfill,
  isReadMarkersHydrated,
  listRecentReadMarkers,
  restoreReadMarker,
  unmarkRepositoryAsRead,
} from "../../services/read-marker-service";
import { getLanguageColor } from "../../utils/language-colors";
import {
  DEFAULT_NAV_METRICS_DATA,
  syncPageNavMetrics,
} from "../../utils/nav-metrics";
import {
  formatReadCountSummary,
  toDisplayReadMarker,
  type DisplayReadMarker,
} from "../../utils/read-history-view";
import { consumeMePinnedLanguageScopesFocus } from "../../utils/tab-focus";
import {
  getThemePreference,
  getThemeRootClass,
  isThemePreference,
  setThemePreference,
  subscribeThemeChange,
  syncThemeFromSystem,
  type ThemePreference,
} from "../../utils/theme";

const PINNED_SAVE_DEBOUNCE_MS = 400;
const PINNED_LIST_GAP_RPX = 12;
const FALLBACK_ROW_PITCH_RPX = 102;
const UNDO_UNMARK_DURATION_MS = 4000;

interface ThemeOptionDefinition {
  readonly mode: ThemePreference;
  readonly label: string;
  readonly iconName: "moon" | "sun" | "monitor";
}

const THEME_OPTIONS: readonly ThemeOptionDefinition[] = [
  { mode: "dark", label: "深空暗色", iconName: "moon" },
  { mode: "light", label: "晴空浅色", iconName: "sun" },
  { mode: "system", label: "跟随微信", iconName: "monitor" },
];

type DisplayLanguageSlot = LanguageScopeDefinition & {
  readonly dotColor: string;
};

interface MePageData {
  themeClass: string;
  themePreference: ThemePreference;
  themeOptions: readonly ThemeOptionDefinition[];
  navTopPx: number;
  navHeightPx: number;
  capsuleRightPx: number;
  navBarBottomPx: number;
  preferencesReady: boolean;
  isLoadingPreferences: boolean;
  preferencesLoadError: string;
  isEditingLanguages: boolean;
  pinnedRowPitchPx: number;
  pinnedScopes: readonly DisplayLanguageSlot[];
  unpinnedScopes: readonly DisplayLanguageSlot[];
  isDefaultPinned: boolean;
  isLoadingReadMarkers: boolean;
  readMarkerLoadError: string;
  totalReadCount: number;
  previewLimit: number;
  statusReadMetricLabel: string;
  readCountLabel: string;
  viewAllReadLabel: string;
  hasMoreThanPreview: boolean;
  visibleReadMarkers: readonly DisplayReadMarker[];
  undoBarVisible: boolean;
  undoBarMessage: string;
}

interface MePageCustom {
  preferenceSaveSequence: number;
  draftPinnedScopes: LanguageScope[] | null;
  pendingSaveTimer: ReturnType<typeof setTimeout> | null;
  pendingSaveErrorToast: boolean;
  undoTimer: ReturnType<typeof setTimeout> | null;
  pendingUndoMarker: ReadMarker | null;
  isRestoringUndo: boolean;
  isPageActive: boolean;
  isUnloaded: boolean;
  inFlightUnmarkSlugs: Set<string>;
  unsubscribeTheme: (() => void) | null;
  getEffectivePinnedScopes(): LanguageScope[];
  clearPendingSaveTimer(): void;
  clearUndoBar(): void;
  showUndoBar(marker: ReadMarker): void;
  applyPinnedScopesDraft(nextScopes: readonly LanguageScope[]): void;
  flushPendingPinnedSave(): Promise<void>;
  measurePinnedRowPitch(): void;
  refreshLanguageView(): void;
  refreshReadMarkerView(triggerBackfill?: boolean): void;
  hydratePreferences(forceRefresh?: boolean): Promise<void>;
  hydrateReadMarkers(forceRefresh?: boolean): Promise<void>;
  persistPinnedScopes(nextScopes: readonly LanguageScope[]): Promise<void>;
  onSelectThemePreference(
    event: WechatMiniprogram.TouchEvent<{ mode?: ThemePreference }>,
  ): void;
  onToggleEditLanguages(): void;
  onRetryPreferences(): void;
  onToggleLanguageScope(
    event: WechatMiniprogram.TouchEvent<{ scope?: LanguageScope }>,
  ): void;
  onPinScopeToTop(
    event: WechatMiniprogram.TouchEvent<{ scope?: LanguageScope }>,
  ): void;
  onWxsDragHaptic(): void;
  onWxsDragCommit(detail: { fromIndex?: number; toIndex?: number }): void;
  onResetDefaultLanguages(): void;
  onOpenReadHistory(): void;
  onTapReadMarker(
    event: WechatMiniprogram.TouchEvent<{ slug?: RepositorySlug }>,
  ): void;
  onUnmarkRead(
    event: WechatMiniprogram.TouchEvent<{ slug?: RepositorySlug }>,
  ): Promise<void>;
  onUndoUnmarkRead(): Promise<void>;
  onRetryReadMarkers(): void;
}

function getWindowWidthPx(): number {
  try {
    if (typeof wx !== "undefined" && typeof wx.getWindowInfo === "function") {
      const width = wx.getWindowInfo()?.windowWidth;
      if (typeof width === "number" && width > 0) {
        return width;
      }
    }
  } catch {
    // Fall back below
  }
  try {
    if (
      typeof wx !== "undefined" &&
      typeof wx.getSystemInfoSync === "function"
    ) {
      const width = wx.getSystemInfoSync()?.windowWidth;
      if (typeof width === "number" && width > 0) {
        return width;
      }
    }
  } catch {
    // Fall back to standard 375px width
  }
  return 375;
}

function rpxToPx(rpx: number): number {
  return (rpx * getWindowWidthPx()) / 750;
}

function toLanguageSlots(
  items: readonly LanguageScopeDefinition[],
): DisplayLanguageSlot[] {
  return items.map((item) => ({
    ...item,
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

const initialPartition = partitionLanguageScopes(
  getCachedPinnedLanguageScopes(),
);
const initialReadSummary = formatReadCountSummary(0, false);

Page<MePageData, MePageCustom>({
  preferenceSaveSequence: 0,
  draftPinnedScopes: null,
  pendingSaveTimer: null,
  pendingSaveErrorToast: false,
  undoTimer: null,
  pendingUndoMarker: null,
  isRestoringUndo: false,
  isPageActive: false,
  isUnloaded: false,
  inFlightUnmarkSlugs: new Set<string>(),
  unsubscribeTheme: null,

  data: {
    themeClass: getThemeRootClass(),
    themePreference: getThemePreference(),
    themeOptions: THEME_OPTIONS,
    ...DEFAULT_NAV_METRICS_DATA,
    preferencesReady: isPreferencesHydrated(),
    isLoadingPreferences: false,
    preferencesLoadError: "",
    isEditingLanguages: false,
    pinnedRowPitchPx: Math.round(rpxToPx(FALLBACK_ROW_PITCH_RPX)),
    pinnedScopes: toLanguageSlots(initialPartition.pinned),
    unpinnedScopes: toLanguageSlots(initialPartition.unpinned),
    isDefaultPinned: isMatchingDefaultPinned(initialPartition.pinned),
    isLoadingReadMarkers: false,
    readMarkerLoadError: "",
    totalReadCount: 0,
    previewLimit: ME_RECENT_READ_PREVIEW_LIMIT,
    statusReadMetricLabel: initialReadSummary.shortMetric,
    readCountLabel: initialReadSummary.cardSubtitle,
    viewAllReadLabel: initialReadSummary.viewAllLabel,
    hasMoreThanPreview: false,
    visibleReadMarkers: [],
    undoBarVisible: false,
    undoBarMessage: "",
  },

  onLoad() {
    this.isPageActive = true;
    this.isUnloaded = false;
    this.preferenceSaveSequence = 0;
    this.draftPinnedScopes = null;
    this.pendingSaveErrorToast = false;
    this.clearPendingSaveTimer();
    this.clearUndoBar();
    this.isRestoringUndo = false;
    this.inFlightUnmarkSlugs = new Set<string>();
    this.unsubscribeTheme = subscribeThemeChange((nextTheme) => {
      this.setData({
        themeClass: getThemeRootClass(nextTheme),
        themePreference: getThemePreference(),
      });
    });

    syncPageNavMetrics(this);
    this.setData({
      themeClass: getThemeRootClass(),
      themePreference: getThemePreference(),
      pinnedRowPitchPx: Math.round(rpxToPx(FALLBACK_ROW_PITCH_RPX)),
    });
    this.refreshLanguageView();
    this.refreshReadMarkerView(true);
    void this.hydratePreferences(false);
    void this.hydrateReadMarkers(false);
  },

  onShow() {
    this.isPageActive = true;
    syncPageNavMetrics(this);
    const activeTheme = syncThemeFromSystem();
    const nextThemeClass = getThemeRootClass(activeTheme);
    const nextPref = getThemePreference();
    if (
      this.data.themeClass !== nextThemeClass ||
      this.data.themePreference !== nextPref
    ) {
      this.setData({
        themeClass: nextThemeClass,
        themePreference: nextPref,
      });
    }

    this.refreshLanguageView();
    this.refreshReadMarkerView(true);
    if (this.pendingSaveErrorToast) {
      this.pendingSaveErrorToast = false;
      wx.showToast({
        title: "置顶语言保存失败，请重试",
        icon: "none",
      });
    }
    if (!isPreferencesHydrated()) {
      void this.hydratePreferences(false);
    }
    if (!isReadMarkersHydrated()) {
      void this.hydrateReadMarkers(false);
    }
    if (this.data.isEditingLanguages) {
      this.measurePinnedRowPitch();
    }
    if (consumeMePinnedLanguageScopesFocus()) {
      this.setData({ isEditingLanguages: true }, () => {
        this.measurePinnedRowPitch();
        wx.nextTick(() => {
          if (this.isUnloaded) {
            return;
          }
          wx.pageScrollTo({
            selector: "#pinned-languages-section",
            offsetTop: -(this.data.navBarBottomPx + 8),
            duration: 220,
          });
        });
      });
    }
  },

  onHide() {
    this.isPageActive = false;
    this.clearUndoBar();
    void this.flushPendingPinnedSave();
  },

  onUnload() {
    this.isPageActive = false;
    this.isUnloaded = true;
    this.clearUndoBar();
    void this.flushPendingPinnedSave();
    this.inFlightUnmarkSlugs.clear();
    if (this.unsubscribeTheme) {
      this.unsubscribeTheme();
      this.unsubscribeTheme = null;
    }
  },

  async onPullDownRefresh() {
    await this.flushPendingPinnedSave();
    const [, readMarkersResult] = await Promise.allSettled([
      this.hydratePreferences(true),
      this.hydrateReadMarkers(true),
    ]);
    if (readMarkersResult.status === "fulfilled") {
      invalidateReadMarkerMetadataBackfill();
    }
    if (!this.isUnloaded) {
      this.refreshLanguageView();
      this.refreshReadMarkerView(readMarkersResult.status === "fulfilled");
      if (this.data.isEditingLanguages) {
        this.measurePinnedRowPitch();
      }
    }
    wx.stopPullDownRefresh();
  },

  onSelectThemePreference(event) {
    const mode = event.currentTarget.dataset.mode;
    if (!isThemePreference(mode) || mode === this.data.themePreference) {
      return;
    }
    const resolvedTheme = setThemePreference(mode);
    this.setData({
      themePreference: mode,
      themeClass: getThemeRootClass(resolvedTheme),
    });
  },

  onToggleEditLanguages() {
    const nextEditing = !this.data.isEditingLanguages;
    if (!nextEditing) {
      void this.flushPendingPinnedSave();
    }
    this.setData({ isEditingLanguages: nextEditing }, () => {
      if (nextEditing) {
        this.measurePinnedRowPitch();
      }
    });
  },

  getEffectivePinnedScopes() {
    if (this.draftPinnedScopes !== null) {
      return [...this.draftPinnedScopes];
    }
    return getCachedPinnedLanguageScopes();
  },

  clearPendingSaveTimer() {
    if (this.pendingSaveTimer !== null) {
      clearTimeout(this.pendingSaveTimer);
      this.pendingSaveTimer = null;
    }
  },

  clearUndoBar() {
    if (this.undoTimer !== null) {
      clearTimeout(this.undoTimer);
      this.undoTimer = null;
    }
    this.pendingUndoMarker = null;
    if (!this.isUnloaded && (this.data.undoBarVisible || this.data.undoBarMessage)) {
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

  applyPinnedScopesDraft(nextScopes) {
    this.draftPinnedScopes = [...nextScopes];
    this.refreshLanguageView();
    this.clearPendingSaveTimer();
    this.pendingSaveTimer = setTimeout(() => {
      this.pendingSaveTimer = null;
      void this.flushPendingPinnedSave();
    }, PINNED_SAVE_DEBOUNCE_MS);
  },

  flushPendingPinnedSave() {
    this.clearPendingSaveTimer();
    if (this.draftPinnedScopes === null) {
      return Promise.resolve();
    }
    const scopesToSave = [...this.draftPinnedScopes];
    this.draftPinnedScopes = null;
    return this.persistPinnedScopes(scopesToSave);
  },

  measurePinnedRowPitch() {
    if (
      typeof wx.createSelectorQuery !== "function" ||
      this.isUnloaded ||
      !this.data.isEditingLanguages
    ) {
      return;
    }
    wx.createSelectorQuery()
      .in(this)
      .selectAll(".pinned-row")
      .boundingClientRect((result) => {
        if (
          this.isUnloaded ||
          !Array.isArray(result) ||
          result.length === 0
        ) {
          return;
        }
        const rects =
          result as WechatMiniprogram.BoundingClientRectCallbackResult[];
        const firstRect = rects[0];
        const secondRect = rects[1];
        let pitch = 0;
        if (firstRect && secondRect) {
          pitch = secondRect.top - firstRect.top;
        } else if (firstRect) {
          pitch = firstRect.height + rpxToPx(PINNED_LIST_GAP_RPX);
        }
        if (Number.isFinite(pitch) && pitch > 16) {
          const roundedPitch = Math.round(pitch);
          if (roundedPitch !== this.data.pinnedRowPitchPx) {
            this.setData({ pinnedRowPitchPx: roundedPitch });
          }
        }
      })
      .exec();
  },

  refreshLanguageView() {
    const { pinned, unpinned } = partitionLanguageScopes(
      this.getEffectivePinnedScopes(),
    );
    this.setData({
      pinnedScopes: toLanguageSlots(pinned),
      unpinnedScopes: toLanguageSlots(unpinned),
      isDefaultPinned: isMatchingDefaultPinned(pinned),
    });
  },

  refreshReadMarkerView(triggerBackfill = true) {
    const allMarkers = listRecentReadMarkers();
    const previewMarkers = allMarkers.slice(0, ME_RECENT_READ_PREVIEW_LIMIT);
    const backfilledMap = getBackfilledReadMarkerMetaMap();
    const visibleDisplay = previewMarkers.map((marker) =>
      toDisplayReadMarker(marker, backfilledMap),
    );
    const hasMoreRemote = hasMoreRemoteReadMarkers();
    const summary = formatReadCountSummary(allMarkers.length, hasMoreRemote);

    this.setData({
      totalReadCount: allMarkers.length,
      statusReadMetricLabel: summary.shortMetric,
      readCountLabel: summary.cardSubtitle,
      viewAllReadLabel: summary.viewAllLabel,
      hasMoreThanPreview:
        allMarkers.length > ME_RECENT_READ_PREVIEW_LIMIT || hasMoreRemote,
      visibleReadMarkers: visibleDisplay,
    });

    if (triggerBackfill && previewMarkers.length > 0) {
      void ensureReadMarkerMetadataBackfilled(previewMarkers).then((updated) => {
        if (updated && !this.isUnloaded) {
          this.refreshReadMarkerView(false);
        }
      });
    }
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
      if (this.isUnloaded) {
        return;
      }
      this.setData({
        preferencesReady: true,
        isLoadingPreferences: false,
        preferencesLoadError: "",
      });
      this.refreshLanguageView();
      if (this.data.isEditingLanguages) {
        wx.nextTick(() => {
          this.measurePinnedRowPitch();
        });
      }
    } catch (error) {
      console.error("Failed to hydrate reader preferences:", error);
      if (this.isUnloaded) {
        return;
      }
      if (this.data.preferencesReady) {
        if (this.isPageActive) {
          wx.showToast({
            title: "置顶语言刷新失败，请稍后重试",
            icon: "none",
          });
        }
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
      if (this.isUnloaded) {
        return;
      }
      this.setData({
        isLoadingReadMarkers: false,
        readMarkerLoadError: "",
      });
      this.refreshReadMarkerView(true);
    } catch (error) {
      console.error("Failed to load read markers:", error);
      if (this.isUnloaded) {
        return;
      }
      const hasLocalMarkers = listRecentReadMarkers().length > 0;
      this.setData({
        isLoadingReadMarkers: false,
        readMarkerLoadError: hasLocalMarkers
          ? ""
          : "已读记录加载失败，请稍后重试",
      });
      this.refreshReadMarkerView(true);
    }
  },

  async persistPinnedScopes(nextScopes) {
    const mySaveSequence = ++this.preferenceSaveSequence;
    const savePromise = savePinnedLanguageScopes(nextScopes);
    if (!this.isUnloaded && this.draftPinnedScopes === null) {
      this.refreshLanguageView();
    }

    try {
      await savePromise;
      this.pendingSaveErrorToast = false;
      if (!this.isUnloaded && this.draftPinnedScopes === null) {
        this.refreshLanguageView();
        if (this.data.isEditingLanguages) {
          wx.nextTick(() => {
            this.measurePinnedRowPitch();
          });
        }
      }
    } catch (error) {
      console.error("Failed to save pinned language scopes:", error);
      if (!this.isUnloaded && this.draftPinnedScopes === null) {
        this.refreshLanguageView();
      }
      if (
        mySaveSequence === this.preferenceSaveSequence &&
        this.draftPinnedScopes === null
      ) {
        if (this.isPageActive) {
          wx.showToast({
            title: "置顶语言保存失败，请重试",
            icon: "none",
          });
        } else {
          this.pendingSaveErrorToast = true;
        }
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
      this.getEffectivePinnedScopes(),
      scope,
    );
    this.applyPinnedScopesDraft(nextScopes);
    wx.nextTick(() => {
      this.measurePinnedRowPitch();
    });
  },

  onPinScopeToTop(event) {
    if (!this.data.preferencesReady) {
      return;
    }
    const scope = event.currentTarget.dataset.scope;
    if (!scope) {
      return;
    }
    const current = this.getEffectivePinnedScopes();
    const nextScopes = pinLanguageScopeToTop(current, scope);
    const unchanged =
      nextScopes.length === current.length &&
      nextScopes.every((candidate, index) => candidate === current[index]);
    if (unchanged) {
      return;
    }
    this.applyPinnedScopesDraft(nextScopes);
  },

  onWxsDragHaptic() {
    if (typeof wx !== "undefined" && typeof wx.vibrateShort === "function") {
      wx.vibrateShort({
        type: "light",
        fail: () => {
          // Ignore on unsupported clients.
        },
      });
    }
  },

  onWxsDragCommit(detail) {
    if (!this.data.preferencesReady) {
      return;
    }
    const fromIndex = Number(detail?.fromIndex);
    const toIndex = Number(detail?.toIndex);
    if (
      !Number.isInteger(fromIndex) ||
      !Number.isInteger(toIndex) ||
      fromIndex === toIndex
    ) {
      return;
    }
    const nextScopes = reorderPinnedLanguageScope(
      this.getEffectivePinnedScopes(),
      fromIndex,
      toIndex,
    );
    this.applyPinnedScopesDraft(nextScopes);
  },

  onResetDefaultLanguages() {
    if (!this.data.preferencesReady || this.data.isDefaultPinned) {
      return;
    }
    this.clearPendingSaveTimer();
    this.draftPinnedScopes = null;
    void this.persistPinnedScopes(DEFAULT_PINNED_LANGUAGE_SCOPES);
  },

  onOpenReadHistory() {
    wx.navigateTo({
      url: "/pages/read-history/index",
    });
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

  async onUnmarkRead(event) {
    const slug = event.currentTarget.dataset.slug;
    if (!slug || this.inFlightUnmarkSlugs.has(slug)) {
      return;
    }

    const savedMarker = getCachedReadMarkerBySlug(slug);
    this.inFlightUnmarkSlugs.add(slug);
    const removePromise = unmarkRepositoryAsRead(slug);
    this.refreshReadMarkerView(true);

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
      if (this.isPageActive) {
        wx.showToast({
          title: "恢复未读失败，请重试",
          icon: "none",
        });
      }
    } finally {
      this.inFlightUnmarkSlugs.delete(slug);
      if (!this.isUnloaded) {
        this.refreshReadMarkerView(true);
      }
    }
  },

  async onUndoUnmarkRead() {
    const marker = this.pendingUndoMarker;
    if (!marker || this.isRestoringUndo) {
      return;
    }
    this.isRestoringUndo = true;
    this.clearUndoBar();

    const restorePromise = restoreReadMarker(marker);
    this.refreshReadMarkerView(true);

    try {
      await restorePromise;
      if (this.isPageActive) {
        wx.showToast({
          title: "已撤销恢复未读",
          icon: "none",
          duration: 1400,
        });
      }
    } catch (error) {
      console.error("Failed to restore read marker:", marker.slug, error);
      if (this.isPageActive) {
        wx.showToast({
          title: "撤销失败，请稍后重试",
          icon: "none",
        });
      }
    } finally {
      this.isRestoringUndo = false;
      if (!this.isUnloaded) {
        this.refreshReadMarkerView(true);
      }
    }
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
});
