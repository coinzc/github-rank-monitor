import {
  DEFAULT_PINNED_LANGUAGE_SCOPES,
  partitionLanguageScopes,
  pinLanguageScopeToTop,
  reorderPinnedLanguageScope,
  repositoryDocId,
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
  unmarkRepositoryAsRead,
} from "../../services/read-marker-service";
import { fetchRepositoriesBySlugs } from "../../services/repository-service";
import { formatUtc8DateTime } from "../../utils/format";
import { getLanguageColor } from "../../utils/language-colors";
import {
  DEFAULT_NAV_METRICS_DATA,
  syncPageNavMetrics,
} from "../../utils/nav-metrics";
import { consumeMePinnedLanguageScopesFocus } from "../../utils/tab-focus";

const READ_MARKER_PAGE_STEP = 20;
const PINNED_SAVE_DEBOUNCE_MS = 400;
const PINNED_LIST_GAP_RPX = 12;
const FALLBACK_ROW_PITCH_RPX = 102;

interface BackfilledRepositoryMeta {
  readonly primaryLanguage?: string;
  readonly summary?: string;
}

type DisplayLanguageSlot = LanguageScopeDefinition & {
  readonly dotColor: string;
  readonly isDragging: boolean;
  readonly rowStyle: string;
};

interface DisplayReadMarker {
  readonly slug: RepositorySlug;
  readonly owner: string;
  readonly name: string;
  readonly languageColor: string;
  readonly summary: string;
  readonly lastReadAtLabel: string;
}

interface ActiveDragSession {
  readonly touchId: number;
  readonly startY: number;
  readonly fromIndex: number;
  toIndex: number;
  offsetY: number;
  lastRenderedY: number;
  readonly rowPitchPx: number;
}

