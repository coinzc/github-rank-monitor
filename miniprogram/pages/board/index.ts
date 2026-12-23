import {
  BOARD_SORT_MODE_DEFINITIONS,
  DAILY_ALL_BOARD,
  PERIODS,
  PERIOD_DEFINITIONS,
  computeObservatoryPulse,
  computeSurgeRatio,
  getBoardSortModeDefinition,
  getLanguageScopeDefinition,
  getPeriodDefinition,
  isBoardSortMode,
  isLanguageScope,
  orderLanguageScopes,
  projectBoardRankEntries,
  resolveBoardFiltersForTarget,
  toUtc8DateKey,
  type BoardCapture,
  type BoardSortMode,
  type BoardSortModeDefinition,
  type DateKey,
  type LanguageScope,
  type LanguageScopeDefinition,
  type ObservatoryLanguageShare,
  type Period,
  type PeriodDefinition,
  type ProjectedRankEntry,
  type RankEntry,
  type RepositorySlug,
} from "@github-rank-monitor/shared";
import {
  fetchArchivedSnapshot,
  fetchBoardLatest,
} from "../../services/board-service";
import {
  ensurePreferencesHydrated,
  getCachedPinnedLanguageScopes,
  isPreferencesHydrated,
} from "../../services/preferences-service";
import {
  ensureReadMarkersHydrated,
  getCachedReadMarkers,
  isReadMarkersHydrated,
  markRepositoryAsRead,
} from "../../services/read-marker-service";
import {
  formatCompactNumber,
  formatGainCount,
  formatNewbornBadge,
  formatSurgeRatio,
  formatUtc8DateTime,
} from "../../utils/format";
import {
  OTHER_LANGUAGE_COLOR,
  getLanguageColor,
} from "../../utils/language-colors";
import {
  DEFAULT_NAV_METRICS_DATA,
  getNavMetricsData,
  syncPageNavMetrics,
} from "../../utils/nav-metrics";
import {
  buildSignalSpectrum,
  type SignalSpectrumBar,
} from "../../utils/signal-spectrum";

type PageStatus = "loading" | "ready" | "empty" | "error";
type MovementTone = "new" | "up" | "down" | "flat" | "";
type PodiumTier = "gold" | "silver" | "bronze" | "";

const RADAR_SWEEP_RESET_MS = 1350;
const BEACON_HIGHLIGHT_RESET_MS = 1800;

type DisplayLanguageOption = LanguageScopeDefinition & {
  readonly dotColor: string;
};

type ObservatoryBeaconKind = "gain" | "climber" | "supernova";

interface DisplayObservatoryLanguageShare extends ObservatoryLanguageShare {
  readonly color: string;
  readonly tappable: boolean;
}

interface DisplayObservatoryBeacon {
  readonly kind: ObservatoryBeaconKind;
  readonly badge: string;
  readonly slug: RepositorySlug;
  readonly name: string;
  readonly metricLabel: string;
}

interface DisplayObservatoryPulse {
  readonly totalStarsGainedLabel: string;
  readonly languageShares: readonly DisplayObservatoryLanguageShare[];
  readonly beacons: readonly DisplayObservatoryBeacon[];
}

interface DisplayRankEntry extends RankEntry {
  readonly anchorId: string;
  readonly isRead: boolean;
  readonly rankLabel: string;
  readonly isTopRank: boolean;
  readonly officialRankLabel: string;
  readonly surgeRatioLabel: string;
  readonly totalStarsLabel: string;
  readonly starsGainedLabel: string;
  readonly briefOneLineText: string;
  readonly displaySummary: string;
  readonly hasBrief: boolean;
  readonly languageColor: string;
  readonly metaSecondary: string;
  readonly movementTone: MovementTone;
  readonly movementLabel: string;
  readonly streakLabel: string;
  readonly newbornLabel: string;
  readonly podiumTier: PodiumTier;
  readonly spectrumBars: readonly SignalSpectrumBar[];
}

interface DisplayEntriesContext {
  readonly sortMode: BoardSortMode;
  readonly isColdStart: boolean;
  readonly maxStarsGained: number;
  readonly maxSurgeRatio: number;
  readonly usePodium: boolean;
  readonly snapshotReferenceTime: Date;
}