interface MePageData {
  navTopPx: number;
  navHeightPx: number;
  capsuleRightPx: number;
  navBarBottomPx: number;
  preferencesReady: boolean;
  isLoadingPreferences: boolean;
  preferencesLoadError: string;
  pinnedScopes: readonly DisplayLanguageSlot[];
  unpinnedScopes: readonly DisplayLanguageSlot[];
  isDefaultPinned: boolean;
  isDraggingPinned: boolean;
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
  backfillSequence: number;
  clearGeneration: number;
  draftPinnedScopes: LanguageScope[] | null;
  pendingSaveTimer: ReturnType<typeof setTimeout> | null;
  pendingSaveErrorToast: boolean;
  isPageActive: boolean;
  isUnloaded: boolean;
  pinnedRowPitchPx: number;
  activeDrag: ActiveDragSession | null;
  inFlightUnmarkSlugs: Set<string>;
  attemptedBackfillDocIds: Set<string>;
  backfilledRepositoryMetaByDocId: Map<string, BackfilledRepositoryMeta>;
  getEffectivePinnedScopes(): LanguageScope[];
  clearPendingSaveTimer(): void;
  applyPinnedScopesDraft(nextScopes: readonly LanguageScope[]): void;
  flushPendingPinnedSave(): Promise<void>;
  measurePinnedRowPitch(): void;
  resetDragState(refresh?: boolean): void;
  refreshLanguageView(dragState?: ActiveDragSession | null): void;
  refreshReadMarkerView(triggerBackfill?: boolean): void;
  backfillMissingReadMarkerMetadata(markers: readonly ReadMarker[]): void;
  hydratePreferences(forceRefresh?: boolean): Promise<void>;
  hydrateReadMarkers(forceRefresh?: boolean): Promise<void>;
  persistPinnedScopes(nextScopes: readonly LanguageScope[]): Promise<void>;
  onRetryPreferences(): void;
  onToggleLanguageScope(
    event: WechatMiniprogram.TouchEvent<{ scope?: LanguageScope }>,
  ): void;
  onPinScopeToTop(
    event: WechatMiniprogram.TouchEvent<{ scope?: LanguageScope }>,
  ): void;
  onPinnedDragStart(
    event: WechatMiniprogram.TouchEvent<{ index?: number }>,
  ): void;
  onPinnedDragMove(event: WechatMiniprogram.TouchEvent): void;
  onPinnedDragEnd(event: WechatMiniprogram.TouchEvent): void;
  onPinnedDragCancel(): void;
  onResetDefaultLanguages(): void;
  onTapReadMarker(
    event: WechatMiniprogram.TouchEvent<{ slug?: RepositorySlug }>,
  ): void;
  onUnmarkRead(
    event: WechatMiniprogram.TouchEvent<{ slug?: RepositorySlug }>,
  ): Promise<void>;
  onShowMoreReadMarkers(): void;
  onRetryReadMarkers(): void;
  onClearAllReadMarkers(): void;
  executeClearAllReadMarkers(): Promise<void>;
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

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function findTouchById(
  touches: readonly WechatMiniprogram.TouchDetail[],
  touchId: number,
): WechatMiniprogram.TouchDetail | undefined {
  return touches.find((touch) => touch.identifier === touchId);
}

function computePinnedRowStyle(
  index: number,
  dragState: ActiveDragSession | null,
): string {
  if (!dragState) {
    return "";
  }
  if (index === dragState.fromIndex) {
    return `transform: translate3d(0, ${dragState.offsetY}px, 0); z-index: 10;`;
  }
  if (
    dragState.toIndex > dragState.fromIndex &&
    index > dragState.fromIndex &&
    index <= dragState.toIndex
  ) {
    return `transform: translate3d(0, ${-dragState.rowPitchPx}px, 0);`;
  }
  if (
    dragState.toIndex < dragState.fromIndex &&
    index >= dragState.toIndex &&
    index < dragState.fromIndex
  ) {
    return `transform: translate3d(0, ${dragState.rowPitchPx}px, 0);`;
  }
  return "";
}

function toLanguageSlots(
  items: readonly LanguageScopeDefinition[],
  dragState: ActiveDragSession | null = null,
): DisplayLanguageSlot[] {
  return items.map((item, index) => ({
    ...item,
    dotColor: getLanguageColor(item.scope),
    isDragging: dragState !== null && index === dragState.fromIndex,
    rowStyle: computePinnedRowStyle(index, dragState),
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

function toDisplayReadMarker(
  marker: ReadMarker,
  backfilledRepositoryMetaByDocId: ReadonlyMap<string, BackfilledRepositoryMeta>,
): DisplayReadMarker {
  const docId = repositoryDocId(marker.slug);
  const backfilled = backfilledRepositoryMetaByDocId.get(docId);
  const slashIndex = marker.slug.indexOf("/");
  const owner = slashIndex > 0 ? marker.slug.slice(0, slashIndex) : "";
  const name =
    slashIndex > 0 ? marker.slug.slice(slashIndex + 1) : marker.slug;
  const primaryLanguage =
    marker.primaryLanguage?.trim() || backfilled?.primaryLanguage || "";
  const summary = marker.summary?.trim() || backfilled?.summary || "";

  return {
    slug: marker.slug,
    owner,
    name,
    languageColor: primaryLanguage ? getLanguageColor(primaryLanguage) : "",
    summary,
    lastReadAtLabel: formatUtc8DateTime(marker.lastReadAt),
  };
}

const initialPartition = partitionLanguageScopes(
  getCachedPinnedLanguageScopes(),
);

Page<MePageData, MePageCustom>({
  visibleReadLimit: READ_MARKER_PAGE_STEP,
  preferenceSaveSequence: 0,
  backfillSequence: 0,
  clearGeneration: 0,
  draftPinnedScopes: null,
  pendingSaveTimer: null,
  pendingSaveErrorToast: false,
  isPageActive: false,
  isUnloaded: false,
  pinnedRowPitchPx: rpxToPx(FALLBACK_ROW_PITCH_RPX),
  activeDrag: null,
  inFlightUnmarkSlugs: new Set<string>(),
  attemptedBackfillDocIds: new Set<string>(),
  backfilledRepositoryMetaByDocId: new Map<string, BackfilledRepositoryMeta>(),

  data: {
    ...DEFAULT_NAV_METRICS_DATA,
    preferencesReady: isPreferencesHydrated(),
    isLoadingPreferences: false,
    preferencesLoadError: "",
    pinnedScopes: toLanguageSlots(initialPartition.pinned),
    unpinnedScopes: toLanguageSlots(initialPartition.unpinned),
    isDefaultPinned: isMatchingDefaultPinned(initialPartition.pinned),
    isDraggingPinned: false,
    isLoadingReadMarkers: false,
    readMarkerLoadError: "",
    isClearingReadMarkers: false,
    totalReadCount: 0,
    readCountLabel: formatReadCountLabel(0),
    visibleReadMarkers: [],
    hasMoreReadMarkers: false,
  },

  onLoad() {
    this.isPageActive = true;
    this.isUnloaded = false;
    this.visibleReadLimit = READ_MARKER_PAGE_STEP;
    this.preferenceSaveSequence = 0;
    this.backfillSequence = 0;
    this.clearGeneration = 0;
    this.draftPinnedScopes = null;
    this.pendingSaveErrorToast = false;
    this.clearPendingSaveTimer();
    this.pinnedRowPitchPx = rpxToPx(FALLBACK_ROW_PITCH_RPX);
    this.inFlightUnmarkSlugs = new Set<string>();
    this.attemptedBackfillDocIds = new Set<string>();
    this.backfilledRepositoryMetaByDocId = new Map<
      string,
      BackfilledRepositoryMeta
    >();
    this.resetDragState(false);

    syncPageNavMetrics(this);
    this.refreshLanguageView();
    this.refreshReadMarkerView(true);
    void this.hydratePreferences(false);
    void this.hydrateReadMarkers(false);
  },

  onShow() {
    this.isPageActive = true;
    syncPageNavMetrics(this);
    this.refreshLanguageView(this.activeDrag);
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
    this.measurePinnedRowPitch();
    if (consumeMePinnedLanguageScopesFocus()) {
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
    }
  },

  onHide() {
    this.isPageActive = false;
    if (this.activeDrag !== null) {
      this.resetDragState(true);
    }
    void this.flushPendingPinnedSave();
  },

  onUnload() {
    this.isPageActive = false;
    this.isUnloaded = true;
    this.backfillSequence += 1;
    this.resetDragState(false);
    void this.flushPendingPinnedSave();
    this.inFlightUnmarkSlugs.clear();
    this.attemptedBackfillDocIds.clear();
    this.backfilledRepositoryMetaByDocId.clear();
  },

  onReachBottom() {
    this.onShowMoreReadMarkers();
  },

  async onPullDownRefresh() {
    this.resetDragState(false);
    await this.flushPendingPinnedSave();
    const [, readMarkersResult] = await Promise.allSettled([
      this.hydratePreferences(true),
      this.hydrateReadMarkers(true),
    ]);
    if (readMarkersResult.status === "fulfilled") {
      this.backfillSequence += 1;
      this.attemptedBackfillDocIds.clear();
    }
    if (!this.isUnloaded) {
      this.refreshLanguageView();
      this.refreshReadMarkerView(readMarkersResult.status === "fulfilled");
      this.measurePinnedRowPitch();
    }
    wx.stopPullDownRefresh();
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
      this.activeDrag !== null
    ) {
      return;
    }
    wx.createSelectorQuery()
      .in(this)
      .selectAll(".pinned-row")
      .boundingClientRect((result) => {
        if (
          this.isUnloaded ||
          this.activeDrag !== null ||
          !Array.isArray(result) ||
          result.length === 0
        ) {
          return;
        }
        const rects = result as WechatMiniprogram.BoundingClientRectCallbackResult[];
        const firstRect = rects[0];
        const secondRect = rects[1];
        if (firstRect && secondRect) {
          const pitch = secondRect.top - firstRect.top;
          if (Number.isFinite(pitch) && pitch > 16) {
            this.pinnedRowPitchPx = pitch;
            return;
          }
        }
        if (firstRect) {
          const singleHeight = firstRect.height;
          if (Number.isFinite(singleHeight) && singleHeight > 16) {
            this.pinnedRowPitchPx = singleHeight + rpxToPx(PINNED_LIST_GAP_RPX);
          }
        }
      })
      .exec();
  },

  resetDragState(refresh = false) {
    this.activeDrag = null;
    if (refresh && !this.isUnloaded) {
      this.refreshLanguageView(null);
    }
  },

  refreshLanguageView(dragState = null) {
    const { pinned, unpinned } = partitionLanguageScopes(
      this.getEffectivePinnedScopes(),
    );
    this.setData({
      pinnedScopes: toLanguageSlots(pinned, dragState),
      unpinnedScopes: toLanguageSlots(unpinned),
      isDefaultPinned: isMatchingDefaultPinned(pinned),
      isDraggingPinned: dragState !== null,
    });
  },

  refreshReadMarkerView(triggerBackfill = true) {
    const allMarkers = listRecentReadMarkers();
    const visibleMarkers = allMarkers.slice(0, this.visibleReadLimit);
    const displayMarkers = visibleMarkers.map((marker) =>
      toDisplayReadMarker(marker, this.backfilledRepositoryMetaByDocId),
    );
    this.setData({
      totalReadCount: allMarkers.length,
      readCountLabel: formatReadCountLabel(allMarkers.length),
      visibleReadMarkers: displayMarkers,
      hasMoreReadMarkers: allMarkers.length > displayMarkers.length,
    });
    if (triggerBackfill && visibleMarkers.length > 0) {
      this.backfillMissingReadMarkerMetadata(visibleMarkers);
    }
  },

  backfillMissingReadMarkerMetadata(markers) {
    const missingSlugs: RepositorySlug[] = [];
    const requestedDocIds: string[] = [];

    for (const marker of markers) {
      const hasLanguage = Boolean(marker.primaryLanguage?.trim());
      const hasSummary = Boolean(marker.summary?.trim());
      if (hasLanguage && hasSummary) {
        continue;
      }
      const docId = repositoryDocId(marker.slug);
      if (this.attemptedBackfillDocIds.has(docId)) {
        continue;
      }
      this.attemptedBackfillDocIds.add(docId);
      requestedDocIds.push(docId);
      missingSlugs.push(marker.slug);
    }

    if (missingSlugs.length === 0) {
      return;
    }

    const requestSeq = this.backfillSequence;
    void fetchRepositoriesBySlugs(missingSlugs)
      .then((repositoriesByDocId) => {
        if (this.isUnloaded || requestSeq !== this.backfillSequence) {
          return;
        }
        let updated = false;
        for (const [docId, repository] of repositoriesByDocId.entries()) {
          const primaryLanguage =
            repository.primaryLanguage?.trim() || undefined;
          const summary =
            repository.brief?.oneLinePositioning?.trim() || undefined;
          if (primaryLanguage || summary) {
            this.backfilledRepositoryMetaByDocId.set(docId, {
              primaryLanguage,
              summary,
            });
            updated = true;
          }
        }
        if (updated) {
          this.refreshReadMarkerView(false);
        }
      })
      .catch((error) => {
        console.warn("Failed to backfill read marker metadata:", error);
        if (requestSeq === this.backfillSequence) {
          for (const docId of requestedDocIds) {
            this.attemptedBackfillDocIds.delete(docId);
          }
        }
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
      if (this.isUnloaded) {
        return;
      }
      this.setData({
        preferencesReady: true,
        isLoadingPreferences: false,
        preferencesLoadError: "",
      });
      if (this.activeDrag === null) {
        this.refreshLanguageView();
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
    if (
      !this.isUnloaded &&
      this.draftPinnedScopes === null &&
      this.activeDrag === null
    ) {
      this.refreshLanguageView();
    }

    try {
      await savePromise;
      this.pendingSaveErrorToast = false;
      if (
        !this.isUnloaded &&
        this.draftPinnedScopes === null &&
        this.activeDrag === null
      ) {
        this.refreshLanguageView();
        wx.nextTick(() => {
          this.measurePinnedRowPitch();
        });
      }
    } catch (error) {
      console.error("Failed to save pinned language scopes:", error);
      if (
        !this.isUnloaded &&
        this.draftPinnedScopes === null &&
        this.activeDrag === null
      ) {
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
    this.resetDragState(false);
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
    this.resetDragState(false);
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

  onPinnedDragStart(event) {
    if (!this.data.preferencesReady || this.data.pinnedScopes.length <= 1) {
      return;
    }
    const touch = event.touches?.[0];
    const index = Number(event.currentTarget.dataset.index);
    if (
      !touch ||
      !Number.isInteger(index) ||
      index < 0 ||
      index >= this.data.pinnedScopes.length
    ) {
      return;
    }

    const session: ActiveDragSession = {
      touchId: touch.identifier,
      startY: touch.clientY,
      fromIndex: index,
      toIndex: index,
      offsetY: 0,
      lastRenderedY: 0,
      rowPitchPx: Math.max(24, this.pinnedRowPitchPx),
    };
    this.activeDrag = session;
    this.refreshLanguageView(session);
  },

  onPinnedDragMove(event) {
    const session = this.activeDrag;
    if (session === null) {
      return;
    }
    const touch = findTouchById(event.touches ?? [], session.touchId);
    if (!touch) {
      return;
    }

    const total = this.data.pinnedScopes.length;
    const pitch = session.rowPitchPx;
    const rawDeltaY = touch.clientY - session.startY;
    const minOffset = -session.fromIndex * pitch;
    const maxOffset = (total - 1 - session.fromIndex) * pitch;
    const offsetY = Math.round(clamp(rawDeltaY, minOffset, maxOffset));
    const toIndex = clamp(
      session.fromIndex + Math.round(offsetY / pitch),
      0,
      total - 1,
    );

    if (
      toIndex === session.toIndex &&
      Math.abs(offsetY - session.lastRenderedY) < 1
    ) {
      return;
    }

    session.toIndex = toIndex;
    session.offsetY = offsetY;
    session.lastRenderedY = offsetY;
    this.refreshLanguageView(session);
  },

  onPinnedDragEnd(event) {
    const session = this.activeDrag;
    if (session === null) {
      return;
    }
    const changedTouches = event?.changedTouches ?? [];
    if (
      changedTouches.length > 0 &&
      !changedTouches.some((touch) => touch.identifier === session.touchId)
    ) {
      return;
    }

    const { fromIndex, toIndex } = session;
    this.resetDragState(false);

    if (fromIndex !== toIndex) {
      const nextScopes = reorderPinnedLanguageScope(
        this.getEffectivePinnedScopes(),
        fromIndex,
        toIndex,
      );
      this.applyPinnedScopesDraft(nextScopes);
      return;
    }

    this.refreshLanguageView(null);
  },

  onPinnedDragCancel() {
    if (this.activeDrag === null) {
      return;
    }
    this.resetDragState(true);
  },

  onResetDefaultLanguages() {
    if (!this.data.preferencesReady || this.data.isDefaultPinned) {
      return;
    }
    this.resetDragState(false);
    this.clearPendingSaveTimer();
    this.draftPinnedScopes = null;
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

  async onUnmarkRead(event) {
    const slug = event.currentTarget.dataset.slug;
    if (
      !slug ||
      this.inFlightUnmarkSlugs.has(slug) ||
      this.data.isClearingReadMarkers
    ) {
      return;
    }

    const myClearGeneration = this.clearGeneration;
    this.inFlightUnmarkSlugs.add(slug);
    const removePromise = unmarkRepositoryAsRead(slug);
    this.refreshReadMarkerView(true);

    try {
      await removePromise;
      if (this.isPageActive && myClearGeneration === this.clearGeneration) {
        wx.showToast({
          title: "已恢复未读",
          icon: "none",
          duration: 1400,
        });
      }
    } catch (error) {
      console.error("Failed to unmark read marker:", slug, error);
      if (this.isPageActive && myClearGeneration === this.clearGeneration) {
        wx.showToast({
          title: "恢复未读失败，请重试",
          icon: "none",
        });
      }
    } finally {
      this.inFlightUnmarkSlugs.delete(slug);
      if (!this.isUnloaded && myClearGeneration === this.clearGeneration) {
        this.refreshReadMarkerView(true);
      }
    }
  },

  onShowMoreReadMarkers() {
    if (
      !this.data.hasMoreReadMarkers ||
      this.data.isLoadingReadMarkers ||
      this.data.isClearingReadMarkers
    ) {
      return;
    }
    this.visibleReadLimit += READ_MARKER_PAGE_STEP;
    this.refreshReadMarkerView(true);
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
    this.setData({ isClearingReadMarkers: true });

    try {
      await clearAllReadMarkers();
      this.visibleReadLimit = READ_MARKER_PAGE_STEP;
      this.clearGeneration += 1;
      this.backfillSequence += 1;
      this.attemptedBackfillDocIds.clear();
      this.backfilledRepositoryMetaByDocId.clear();
      this.inFlightUnmarkSlugs.clear();
      if (!this.isUnloaded) {
        this.setData({
          isClearingReadMarkers: false,
          readMarkerLoadError: "",
        });
        this.refreshReadMarkerView(false);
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
        this.setData({ isClearingReadMarkers: false });
      }
      await this.hydrateReadMarkers(true);
      if (this.isPageActive) {
        wx.showToast({
          title: "清空失败，请稍后重试",
          icon: "none",
        });
      }
    }
  },
});