interface BoardPageData {
  navTopPx: number;
  navHeightPx: number;
  capsuleRightPx: number;
  status: PageStatus;
  activePeriod: Period;
  activeLanguageScope: LanguageScope;
  activeSortMode: BoardSortMode;
  activeSortLabel: string;
  activePeriodLabel: string;
  activeLanguageLabel: string;
  gainUnitLabel: string;
  periodOptions: readonly PeriodDefinition[];
  languageOptions: readonly DisplayLanguageOption[];
  sortOptions: readonly BoardSortModeDefinition[];
  explainerJumpOptions: readonly BoardSortModeDefinition[];
  showSortExplainer: boolean;
  languageScrollIntoView: string;
  newOnly: boolean;
  hideRead: boolean;
  todayDateKey: DateKey;
  selectedDate: DateKey | "";
  pickerDateValue: DateKey;
  isColdStart: boolean;
  isSweeping: boolean;
  observatoryPulse: DisplayObservatoryPulse | null;
  highlightedSlug: RepositorySlug | "";
  totalEntryCount: number;
  newEntryCount: number;
  usePodium: boolean;
  podiumHero: DisplayRankEntry | null;
  podiumPair: DisplayRankEntry[];
  streamEntries: DisplayRankEntry[];
  entries: DisplayRankEntry[];
  updatedLabel: string;
  emptyMessage: string;
  filteredEmptyMessage: string;
  errorMessage: string;
}

interface BoardPageCustom {
  requestSequence: number;
  highlightSequence: number;
  allEntries: RankEntry[];
  loadedCapturedAt: string;
  hasPlayedInitialSweep: boolean;
  sweepTimer: ReturnType<typeof setTimeout> | null;
  highlightTimer: ReturnType<typeof setTimeout> | null;
  clearSweepTimer(): void;
  clearHighlightTimer(): void;
  cancelHighlight(clearState?: boolean): void;
  resolveReadReferenceTime(): Date;
  triggerRadarSweep(): void;
  scrollToAndHighlightEntry(slug: RepositorySlug, jumpSeq: number): void;
  switchLanguageScope(scope: LanguageScope, scrollIntoView: boolean): void;
  loadBoard(isRefresh?: boolean): Promise<void>;
  syncLanguageOptions(): void;
  ensurePreferencesSynced(): void;
  ensureReadMarkersSynced(): void;
  buildFilteredView(options?: {
    readonly isColdStart?: boolean;
    readonly newOnly?: boolean;
    readonly hideRead?: boolean;
  }): {
    totalEntryCount: number;
    newEntryCount: number;
    usePodium: boolean;
    podiumHero: DisplayRankEntry | null;
    podiumPair: DisplayRankEntry[];
    streamEntries: DisplayRankEntry[];
    entries: DisplayRankEntry[];
    filteredEmptyMessage: string;
  };
  applyDateSelection(selectedDate: DateKey | ""): void;
  applyFilter(): void;
  onSelectPeriod(
    event: WechatMiniprogram.TouchEvent<{ period?: Period }>,
  ): void;
  onSelectLanguageScope(
    event: WechatMiniprogram.TouchEvent<{ scope?: LanguageScope }>,
  ): void;
  onTapPulseLanguage(
    event: WechatMiniprogram.TouchEvent<{ scope?: LanguageScope }>,
  ): void;
  onTapPulseBeacon(
    event: WechatMiniprogram.TouchEvent<{ slug?: RepositorySlug }>,
  ): void;
  onSelectSortMode(
    event: WechatMiniprogram.TouchEvent<{ mode?: BoardSortMode }>,
  ): void;
  onToggleSortExplainer(): void;
  onCloseSortExplainer(): void;
  onResetFilters(): void;
  onToggleNewOnly(): void;
  onToggleHideRead(): void;
  onSelectDate(event: WechatMiniprogram.CustomEvent<{ value: string }>): void;
  onReturnToToday(): void;
  onOpenSearch(): void;
  onTapRankEntry(
    event: WechatMiniprogram.TouchEvent<{ slug?: RepositorySlug }>,
  ): void;
  onMarkAsRead(
    event: WechatMiniprogram.TouchEvent<{ slug?: RepositorySlug }>,
  ): Promise<void>;
  onRetry(): void;
}

function toDisplayLanguageOptions(
  ordered: readonly LanguageScopeDefinition[],
): DisplayLanguageOption[] {
  return ordered.map((item) => ({
    ...item,
    dotColor: getLanguageColor(item.scope),
  }));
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

const EXPLAINER_JUMP_SORT_OPTIONS: readonly BoardSortModeDefinition[] =
  BOARD_SORT_MODE_DEFINITIONS.filter((item) => item.mode !== "official");

function formatScopeHeadingLabel(scope: LanguageScope): string {
  if (scope === "all") {
    return "全部语言";
  }
  return getLanguageScopeDefinition(scope)?.label ?? scope;
}

function describeMovement(
  entry: RankEntry,
  isColdStart: boolean,
): { movementTone: MovementTone; movementLabel: string } {
  if (isColdStart) {
    return { movementTone: "", movementLabel: "" };
  }
  if (entry.isNewEntry === true) {
    return { movementTone: "new", movementLabel: "✦新" };
  }
  if (typeof entry.rankDelta !== "number") {
    return { movementTone: "", movementLabel: "" };
  }
  if (entry.rankDelta > 0) {
    return { movementTone: "up", movementLabel: `▲${entry.rankDelta}` };
  }
  if (entry.rankDelta < 0) {
    return {
      movementTone: "down",
      movementLabel: `▼${Math.abs(entry.rankDelta)}`,
    };
  }
  return { movementTone: "flat", movementLabel: "—" };
}

function describeStreak(entry: RankEntry): string {
  if (typeof entry.consecutiveDays === "number") {
    return `连榜 ${entry.consecutiveDays} 天`;
  }
  if (typeof entry.cumulativeAppearances === "number") {
    return `累计上榜 ${entry.cumulativeAppearances} 次`;
  }
  return "";
}

function resolvePodiumTier(rank: number): PodiumTier {
  if (rank === 1) return "gold";
  if (rank === 2) return "silver";
  if (rank === 3) return "bronze";
  return "";
}

function describeFilteredEmpty(
  newOnly: boolean,
  hideRead: boolean,
  isColdStart: boolean,
): string {
  if (newOnly && isColdStart) {
    return "首日冷启动暂不展示新上榜标记";
  }
  if (newOnly && hideRead) {
    return "当前榜单暂无未读的新上榜仓库";
  }
  if (hideRead) {
    return "当前榜单的仓库都已阅读";
  }
  return "当前榜单暂无新上榜仓库";
}

function resolveSpectrumBarCount(rank: number, usePodium: boolean): number {
  if (usePodium && rank === 1) {
    return 12;
  }
  if (usePodium && (rank === 2 || rank === 3)) {
    return 8;
  }
  return 10;
}

function toEntryAnchorId(slug: RepositorySlug): string {
  const encoded = slug.replace(
    /[^a-zA-Z0-9]/g,
    (char) => `_x${char.charCodeAt(0).toString(16)}_`,
  );
  return `entry-${encoded}`;
}

function buildDisplayObservatoryPulse(
  entries: readonly RankEntry[],
  languageScope: LanguageScope,
  isColdStart: boolean,
): DisplayObservatoryPulse | null {
  const pulse = computeObservatoryPulse(entries, {
    languageScope,
    isColdStart,
  });
  if (!pulse) {
    return null;
  }

  const languageShares: DisplayObservatoryLanguageShare[] =
    pulse.languageShares.map((share) => ({
      ...share,
      color: share.isOther
        ? OTHER_LANGUAGE_COLOR
        : getLanguageColor(share.languageScope ?? share.label),
      tappable: share.languageScope !== null,
    }));

  const beacons: DisplayObservatoryBeacon[] = [];
  if (pulse.topGain) {
    beacons.push({
      kind: "gain",
      badge: "⚡ 增量王",
      slug: pulse.topGain.slug,
      name: pulse.topGain.name,
      metricLabel: `+${formatGainCount(pulse.topGain.starsGained)}`,
    });
  }
  if (pulse.topClimber) {
    beacons.push({
      kind: "climber",
      badge: "🚀 跃升王",
      slug: pulse.topClimber.slug,
      name: pulse.topClimber.name,
      metricLabel: `▲${pulse.topClimber.rankDelta}`,
    });
  }
  if (pulse.topSupernova) {
    beacons.push({
      kind: "supernova",
      badge: "🔥 超新星",
      slug: pulse.topSupernova.slug,
      name: pulse.topSupernova.name,
      metricLabel: formatSurgeRatio(pulse.topSupernova.surgeRatio),
    });
  }

  return {
    totalStarsGainedLabel: formatGainCount(pulse.totalStarsGained),
    languageShares,
    beacons,
  };
}

function toDisplayEntries(
  projectedEntries: readonly ProjectedRankEntry[],
  context: DisplayEntriesContext,
): DisplayRankEntry[] {
  const isOfficialOrder = context.sortMode === "official";
  const isSurgeMode = context.sortMode === "surgeRatio";

  return projectedEntries.map(({ entry, isRead }, index) => {
    const { movementTone, movementLabel } = describeMovement(
      entry,
      context.isColdStart,
    );
    const totalStarsLabel = formatCompactNumber(entry.totalStars);
    const streakLabel = describeStreak(entry);
    const newbornLabel = formatNewbornBadge(
      entry.createdAt,
      context.snapshotReferenceTime,
    );
    const briefOneLineText =
      typeof entry.briefOneLine === "string" ? entry.briefOneLine.trim() : "";
    const fallbackDesc =
      typeof entry.description === "string" ? entry.description.trim() : "";
    const secondaryParts: string[] = [`★ ${totalStarsLabel}`];
    if (streakLabel) {
      secondaryParts.push(streakLabel);
    }

    const displayRank = isOfficialOrder ? entry.rank : index + 1;
    const surgeRatio = isSurgeMode ? computeSurgeRatio(entry) : 0;
    const barCount = resolveSpectrumBarCount(displayRank, context.usePodium);
    const spectrumBars = buildSignalSpectrum(
      isSurgeMode ? surgeRatio : entry.starsGained,
      isSurgeMode ? context.maxSurgeRatio : context.maxStarsGained,
      barCount,
    );

    return {
      ...entry,
      anchorId: toEntryAnchorId(entry.slug),
      isRead,
      rankLabel: String(displayRank).padStart(2, "0"),
      isTopRank: displayRank <= 3,
      officialRankLabel: isOfficialOrder
        ? ""
        : `官方 #${String(entry.rank).padStart(2, "0")}`,
      surgeRatioLabel: isSurgeMode ? formatSurgeRatio(surgeRatio) : "",
      totalStarsLabel,
      starsGainedLabel: formatGainCount(entry.starsGained),
      briefOneLineText,
      displaySummary: briefOneLineText || fallbackDesc,
      hasBrief: Boolean(briefOneLineText),
      languageColor: getLanguageColor(entry.primaryLanguage),
      metaSecondary: secondaryParts.join(" · "),
      movementTone,
      movementLabel,
      streakLabel,
      newbornLabel,
      podiumTier: resolvePodiumTier(entry.rank),
      spectrumBars,
    };
  });
}

const initialToday = toUtc8DateKey(new Date());
const initialPeriodDef = getPeriodDefinition(DAILY_ALL_BOARD.period);

Page<BoardPageData, BoardPageCustom>({
  requestSequence: 0,
  highlightSequence: 0,
  allEntries: [],
  loadedCapturedAt: "",
  hasPlayedInitialSweep: false,
  sweepTimer: null,
  highlightTimer: null,

  data: {
    ...DEFAULT_NAV_METRICS_DATA,
    status: "loading",
    activePeriod: DAILY_ALL_BOARD.period,
    activeLanguageScope: DAILY_ALL_BOARD.languageScope,
    activeSortMode: "official",
    activeSortLabel: getBoardSortModeDefinition("official").label,
    activePeriodLabel: initialPeriodDef.label,
    activeLanguageLabel: formatScopeHeadingLabel(DAILY_ALL_BOARD.languageScope),
    gainUnitLabel: initialPeriodDef.gainUnitLabel,
    periodOptions: PERIOD_DEFINITIONS,
    languageOptions: toDisplayLanguageOptions(
      orderLanguageScopes(getCachedPinnedLanguageScopes()),
    ),
    sortOptions: BOARD_SORT_MODE_DEFINITIONS,
    explainerJumpOptions: EXPLAINER_JUMP_SORT_OPTIONS,
    showSortExplainer: false,
    languageScrollIntoView: "",
    newOnly: false,
    hideRead: false,
    todayDateKey: initialToday,
    selectedDate: "",
    pickerDateValue: initialToday,
    isColdStart: false,
    isSweeping: false,
    observatoryPulse: null,
    highlightedSlug: "",
    totalEntryCount: 0,
    newEntryCount: 0,
    usePodium: false,
    podiumHero: null,
    podiumPair: [],
    streamEntries: [],
    entries: [],
    updatedLabel: "",
    emptyMessage: "该榜单暂无数据，等待同步",
    filteredEmptyMessage: "",
    errorMessage: "",
  },

  onLoad(options?: Record<string, string | undefined>) {
    const requestedPeriod = safeDecodeParam(options?.period);
    const requestedScope = safeDecodeParam(options?.scope);
    const initialPeriod =
      requestedPeriod && (PERIODS as readonly string[]).includes(requestedPeriod)
        ? (requestedPeriod as Period)
        : this.data.activePeriod;
    const hasValidRequestedScope = isLanguageScope(requestedScope);
    const initialScope = hasValidRequestedScope
      ? requestedScope
      : this.data.activeLanguageScope;
    const periodDef = getPeriodDefinition(initialPeriod);

    this.setData({
      ...getNavMetricsData(),
      activePeriod: initialPeriod,
      activeLanguageScope: initialScope,
      activePeriodLabel: periodDef.label,
      activeLanguageLabel: formatScopeHeadingLabel(initialScope),
      gainUnitLabel: periodDef.gainUnitLabel,
      languageScrollIntoView:
        hasValidRequestedScope && initialScope !== "all"
          ? `lang-${initialScope}`
          : "",
    });
    this.hasPlayedInitialSweep = false;
    this.sweepTimer = null;
    this.highlightTimer = null;
    this.highlightSequence = 0;
    this.syncLanguageOptions();
    void this.loadBoard(false);
    this.ensurePreferencesSynced();
    this.ensureReadMarkersSynced();
  },

  onShow() {
    syncPageNavMetrics(this);
    this.syncLanguageOptions();
    if (this.allEntries.length > 0 && this.data.status === "ready") {
      this.applyFilter();
    }
    if (!isPreferencesHydrated()) {
      this.ensurePreferencesSynced();
    }
    if (!isReadMarkersHydrated()) {
      this.ensureReadMarkersSynced();
    }
  },

  onHide() {
    this.clearSweepTimer();
    this.cancelHighlight();
    if (this.data.isSweeping || this.data.highlightedSlug) {
      this.setData({ isSweeping: false, highlightedSlug: "" });
    }
  },

  onUnload() {
    this.clearSweepTimer();
    this.cancelHighlight();
  },

  onPullDownRefresh() {
    void this.loadBoard(true);
    if (!isPreferencesHydrated()) {
      this.ensurePreferencesSynced();
    }
    if (!isReadMarkersHydrated()) {
      this.ensureReadMarkersSynced();
    }
  },

  clearSweepTimer() {
    if (this.sweepTimer !== null) {
      clearTimeout(this.sweepTimer);
      this.sweepTimer = null;
    }
  },

  clearHighlightTimer() {
    if (this.highlightTimer !== null) {
      clearTimeout(this.highlightTimer);
      this.highlightTimer = null;
    }
  },

  cancelHighlight(clearState = false) {
    this.clearHighlightTimer();
    this.highlightSequence += 1;
    if (clearState && this.data.highlightedSlug) {
      this.setData({ highlightedSlug: "" });
    }
  },

  resolveReadReferenceTime() {
    const parsedCaptureMs = this.loadedCapturedAt
      ? Date.parse(this.loadedCapturedAt)
      : Number.NaN;
    return this.data.selectedDate && !Number.isNaN(parsedCaptureMs)
      ? new Date(parsedCaptureMs)
      : new Date();
  },

  triggerRadarSweep() {
    this.clearSweepTimer();
    this.setData({ isSweeping: false }, () => {
      this.setData({ isSweeping: true });
      this.sweepTimer = setTimeout(() => {
        this.sweepTimer = null;
        this.setData({ isSweeping: false });
      }, RADAR_SWEEP_RESET_MS);
    });
  },

  scrollToAndHighlightEntry(slug, jumpSeq) {
    const anchorId = toEntryAnchorId(slug);
    const topClearancePx = Math.max(
      this.data.navTopPx + this.data.navHeightPx + 16,
      104,
    );

    const query = wx.createSelectorQuery().in(this);
    query.select(`#${anchorId}`).boundingClientRect();
    query.selectViewport().scrollOffset();
    query.exec((results) => {
      if (jumpSeq !== this.highlightSequence || this.data.status !== "ready") {
        return;
      }

      const rect = results?.[0] as
        | WechatMiniprogram.BoundingClientRectCallbackResult
        | null
        | undefined;
      const viewport = results?.[1] as
        | WechatMiniprogram.ScrollOffsetCallbackResult
        | null
        | undefined;

      if (rect && viewport) {
        const scrollTop = Math.max(
          0,
          Math.round(viewport.scrollTop + rect.top - topClearancePx),
        );
        wx.pageScrollTo({
          scrollTop,
          duration: 320,
        });
      }

      const startHighlight = () => {
        if (
          jumpSeq !== this.highlightSequence ||
          this.data.status !== "ready"
        ) {
          return;
        }
        this.clearHighlightTimer();
        this.setData({ highlightedSlug: slug });
        this.highlightTimer = setTimeout(() => {
          this.highlightTimer = null;
          if (this.data.highlightedSlug === slug) {
            this.setData({ highlightedSlug: "" });
          }
        }, BEACON_HIGHLIGHT_RESET_MS);
      };

      if (this.data.highlightedSlug) {
        this.setData({ highlightedSlug: "" }, startHighlight);
      } else {
        startHighlight();
      }
    });
  },

  switchLanguageScope(scope, scrollIntoView) {
    if (scope === this.data.activeLanguageScope) {
      return;
    }

    this.setData({
      activeLanguageScope: scope,
      activeLanguageLabel: formatScopeHeadingLabel(scope),
      ...(scrollIntoView
        ? { languageScrollIntoView: `lang-${scope}` }
        : this.data.languageScrollIntoView
          ? { languageScrollIntoView: "" }
          : {}),
    });
    void this.loadBoard(false);
  },

  onSelectPeriod(event) {
    const period = event.currentTarget.dataset.period;
    if (!period || period === this.data.activePeriod) {
      return;
    }

    const definition = getPeriodDefinition(period);
    this.setData({
      activePeriod: period,
      activePeriodLabel: definition.label,
      gainUnitLabel: definition.gainUnitLabel,
    });
    void this.loadBoard(false);
  },

  onSelectLanguageScope(event) {
    const scope = event.currentTarget.dataset.scope;
    if (!isLanguageScope(scope)) {
      return;
    }
    this.switchLanguageScope(scope, false);
  },

  onTapPulseLanguage(event) {
    const scope = event.currentTarget.dataset.scope;
    if (!isLanguageScope(scope) || scope === "all") {
      return;
    }
    this.switchLanguageScope(scope, true);
  },

  onTapPulseBeacon(event) {
    const slug = event.currentTarget.dataset.slug;
    if (!slug || this.data.status !== "ready") {
      return;
    }

    const targetEntry = this.allEntries.find((entry) => entry.slug === slug);
    if (!targetEntry) {
      return;
    }

    const jumpSeq = ++this.highlightSequence;
    const reqSeq = this.requestSequence;
    const isCurrentlyVisible = this.data.entries.some(
      (entry) => entry.slug === slug,
    );
    if (isCurrentlyVisible) {
      this.scrollToAndHighlightEntry(slug, jumpSeq);
      return;
    }

    const resolution = resolveBoardFiltersForTarget(targetEntry, {
      newOnly: this.data.newOnly,
      hideRead: this.data.hideRead,
      readMarkersByDocId: getCachedReadMarkers(),
      referenceTime: this.resolveReadReferenceTime(),
    });
    const resolvedNewOnly = resolution.changed ? resolution.newOnly : false;
    const resolvedHideRead = resolution.changed ? resolution.hideRead : false;

    const filteredView = this.buildFilteredView({
      newOnly: resolvedNewOnly,
      hideRead: resolvedHideRead,
    });
    this.setData(
      {
        newOnly: resolvedNewOnly,
        hideRead: resolvedHideRead,
        ...filteredView,
      },
      () => {
        if (
          jumpSeq !== this.highlightSequence ||
          reqSeq !== this.requestSequence ||
          this.data.status !== "ready"
        ) {
          return;
        }
        wx.showToast({
          title: "已取消冲突筛选并定位",
          icon: "none",
          duration: 1500,
        });
        this.scrollToAndHighlightEntry(slug, jumpSeq);
      },
    );
  },

  onSelectSortMode(event) {
    const mode = event.currentTarget.dataset.mode;
    if (!isBoardSortMode(mode)) {
      return;
    }

    if (mode === this.data.activeSortMode) {
      if (this.data.showSortExplainer) {
        this.setData({ showSortExplainer: false });
      }
      return;
    }

    this.cancelHighlight(true);
    this.setData({
      activeSortMode: mode,
      activeSortLabel: getBoardSortModeDefinition(mode).label,
      ...(this.data.showSortExplainer ? { showSortExplainer: false } : {}),
    });
    if (this.allEntries.length > 0 && this.data.status === "ready") {
      this.applyFilter();
    }
  },

  onToggleSortExplainer() {
    this.setData({ showSortExplainer: !this.data.showSortExplainer });
  },

  onCloseSortExplainer() {
    if (!this.data.showSortExplainer) {
      return;
    }
    this.setData({ showSortExplainer: false });
  },

  onResetFilters() {
    if (!this.data.newOnly && !this.data.hideRead) {
      return;
    }
    this.cancelHighlight(true);
    this.setData({ newOnly: false, hideRead: false });
    this.applyFilter();
  },

  onToggleNewOnly() {
    this.cancelHighlight(true);
    this.setData({ newOnly: !this.data.newOnly });
    this.applyFilter();
  },

  onToggleHideRead() {
    this.cancelHighlight(true);
    this.setData({ hideRead: !this.data.hideRead });
    this.applyFilter();
  },

  applyDateSelection(nextSelectedDate) {
    const today = toUtc8DateKey(new Date());
    const normalized: DateKey | "" =
      nextSelectedDate && nextSelectedDate < today ? nextSelectedDate : "";
    this.setData({
      todayDateKey: today,
      selectedDate: normalized,
      pickerDateValue: normalized || today,
    });
    void this.loadBoard(false);
  },

  onSelectDate(event) {
    const picked = event.detail.value as DateKey;
    if (!picked) {
      return;
    }
    this.applyDateSelection(picked);
  },

  onReturnToToday() {
    if (!this.data.selectedDate) {
      return;
    }
    this.applyDateSelection("");
  },

  onOpenSearch() {
    wx.navigateTo({
      url: "/pages/search/index",
    });
  },

  onTapRankEntry(event) {
    const slug = event.currentTarget.dataset.slug;
    if (!slug) {
      return;
    }
    wx.navigateTo({
      url: `/pages/repository-detail/index?slug=${encodeURIComponent(slug)}&period=${this.data.activePeriod}`,
    });
  },

  async onMarkAsRead(event) {
    const slug = event.currentTarget.dataset.slug;
    if (!slug) {
      return;
    }

    const syncPromise = markRepositoryAsRead(slug);
    this.applyFilter();

    try {
      await syncPromise;
    } catch (error) {
      console.error("Failed to persist read marker:", slug, error);
      this.applyFilter();
      wx.showToast({
        title: "已读状态同步失败，请重试",
        icon: "none",
      });
    }
  },

  onShareAppMessage() {
    const query = `period=${this.data.activePeriod}&scope=${this.data.activeLanguageScope}`;
    return {
      title: `星标雷达 · ${this.data.activePeriodLabel} · ${this.data.activeLanguageLabel}`,
      path: `/pages/board/index?${query}`,
    };
  },

  onShareTimeline() {
    const query = `period=${this.data.activePeriod}&scope=${this.data.activeLanguageScope}`;
    return {
      title: `星标雷达 · ${this.data.activePeriodLabel} · ${this.data.activeLanguageLabel}`,
      query,
    };
  },

  onRetry() {
    void this.loadBoard(false);
    if (!isPreferencesHydrated()) {
      this.ensurePreferencesSynced();
    }
    if (!isReadMarkersHydrated()) {
      this.ensureReadMarkersSynced();
    }
  },

  syncLanguageOptions() {
    const ordered = orderLanguageScopes(getCachedPinnedLanguageScopes());
    const current = this.data.languageOptions;
    const isSameOrder =
      current.length === ordered.length &&
      current.every(
        (definition, index) => definition.scope === ordered[index]?.scope,
      );
    if (!isSameOrder) {
      this.setData({ languageOptions: toDisplayLanguageOptions(ordered) });
    }
  },

  ensurePreferencesSynced() {
    void ensurePreferencesHydrated()
      .then(() => {
        this.syncLanguageOptions();
      })
      .catch(() => undefined);
  },

  ensureReadMarkersSynced() {
    void ensureReadMarkersHydrated()
      .then(() => {
        if (this.allEntries.length > 0 && this.data.status === "ready") {
          this.applyFilter();
        }
      })
      .catch(() => undefined);
  },

  buildFilteredView(options?: {
    readonly isColdStart?: boolean;
    readonly newOnly?: boolean;
    readonly hideRead?: boolean;
  }) {
    const isColdStart = options?.isColdStart ?? this.data.isColdStart;
    const activeNewOnly = options?.newOnly ?? this.data.newOnly;
    const activeHideRead = options?.hideRead ?? this.data.hideRead;
    const parsedCaptureMs = this.loadedCapturedAt
      ? Date.parse(this.loadedCapturedAt)
      : Number.NaN;
    const referenceTime = this.resolveReadReferenceTime();

    let maxStarsGained = 0;
    let maxSurgeRatio = 0;
    for (const entry of this.allEntries) {
      if (entry.starsGained > maxStarsGained) {
        maxStarsGained = entry.starsGained;
      }
      const surgeRatio = computeSurgeRatio(entry);
      if (surgeRatio > maxSurgeRatio) {
        maxSurgeRatio = surgeRatio;
      }
    }
    const totalEntryCount = this.allEntries.length;
    const newEntryCount = isColdStart
      ? 0
      : this.allEntries.filter((entry) => entry.isNewEntry).length;

    const sortMode = this.data.activeSortMode;
    const projected = projectBoardRankEntries(this.allEntries, {
      newOnly: activeNewOnly,
      hideRead: activeHideRead,
      sortMode,
      readMarkersByDocId: getCachedReadMarkers(),
      referenceTime,
    });

    const usePodium =
      sortMode === "official" &&
      !activeNewOnly &&
      !activeHideRead &&
      projected.length >= 3 &&
      projected[0]?.entry.rank === 1 &&
      projected[1]?.entry.rank === 2 &&
      projected[2]?.entry.rank === 3;

    const snapshotReferenceTime = !Number.isNaN(parsedCaptureMs)
      ? new Date(parsedCaptureMs)
      : referenceTime;

    const entries = toDisplayEntries(projected, {
      sortMode,
      isColdStart,
      maxStarsGained,
      maxSurgeRatio,
      usePodium,
      snapshotReferenceTime,
    });

    const podiumHero = usePodium ? (entries[0] ?? null) : null;
    const podiumPair =
      usePodium && entries[1] && entries[2] ? [entries[1], entries[2]] : [];
    const streamEntries = usePodium ? entries.slice(3) : entries;

    return {
      totalEntryCount,
      newEntryCount,
      usePodium,
      podiumHero,
      podiumPair,
      streamEntries,
      entries,
      filteredEmptyMessage: describeFilteredEmpty(
        activeNewOnly,
        activeHideRead,
        isColdStart,
      ),
    };
  },

  applyFilter() {
    this.setData(this.buildFilteredView());
  },

  async loadBoard(isRefresh = false) {
    const requestId = ++this.requestSequence;
    const today = toUtc8DateKey(new Date());
    const board = {
      period: this.data.activePeriod,
      languageScope: this.data.activeLanguageScope,
    };
    const historicalDate = this.data.selectedDate;
    const pickerDateValue = historicalDate || today;

    if (!isRefresh) {
      this.cancelHighlight();
      this.allEntries = [];
      this.setData({
        status: "loading",
        todayDateKey: today,
        pickerDateValue,
        observatoryPulse: null,
        highlightedSlug: "",
        totalEntryCount: 0,
        newEntryCount: 0,
        usePodium: false,
        podiumHero: null,
        podiumPair: [],
        streamEntries: [],
        entries: [],
        updatedLabel: "",
        errorMessage: "",
      });
    }

    try {
      const boardCapture: BoardCapture | null = historicalDate
        ? await fetchArchivedSnapshot(board, historicalDate)
        : await fetchBoardLatest(board);

      if (requestId !== this.requestSequence) {
        return;
      }

      if (!boardCapture || boardCapture.entries.length === 0) {
        this.clearHighlightTimer();
        this.highlightSequence += 1;
        this.allEntries = [];
        this.loadedCapturedAt = boardCapture?.capturedAt ?? "";
        this.setData({
          status: "empty",
          todayDateKey: today,
          pickerDateValue,
          isColdStart: false,
          observatoryPulse: null,
          highlightedSlug: "",
          totalEntryCount: 0,
          newEntryCount: 0,
          usePodium: false,
          podiumHero: null,
          podiumPair: [],
          streamEntries: [],
          entries: [],
          updatedLabel: boardCapture
            ? formatUtc8DateTime(boardCapture.capturedAt)
            : "",
          emptyMessage: historicalDate
            ? `${historicalDate} 暂无该榜单的历史归档`
            : "该榜单暂无数据，等待同步",
        });
        return;
      }

      const isColdStart = Boolean(boardCapture.isColdStart);
      const shouldSweep = isRefresh || !this.hasPlayedInitialSweep;
      this.hasPlayedInitialSweep = true;
      this.cancelHighlight();
      this.allEntries = [...boardCapture.entries];
      this.loadedCapturedAt = boardCapture.capturedAt;
      const observatoryPulse = buildDisplayObservatoryPulse(
        this.allEntries,
        board.languageScope,
        isColdStart,
      );
      const filteredView = this.buildFilteredView({ isColdStart });
      this.setData(
        {
          status: "ready",
          todayDateKey: today,
          pickerDateValue,
          isColdStart,
          observatoryPulse,
          highlightedSlug: "",
          ...filteredView,
          updatedLabel: formatUtc8DateTime(boardCapture.capturedAt),
        },
        () => {
          if (shouldSweep) {
            this.triggerRadarSweep();
          }
        },
      );
    } catch (error) {
      if (requestId !== this.requestSequence) {
        return;
      }

      console.error("Failed to load board:", board, historicalDate, error);
      if (isRefresh && this.allEntries.length > 0) {
        wx.showToast({
          title: "刷新失败，请稍后重试",
          icon: "none",
        });
        return;
      }

      this.cancelHighlight();
      this.allEntries = [];
      this.setData({
        status: "error",
        todayDateKey: today,
        pickerDateValue,
        observatoryPulse: null,
        highlightedSlug: "",
        totalEntryCount: 0,
        newEntryCount: 0,
        usePodium: false,
        podiumHero: null,
        podiumPair: [],
        streamEntries: [],
        entries: [],
        updatedLabel: "",
        errorMessage: "榜单加载失败，请下拉或点击重试",
      });
    } finally {
      if (isRefresh) {
        wx.stopPullDownRefresh();
      }
    }
  },
});
