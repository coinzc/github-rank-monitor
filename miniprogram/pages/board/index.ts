import {
  BOARD_SORT_MODE_DEFINITIONS,
  DAILY_ALL_BOARD,
  DEFAULT_BOOKMARK_SHELF,
  PERIOD_DEFINITIONS,
  computeObservatoryPulse,
  computeSurgeRatio,
  getBoardSortModeDefinition,
  getBookmarkShelfDefinition,
  getLanguageScopeDefinition,
  getPeriodDefinition,
  isBoardSortMode,
  isBookmarkShelf,
  isLanguageScope,
  isPeriod,
  makeBoardKey,
  normalizeBookmarkShelf,
  orderLanguageScopes,
  parseBoardRouteParams,
  projectBoardRankEntries,
  resolveAdjacentArchiveDates,
  serializeBoardShareQuery,
  toUtc8DateKey,
  type BoardCapture,
  type BoardSortMode,
  type BoardSortModeDefinition,
  type BookmarkShelf,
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
  fetchAvailableArchiveDates,
  fetchBoardLatest,
} from "../../services/board-service";
import {
  addBookmarkFromRankEntry,
  ensureBookmarksHydrated,
  getBookmarkInCache,
  isBookmarksHydrated,
  isSlugBookmarkedInCache,
  removeBookmark,
  updateBookmarkShelf,
} from "../../services/bookmark-service";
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
  unmarkRepositoryAsRead,
} from "../../services/read-marker-service";
import {
  formatArchiveDateMeta,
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
  buildSparklineSvgDataUri,
  computeGainMeterPct,
} from "../../utils/sparkline-svg";
import {
  clearMePinnedLanguageScopesFocus,
  consumeBoardTabTarget,
  requestMePinnedLanguageScopesFocus,
} from "../../utils/tab-focus";
import {
  getCurrentTheme,
  getThemeRootClass,
  subscribeThemeChange,
  syncThemeFromSystem,
  type AppTheme,
} from "../../utils/theme";

type PageStatus = "loading" | "ready" | "empty" | "error";
type ArchiveDatesStatus = "idle" | "loading" | "ready" | "error";
type MovementTone = "new" | "up" | "down" | "flat" | "";
type PodiumTier = "gold" | "silver" | "bronze" | "";
type SnackbarMode = "" | "readHide" | "bookmarkShelf";

const RADAR_SWEEP_RESET_MS = 1350;
const READ_HIDE_UNDO_MS = 5000;
const BOOKMARK_SHELF_BAR_MS = 3200;
const ARCHIVE_DATES_LIMIT = 60;
const ARCHIVE_ROW_HEIGHT_RPX = 90;
const ARCHIVE_GROUP_HEADER_RPX = 56;
const ARCHIVE_SCROLL_MAX_HEIGHT_RPX = 520;
const SUBBAR_COLLAPSE_DELTA_PX = 24;
const SUBBAR_EXPAND_DELTA_PX = 36;
const SUBBAR_TOP_SAFE_PX = 48;
const SUBBAR_BOTTOM_GUARD_PX = 84;
const SUBBAR_MIN_SCROLLABLE_PX = 160;
const SUBBAR_TOGGLE_COOLDOWN_MS = 240;

type DisplayLanguageOption = LanguageScopeDefinition & {
  readonly dotColor: string;
};

type ObservatoryBeaconKind = "gain" | "climber" | "supernova";
type ObservatoryBeaconIconName = "bolt" | "rocket" | "spark";

interface DisplayObservatoryLanguageShare extends ObservatoryLanguageShare {
  readonly color: string;
  readonly tappable: boolean;
}

interface DisplayObservatoryBeacon {
  readonly kind: ObservatoryBeaconKind;
  readonly iconName: ObservatoryBeaconIconName;
  readonly badge: string;
  readonly slug: RepositorySlug;
  readonly name: string;
  readonly metricLabel: string;
}

interface DisplayObservatoryPulse {
  readonly totalStarsGainedLabel: string;
  readonly isStarsWeighted: boolean;
  readonly hasExpandableDetails: boolean;
  readonly languageShares: readonly DisplayObservatoryLanguageShare[];
  readonly beacons: readonly DisplayObservatoryBeacon[];
}

interface ArchiveDateGroupItem {
  readonly dateKey: DateKey;
  readonly dayLabel: string;
  readonly subLabel: string;
}

interface ArchiveDateGroup {
  readonly monthKey: string;
  readonly monthLabel: string;
  readonly items: readonly ArchiveDateGroupItem[];
}

interface DisplayRankEntry extends RankEntry {
  readonly isRead: boolean;
  readonly isBookmarked: boolean;
  readonly rankLabel: string;
  readonly officialRankLabel: string;
  readonly surgeRatioLabel: string;
  readonly totalStarsLabel: string;
  readonly starsGainedLabel: string;
  readonly briefOneLineText: string;
  readonly displaySummary: string;
  readonly displayTags: readonly string[];
  readonly hasBrief: boolean;
  readonly languageColor: string;
  readonly movementTone: MovementTone;
  readonly movementLabel: string;
  readonly streakLabel: string;
  readonly newbornLabel: string;
  readonly podiumTier: PodiumTier;
  readonly sparklineSvgUri: string;
  readonly gainMeterPct: number;
}

interface DisplayEntriesContext {
  readonly sortMode: BoardSortMode;
  readonly isColdStart: boolean;
  readonly snapshotReferenceTime: Date;
  readonly theme: AppTheme;
  readonly maxBoardStarsGained: number;
}

interface BoardPageData {
  themeClass: string;
  navTopPx: number;
  navHeightPx: number;
  capsuleRightPx: number;
  navBarBottomPx: number;
  status: PageStatus;
  activePeriod: Period;
  activeLanguageScope: LanguageScope;
  activeSortMode: BoardSortMode;
  activeSortLabel: string;
  activePeriodLabel: string;
  activeLanguageLabel: string;
  gainUnitLabel: string;
  archiveGainUnitLabel: string;
  periodOptions: readonly PeriodDefinition[];
  languageOptions: readonly DisplayLanguageOption[];
  pinnedLanguageScopes: readonly LanguageScope[];
  sortOptions: readonly BoardSortModeDefinition[];
  explainerJumpOptions: readonly BoardSortModeDefinition[];
  showSortExplainer: boolean;
  languageSheetVisible: boolean;
  shelfSheetVisible: boolean;
  shelfSheetSlug: RepositorySlug | "";
  shelfSheetCurrent: BookmarkShelf;
  subbarCollapsed: boolean;
  subbarHeightPx: number;
  pulseExpanded: boolean;
  languageScrollIntoView: string;
  newOnly: boolean;
  hideRead: boolean;
  todayDateKey: DateKey;
  selectedDate: DateKey | "";
  archiveSheetVisible: boolean;
  archiveDatesStatus: ArchiveDatesStatus;
  availableArchiveDates: readonly DateKey[];
  archiveDateGroups: readonly ArchiveDateGroup[];
  archiveScrollHeightRpx: number;
  previousArchiveDate: DateKey | "";
  nextArchiveDate: DateKey | "";
  archivePeriodNote: string;
  isColdStart: boolean;
  isSweeping: boolean;
  observatoryPulse: DisplayObservatoryPulse | null;
  totalEntryCount: number;
  newEntryCount: number;
  entries: DisplayRankEntry[];
  snackbarVisible: boolean;
  snackbarMode: SnackbarMode;
  snackbarSlug: RepositorySlug | "";
  snackbarMessage: string;
  snackbarActionLabel: string;
  updatedLabel: string;
  emptyMessage: string;
  filteredEmptyMessage: string;
  errorMessage: string;
}

interface BoardPageCustom {
  requestSequence: number;
  archiveDatesRequestSequence: number;
  allEntries: RankEntry[];
  loadedCapturedAt: string;
  hasPlayedInitialSweep: boolean;
  sweepTimer: ReturnType<typeof setTimeout> | null;
  snackbarTimer: ReturnType<typeof setTimeout> | null;
  archiveDatesCache: Map<string, readonly DateKey[]>;
  inFlightArchiveDatesByKey: Map<string, Promise<readonly DateKey[]>>;
  inFlightBookmarkSlugs: Set<RepositorySlug>;
  readMarkerActionSeqBySlug: Map<RepositorySlug, number>;
  readMarkerActionSequence: number;
  lastScrollTop: number;
  maxScrollTopPx: number;
  lastSubbarToggleAt: number;
  scrollBoundsMeasureSeq: number;
  lastVisitedUnreadSlug: RepositorySlug | "";
  unsubscribeTheme: (() => void) | null;
  noop(): void;
  measureScrollBounds(): void;
  clearSweepTimer(): void;
  clearSnackbar(): void;
  showReadHideUndo(slug: RepositorySlug, fromDetailReturn?: boolean): void;
  showBookmarkShelfSnackbar(slug: RepositorySlug, shelf: BookmarkShelf): void;
  scrollToTop(): void;
  resolveReadReferenceTime(): Date;
  triggerRadarSweep(): void;
  resetBoardContextForSwitch(patch: Partial<BoardPageData>): void;
  ensureReaderStoresSynced(): void;
  switchLanguageScope(scope: LanguageScope, scrollIntoView: boolean): void;
  loadBoard(isRefresh?: boolean): Promise<void>;
  loadAvailableArchiveDates(forceRefresh?: boolean): Promise<void>;
  syncLanguageOptions(): void;
  ensurePreferencesSynced(): void;
  ensureBookmarksSynced(): void;
  ensureReadMarkersSynced(): void;
  buildFilteredView(options?: {
    readonly isColdStart?: boolean;
    readonly newOnly?: boolean;
    readonly hideRead?: boolean;
  }): {
    totalEntryCount: number;
    newEntryCount: number;
    entries: DisplayRankEntry[];
    filteredEmptyMessage: string;
  };
  buildBoardSharePayload(): { readonly title: string; readonly query: string };
  applyDateSelection(selectedDate: DateKey | ""): void;
  applyFilter(): void;
  onSelectPeriod(
    event: WechatMiniprogram.TouchEvent<{ period?: Period }>,
  ): void;
  onSelectLanguageScope(
    event: WechatMiniprogram.TouchEvent<{ scope?: LanguageScope }>,
  ): void;
  onOpenLanguageSheet(): void;
  onCloseLanguageSheet(): void;
  onPickLanguageFromSheet(
    event: WechatMiniprogram.CustomEvent<{ scope?: LanguageScope }>,
  ): void;
  onOpenLanguageSettings(): void;
  onCloseShelfSheet(): void;
  onSelectBookmarkShelf(
    event: WechatMiniprogram.CustomEvent<{ shelf?: BookmarkShelf }>,
  ): Promise<void>;
  onTapScanTime(): void;
  onTogglePulseExpanded(): void;
  onTapPulseLanguage(
    event: WechatMiniprogram.TouchEvent<{ scope?: LanguageScope }>,
  ): void;
  onSelectSortMode(
    event: WechatMiniprogram.TouchEvent<{ mode?: BoardSortMode }>,
  ): void;
  onToggleSortExplainer(): void;
  onCloseSortExplainer(): void;
  onResetFilters(): void;
  onToggleNewOnly(): void;
  onToggleHideRead(): void;
  onOpenArchiveSheet(): void;
  onCloseArchiveSheet(): void;
  onRetryArchiveDates(): void;
  onPickArchiveDate(
    event: WechatMiniprogram.TouchEvent<{ date?: DateKey }>,
  ): void;
  onStepPreviousArchive(): void;
  onStepNextArchive(): void;
  onReturnToToday(): void;
  onOpenSearch(): void;
  onTapRankEntry(
    event: WechatMiniprogram.TouchEvent<{ slug?: RepositorySlug }>,
  ): void;
  onToggleBookmark(
    event: WechatMiniprogram.TouchEvent<{ slug?: RepositorySlug }>,
  ): Promise<void>;
  onToggleReadMarker(
    event: WechatMiniprogram.TouchEvent<{ slug?: RepositorySlug }>,
  ): Promise<void>;
  onTapSnackbarAction(): Promise<void>;
  onUndoHideRead(slug: RepositorySlug): Promise<void>;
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

const EXPLAINER_JUMP_SORT_OPTIONS: readonly BoardSortModeDefinition[] =
  BOARD_SORT_MODE_DEFINITIONS.filter((item) => item.mode !== "official");

const ARCHIVE_GAIN_UNIT_LABEL: Readonly<Record<Period, string>> = {
  daily: "当日",
  weekly: "当周",
  monthly: "当月",
};

function formatScopeHeadingLabel(scope: LanguageScope): string {
  if (scope === "all") {
    return "全部语言";
  }
  return getLanguageScopeDefinition(scope)?.label ?? scope;
}

function groupArchiveDates(
  dates: readonly DateKey[],
  todayDateKey: DateKey,
): ArchiveDateGroup[] {
  const groups = new Map<string, { monthLabel: string; items: ArchiveDateGroupItem[] }>();
  for (const dateKey of dates) {
    const meta = formatArchiveDateMeta(dateKey, todayDateKey);
    let bucket = groups.get(meta.monthKey);
    if (!bucket) {
      bucket = { monthLabel: meta.monthLabel, items: [] };
      groups.set(meta.monthKey, bucket);
    }
    bucket.items.push({
      dateKey,
      dayLabel: meta.dayLabel,
      subLabel: meta.subLabel,
    });
  }
  return Array.from(groups.entries()).map(([monthKey, bucket]) => ({
    monthKey,
    monthLabel: bucket.monthLabel,
    items: bucket.items,
  }));
}

function computeArchiveScrollHeightRpx(groups: readonly ArchiveDateGroup[]): number {
  if (groups.length === 0) {
    return 0;
  }
  let totalHeight = 0;
  for (const group of groups) {
    const rows = Math.ceil(group.items.length / 2);
    totalHeight += ARCHIVE_GROUP_HEADER_RPX + rows * ARCHIVE_ROW_HEIGHT_RPX;
  }
  return Math.min(totalHeight, ARCHIVE_SCROLL_MAX_HEIGHT_RPX);
}

function describeArchivePeriodNote(period: Period): string {
  if (period === "weekly") {
    return "周榜历史归档为所选日期当日采集的周榜快照";
  }
  if (period === "monthly") {
    return "月榜历史归档为所选日期当日采集的月榜快照";
  }
  return "";
}

function describeMovement(
  entry: RankEntry,
  isColdStart: boolean,
): { movementTone: MovementTone; movementLabel: string } {
  if (isColdStart) {
    return { movementTone: "", movementLabel: "" };
  }
  if (entry.isNewEntry === true) {
    return { movementTone: "new", movementLabel: "新上榜" };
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

function describeStreak(entry: RankEntry, isNewBadgeVisible: boolean): string {
  if (typeof entry.consecutiveDays === "number") {
    // Avoid redundant "新上榜" + "连榜 1 天" on newly debuted repositories
    if (isNewBadgeVisible && entry.consecutiveDays <= 1) {
      return "";
    }
    return `连榜 ${entry.consecutiveDays} 天`;
  }
  if (typeof entry.cumulativeAppearances === "number") {
    if (isNewBadgeVisible && entry.cumulativeAppearances <= 1) {
      return "";
    }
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
      iconName: "bolt",
      badge: "涨星榜首",
      slug: pulse.topGain.slug,
      name: pulse.topGain.name,
      metricLabel: `+${formatGainCount(pulse.topGain.starsGained)}`,
    });
  }
  if (pulse.topClimber) {
    beacons.push({
      kind: "climber",
      iconName: "rocket",
      badge: "跃升最快",
      slug: pulse.topClimber.slug,
      name: pulse.topClimber.name,
      metricLabel: `▲${pulse.topClimber.rankDelta}`,
    });
  }
  if (pulse.topSupernova) {
    beacons.push({
      kind: "supernova",
      iconName: "spark",
      badge: "黑马涨幅",
      slug: pulse.topSupernova.slug,
      name: pulse.topSupernova.name,
      metricLabel: formatSurgeRatio(pulse.topSupernova.surgeRatio),
    });
  }

  return {
    totalStarsGainedLabel: formatGainCount(pulse.totalStarsGained),
    isStarsWeighted: pulse.totalStarsGained > 0,
    hasExpandableDetails: languageShares.length > 0 || beacons.length > 0,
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
    const streakLabel = describeStreak(entry, movementTone === "new");
    const newbornLabel = formatNewbornBadge(
      entry.createdAt,
      context.snapshotReferenceTime,
    );
    const briefOneLineText =
      typeof entry.briefOneLine === "string" ? entry.briefOneLine.trim() : "";
    const fallbackDesc =
      typeof entry.description === "string" ? entry.description.trim() : "";

    const displayRank = isOfficialOrder ? entry.rank : index + 1;
    const surgeRatio = isSurgeMode ? computeSurgeRatio(entry) : 0;
    const displayTags = Array.isArray(entry.technologyTags)
      ? entry.technologyTags.slice(0, 3)
      : [];

    return {
      ...entry,
      isRead,
      isBookmarked: isSlugBookmarkedInCache(entry.slug),
      rankLabel: String(displayRank).padStart(2, "0"),
      officialRankLabel: isOfficialOrder
        ? ""
        : `官方 #${String(entry.rank).padStart(2, "0")}`,
      surgeRatioLabel: isSurgeMode ? formatSurgeRatio(surgeRatio) : "",
      totalStarsLabel,
      starsGainedLabel: formatGainCount(entry.starsGained),
      briefOneLineText,
      displaySummary: briefOneLineText || fallbackDesc,
      displayTags,
      hasBrief: Boolean(briefOneLineText),
      languageColor: getLanguageColor(entry.primaryLanguage),
      movementTone,
      movementLabel,
      streakLabel,
      newbornLabel,
      // Award Gold/Silver/Bronze podium styling strictly on Official GitHub Trending order
      podiumTier: isOfficialOrder ? resolvePodiumTier(displayRank) : "",
      sparklineSvgUri: buildSparklineSvgDataUri(entry.recentStars, context.theme),
      gainMeterPct: computeGainMeterPct(
        entry.starsGained,
        context.maxBoardStarsGained,
      ),
    };
  });
}

const initialToday = toUtc8DateKey(new Date());
const initialPeriodDef = getPeriodDefinition(DAILY_ALL_BOARD.period);
const initialPinned = getCachedPinnedLanguageScopes();

Page<BoardPageData, BoardPageCustom>({
  requestSequence: 0,
  archiveDatesRequestSequence: 0,
  allEntries: [],
  loadedCapturedAt: "",
  hasPlayedInitialSweep: false,
  sweepTimer: null,
  snackbarTimer: null,
  archiveDatesCache: new Map(),
  inFlightArchiveDatesByKey: new Map(),
  inFlightBookmarkSlugs: new Set(),
  readMarkerActionSeqBySlug: new Map(),
  readMarkerActionSequence: 0,
  lastScrollTop: 0,
  maxScrollTopPx: 0,
  lastSubbarToggleAt: 0,
  scrollBoundsMeasureSeq: 0,
  lastVisitedUnreadSlug: "",
  unsubscribeTheme: null,

  data: {
    themeClass: getThemeRootClass(),
    ...DEFAULT_NAV_METRICS_DATA,
    status: "loading",
    activePeriod: DAILY_ALL_BOARD.period,
    activeLanguageScope: DAILY_ALL_BOARD.languageScope,
    activeSortMode: "official",
    activeSortLabel: getBoardSortModeDefinition("official").label,
    activePeriodLabel: initialPeriodDef.label,
    activeLanguageLabel: formatScopeHeadingLabel(DAILY_ALL_BOARD.languageScope),
    gainUnitLabel: initialPeriodDef.gainUnitLabel,
    archiveGainUnitLabel: ARCHIVE_GAIN_UNIT_LABEL[DAILY_ALL_BOARD.period],
    periodOptions: PERIOD_DEFINITIONS,
    languageOptions: toDisplayLanguageOptions(orderLanguageScopes(initialPinned)),
    pinnedLanguageScopes: initialPinned,
    sortOptions: BOARD_SORT_MODE_DEFINITIONS,
    explainerJumpOptions: EXPLAINER_JUMP_SORT_OPTIONS,
    showSortExplainer: false,
    languageSheetVisible: false,
    shelfSheetVisible: false,
    shelfSheetSlug: "",
    shelfSheetCurrent: DEFAULT_BOOKMARK_SHELF,
    subbarCollapsed: false,
    subbarHeightPx: 0,
    pulseExpanded: false,
    languageScrollIntoView: "",
    newOnly: false,
    hideRead: false,
    todayDateKey: initialToday,
    selectedDate: "",
    archiveSheetVisible: false,
    archiveDatesStatus: "idle",
    availableArchiveDates: [],
    archiveDateGroups: [],
    archiveScrollHeightRpx: 0,
    previousArchiveDate: "",
    nextArchiveDate: "",
    archivePeriodNote: describeArchivePeriodNote(DAILY_ALL_BOARD.period),
    isColdStart: false,
    isSweeping: false,
    observatoryPulse: null,
    totalEntryCount: 0,
    newEntryCount: 0,
    entries: [],
    snackbarVisible: false,
    snackbarMode: "",
    snackbarSlug: "",
    snackbarMessage: "",
    snackbarActionLabel: "",
    updatedLabel: "",
    emptyMessage: "该榜单暂无数据，等待同步",
    filteredEmptyMessage: "",
    errorMessage: "",
  },

  noop() {
    // Blocks touchmove / tap bubbling inside modal sheets.
  },

  onLoad(options?: Record<string, string | undefined>) {
    const today = toUtc8DateKey(new Date());
    const pendingTarget = consumeBoardTabTarget();
    const route = parseBoardRouteParams(options, today);
    const activePeriod = pendingTarget?.period ?? route.period;
    const activeLanguageScope =
      pendingTarget?.languageScope ?? route.languageScope;
    const selectedDate = pendingTarget ? "" : route.selectedDate;
    const periodDef = getPeriodDefinition(activePeriod);
    const navMetrics = getNavMetricsData();

    this.archiveDatesCache = new Map();
    this.inFlightArchiveDatesByKey = new Map();
    this.inFlightBookmarkSlugs = new Set();
    this.readMarkerActionSeqBySlug = new Map();
    this.readMarkerActionSequence = 0;
    this.lastScrollTop = 0;
    this.maxScrollTopPx = 0;
    this.lastSubbarToggleAt = 0;
    this.scrollBoundsMeasureSeq = 0;
    this.lastVisitedUnreadSlug = "";
    this.unsubscribeTheme = subscribeThemeChange((nextTheme) => {
      this.setData({ themeClass: getThemeRootClass(nextTheme) });
      if (this.allEntries.length > 0 && this.data.status === "ready") {
        this.applyFilter();
      }
    });

    this.setData({
      themeClass: getThemeRootClass(),
      ...navMetrics,
      activePeriod,
      activeLanguageScope,
      activeSortMode: route.sortMode,
      activeSortLabel: getBoardSortModeDefinition(route.sortMode).label,
      activePeriodLabel: periodDef.label,
      activeLanguageLabel: formatScopeHeadingLabel(activeLanguageScope),
      gainUnitLabel: periodDef.gainUnitLabel,
      archiveGainUnitLabel: ARCHIVE_GAIN_UNIT_LABEL[activePeriod],
      todayDateKey: today,
      selectedDate,
      archivePeriodNote: describeArchivePeriodNote(activePeriod),
      languageScrollIntoView: pendingTarget
        ? `lang-${activeLanguageScope}`
        : route.hasExplicitScope && activeLanguageScope !== "all"
          ? `lang-${activeLanguageScope}`
          : "",
    });
    this.hasPlayedInitialSweep = false;
    this.sweepTimer = null;
    this.snackbarTimer = null;
    this.syncLanguageOptions();
    void this.loadBoard(false);
    if (selectedDate) {
      void this.loadAvailableArchiveDates(false);
    }
    this.ensurePreferencesSynced();
    this.ensureBookmarksSynced();
    this.ensureReadMarkersSynced();
  },

  onReady() {
    this.measureScrollBounds();
  },

  onShow() {
    syncPageNavMetrics(this);
    const activeTheme = syncThemeFromSystem();
    const nextThemeClass = getThemeRootClass(activeTheme);
    const themeChanged = this.data.themeClass !== nextThemeClass;
    if (themeChanged) {
      this.setData({ themeClass: nextThemeClass });
    }
    this.syncLanguageOptions();

    const pendingTarget = consumeBoardTabTarget();
    if (pendingTarget) {
      this.lastVisitedUnreadSlug = "";
      const scrollIntoView = `lang-${pendingTarget.languageScope}`;
      const needsSwitch =
        pendingTarget.period !== this.data.activePeriod ||
        pendingTarget.languageScope !== this.data.activeLanguageScope ||
        Boolean(this.data.selectedDate) ||
        this.data.status === "error";

      if (needsSwitch) {
        const periodDef = getPeriodDefinition(pendingTarget.period);
        this.resetBoardContextForSwitch({
          activePeriod: pendingTarget.period,
          activePeriodLabel: periodDef.label,
          gainUnitLabel: periodDef.gainUnitLabel,
          archiveGainUnitLabel: ARCHIVE_GAIN_UNIT_LABEL[pendingTarget.period],
          archivePeriodNote: describeArchivePeriodNote(pendingTarget.period),
          activeLanguageScope: pendingTarget.languageScope,
          activeLanguageLabel: formatScopeHeadingLabel(
            pendingTarget.languageScope,
          ),
          selectedDate: "",
          languageScrollIntoView: scrollIntoView,
        });
        this.ensureReaderStoresSynced();
        return;
      }

      if (scrollIntoView !== this.data.languageScrollIntoView) {
        this.setData({ languageScrollIntoView: scrollIntoView });
      }
    }

    if (this.allEntries.length > 0 && this.data.status === "ready") {
      const visitedSlug = this.lastVisitedUnreadSlug;
      this.lastVisitedUnreadSlug = "";
      const filteredView = this.buildFilteredView();
      this.setData(filteredView, () => {
        this.measureScrollBounds();
      });

      if (
        visitedSlug &&
        this.data.hideRead &&
        !filteredView.entries.some((item) => item.slug === visitedSlug) &&
        this.allEntries.some((item) => item.slug === visitedSlug)
      ) {
        this.showReadHideUndo(visitedSlug, true);
      }
    } else {
      this.lastVisitedUnreadSlug = "";
    }
    this.ensureReaderStoresSynced();
  },

  onHide() {
    this.clearSweepTimer();
    this.clearSnackbar();
    if (
      this.data.isSweeping ||
      this.data.archiveSheetVisible ||
      this.data.languageSheetVisible ||
      this.data.shelfSheetVisible ||
      this.data.showSortExplainer
    ) {
      this.setData({
        isSweeping: false,
        archiveSheetVisible: false,
        languageSheetVisible: false,
        shelfSheetVisible: false,
        showSortExplainer: false,
      });
    }
  },

  onUnload() {
    this.clearSweepTimer();
    this.clearSnackbar();
    if (this.unsubscribeTheme) {
      this.unsubscribeTheme();
      this.unsubscribeTheme = null;
    }
  },

  measureScrollBounds() {
    const seq = ++this.scrollBoundsMeasureSeq;
    let windowHeight = 0;
    try {
      if (typeof wx.getWindowInfo === "function") {
        windowHeight = wx.getWindowInfo().windowHeight ?? 0;
      } else if (typeof wx.getSystemInfoSync === "function") {
        windowHeight = wx.getSystemInfoSync().windowHeight ?? 0;
      }
    } catch {
      windowHeight = 0;
    }

    const query = wx.createSelectorQuery().in(this);
    query.select("#board-subbar").boundingClientRect();
    query.select(".board-page").boundingClientRect();
    query.exec((results) => {
      if (seq !== this.scrollBoundsMeasureSeq || !Array.isArray(results)) {
        return;
      }
      const subbarRect = results[0] as { height?: number } | null | undefined;
      const pageRect = results[1] as { height?: number } | null | undefined;
      const patch: Partial<BoardPageData> = {};

      const measuredSubbarHeight =
        typeof subbarRect?.height === "number" && subbarRect.height > 20
          ? Math.ceil(subbarRect.height)
          : 0;
      if (
        measuredSubbarHeight > 0 &&
        Math.abs(measuredSubbarHeight - this.data.subbarHeightPx) >= 2
      ) {
        patch.subbarHeightPx = measuredSubbarHeight;
      }

      if (typeof pageRect?.height === "number" && windowHeight > 0) {
        this.maxScrollTopPx = Math.max(
          0,
          Math.round(pageRect.height - windowHeight),
        );
        if (
          this.maxScrollTopPx <= SUBBAR_MIN_SCROLLABLE_PX &&
          this.data.subbarCollapsed
        ) {
          patch.subbarCollapsed = false;
        }
      }

      if (Object.keys(patch).length > 0) {
        this.setData(patch);
      }
    });
  },

  onPageScroll(event) {
    const scrollTop = Math.max(0, event.scrollTop);
    if (
      scrollTop <= SUBBAR_TOP_SAFE_PX ||
      (this.maxScrollTopPx > 0 &&
        this.maxScrollTopPx <= SUBBAR_MIN_SCROLLABLE_PX)
    ) {
      this.lastScrollTop = scrollTop;
      if (this.data.subbarCollapsed) {
        this.lastSubbarToggleAt = Date.now();
        this.setData({ subbarCollapsed: false });
      }
      return;
    }

    // Freeze subbar state near bottom edge to block iOS/Android rubber-band bounce oscillation
    if (
      this.maxScrollTopPx > SUBBAR_MIN_SCROLLABLE_PX &&
      scrollTop >= this.maxScrollTopPx - SUBBAR_BOTTOM_GUARD_PX
    ) {
      this.lastScrollTop = scrollTop;
      return;
    }

    const now = Date.now();
    if (now - this.lastSubbarToggleAt < SUBBAR_TOGGLE_COOLDOWN_MS) {
      this.lastScrollTop = scrollTop;
      return;
    }

    const delta = scrollTop - this.lastScrollTop;
    if (delta >= SUBBAR_COLLAPSE_DELTA_PX) {
      this.lastScrollTop = scrollTop;
      if (!this.data.subbarCollapsed) {
        this.lastSubbarToggleAt = now;
        this.setData({ subbarCollapsed: true });
      }
    } else if (delta <= -SUBBAR_EXPAND_DELTA_PX) {
      this.lastScrollTop = scrollTop;
      if (this.data.subbarCollapsed) {
        this.lastSubbarToggleAt = now;
        this.setData({ subbarCollapsed: false });
      }
    }
  },

  onPullDownRefresh() {
    void this.loadBoard(true);
    if (this.data.selectedDate || this.data.archiveSheetVisible) {
      void this.loadAvailableArchiveDates(true);
    }
    this.ensureReaderStoresSynced();
  },

  clearSweepTimer() {
    if (this.sweepTimer !== null) {
      clearTimeout(this.sweepTimer);
      this.sweepTimer = null;
    }
  },

  clearSnackbar() {
    if (this.snackbarTimer !== null) {
      clearTimeout(this.snackbarTimer);
      this.snackbarTimer = null;
    }
    if (this.data.snackbarVisible || this.data.snackbarSlug) {
      this.setData({
        snackbarVisible: false,
        snackbarMode: "",
        snackbarSlug: "",
        snackbarMessage: "",
        snackbarActionLabel: "",
      });
    }
  },

  showReadHideUndo(slug, fromDetailReturn = false) {
    if (this.snackbarTimer !== null) {
      clearTimeout(this.snackbarTimer);
      this.snackbarTimer = null;
    }
    this.setData({
      snackbarVisible: true,
      snackbarMode: "readHide",
      snackbarSlug: slug,
      snackbarMessage: fromDetailReturn ? `已读并隐藏 ${slug}` : `已隐藏 ${slug}`,
      snackbarActionLabel: "撤销",
    });
    this.snackbarTimer = setTimeout(() => {
      this.snackbarTimer = null;
      this.setData({
        snackbarVisible: false,
        snackbarMode: "",
        snackbarSlug: "",
        snackbarMessage: "",
        snackbarActionLabel: "",
      });
    }, READ_HIDE_UNDO_MS);
  },

  showBookmarkShelfSnackbar(slug, shelf) {
    if (this.snackbarTimer !== null) {
      clearTimeout(this.snackbarTimer);
      this.snackbarTimer = null;
    }
    const label = getBookmarkShelfDefinition(normalizeBookmarkShelf(shelf)).label;
    this.setData({
      snackbarVisible: true,
      snackbarMode: "bookmarkShelf",
      snackbarSlug: slug,
      snackbarMessage: `已加入收藏（${label}）`,
      snackbarActionLabel: "换分组",
    });
    this.snackbarTimer = setTimeout(() => {
      this.snackbarTimer = null;
      this.setData({
        snackbarVisible: false,
        snackbarMode: "",
        snackbarSlug: "",
        snackbarMessage: "",
        snackbarActionLabel: "",
      });
    }, BOOKMARK_SHELF_BAR_MS);
  },

  scrollToTop() {
    this.lastScrollTop = 0;
    if (this.data.subbarCollapsed) {
      this.setData({ subbarCollapsed: false });
    }
    wx.pageScrollTo({
      scrollTop: 0,
      duration: 160,
      fail: () => {
        // Ignore if page is transitioning
      },
    });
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

  ensureReaderStoresSynced() {
    if (!isPreferencesHydrated()) {
      this.ensurePreferencesSynced();
    }
    if (!isBookmarksHydrated()) {
      this.ensureBookmarksSynced();
    }
    if (!isReadMarkersHydrated()) {
      this.ensureReadMarkersSynced();
    }
  },

  resetBoardContextForSwitch(patch) {
    this.clearSnackbar();
    this.archiveDatesRequestSequence++;
    this.scrollToTop();
    this.setData({
      ...patch,
      subbarCollapsed: false,
      archiveSheetVisible: false,
      languageSheetVisible: false,
      archiveDatesStatus: "idle",
      availableArchiveDates: [],
      archiveDateGroups: [],
      archiveScrollHeightRpx: 0,
      previousArchiveDate: "",
      nextArchiveDate: "",
    });
    void this.loadBoard(false);
    if (this.data.selectedDate) {
      void this.loadAvailableArchiveDates(false);
    }
  },

  async loadAvailableArchiveDates(forceRefresh = false) {
    const today = toUtc8DateKey(new Date());
    const board = {
      period: this.data.activePeriod,
      languageScope: this.data.activeLanguageScope,
    };
    const cacheKey = `${makeBoardKey(board)}@${today}`;

    if (!forceRefresh && this.archiveDatesCache.has(cacheKey)) {
      const cached = this.archiveDatesCache.get(cacheKey) ?? [];
      const adjacent = resolveAdjacentArchiveDates(
        cached,
        this.data.selectedDate,
      );
      const groups = groupArchiveDates(cached, today);
      this.setData({
        todayDateKey: today,
        archiveDatesStatus: "ready",
        availableArchiveDates: cached,
        archiveDateGroups: groups,
        archiveScrollHeightRpx: computeArchiveScrollHeightRpx(groups),
        previousArchiveDate: adjacent.previousDate ?? "",
        nextArchiveDate: adjacent.nextDate ?? "",
      });
      return;
    }

    const requestId = ++this.archiveDatesRequestSequence;
    this.setData({
      todayDateKey: today,
      archiveDatesStatus: "loading",
    });

    let fetchPromise = !forceRefresh
      ? this.inFlightArchiveDatesByKey.get(cacheKey)
      : undefined;
    if (!fetchPromise) {
      fetchPromise = fetchAvailableArchiveDates(
        board,
        today,
        ARCHIVE_DATES_LIMIT,
      ).finally(() => {
        if (this.inFlightArchiveDatesByKey.get(cacheKey) === fetchPromise) {
          this.inFlightArchiveDatesByKey.delete(cacheKey);
        }
      });
      this.inFlightArchiveDatesByKey.set(cacheKey, fetchPromise);
    }

    try {
      const dates = await fetchPromise;
      if (requestId !== this.archiveDatesRequestSequence) {
        return;
      }
      this.archiveDatesCache.set(cacheKey, dates);
      const adjacent = resolveAdjacentArchiveDates(
        dates,
        this.data.selectedDate,
      );
      const groups = groupArchiveDates(dates, today);
      this.setData({
        todayDateKey: today,
        archiveDatesStatus: "ready",
        availableArchiveDates: dates,
        archiveDateGroups: groups,
        archiveScrollHeightRpx: computeArchiveScrollHeightRpx(groups),
        previousArchiveDate: adjacent.previousDate ?? "",
        nextArchiveDate: adjacent.nextDate ?? "",
      });
    } catch (error) {
      if (requestId !== this.archiveDatesRequestSequence) {
        return;
      }
      console.error("Failed to fetch available archive dates:", board, error);
      this.setData({
        archiveDatesStatus: "error",
      });
    }
  },

  switchLanguageScope(scope, scrollIntoView) {
    if (scope === this.data.activeLanguageScope) {
      return;
    }

    this.resetBoardContextForSwitch({
      activeLanguageScope: scope,
      activeLanguageLabel: formatScopeHeadingLabel(scope),
      ...(scrollIntoView
        ? { languageScrollIntoView: `lang-${scope}` }
        : this.data.languageScrollIntoView
          ? { languageScrollIntoView: "" }
          : {}),
    });
  },

  onSelectPeriod(event) {
    const period = event.currentTarget.dataset.period;
    if (!isPeriod(period) || period === this.data.activePeriod) {
      return;
    }

    const definition = getPeriodDefinition(period);
    this.resetBoardContextForSwitch({
      activePeriod: period,
      activePeriodLabel: definition.label,
      gainUnitLabel: definition.gainUnitLabel,
      archiveGainUnitLabel: ARCHIVE_GAIN_UNIT_LABEL[period],
      archivePeriodNote: describeArchivePeriodNote(period),
    });
  },

  onSelectLanguageScope(event) {
    const scope = event.currentTarget.dataset.scope;
    if (!isLanguageScope(scope)) {
      return;
    }
    this.switchLanguageScope(scope, false);
  },

  onOpenLanguageSheet() {
    this.setData({
      languageSheetVisible: true,
      pinnedLanguageScopes: getCachedPinnedLanguageScopes(),
    });
  },

  onCloseLanguageSheet() {
    if (!this.data.languageSheetVisible) {
      return;
    }
    this.setData({ languageSheetVisible: false });
  },

  onPickLanguageFromSheet(event) {
    const scope = event.detail?.scope;
    this.setData({ languageSheetVisible: false });
    if (!isLanguageScope(scope)) {
      return;
    }
    this.switchLanguageScope(scope, true);
  },

  onOpenLanguageSettings() {
    this.setData({ languageSheetVisible: false });
    requestMePinnedLanguageScopesFocus();
    wx.switchTab({
      url: "/pages/me/index",
      fail: () => {
        clearMePinnedLanguageScopesFocus();
      },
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
      wx.showToast({
        title: `已归类到「${label}」`,
        icon: "none",
      });
    } catch (error) {
      console.error("Failed to update bookmark shelf from board:", slug, error);
      wx.showToast({
        title: "分组更新失败，请重试",
        icon: "none",
      });
    }
  },

  onTapScanTime() {
    wx.showToast({
      title: "每日 08:00 与 20:00（UTC+8）自动更新",
      icon: "none",
      duration: 2600,
    });
  },

  onTogglePulseExpanded() {
    if (!this.data.observatoryPulse?.hasExpandableDetails) {
      return;
    }
    this.setData({ pulseExpanded: !this.data.pulseExpanded }, () => {
      this.measureScrollBounds();
    });
  },

  onTapPulseLanguage(event) {
    const scope = event.currentTarget.dataset.scope;
    if (!isLanguageScope(scope) || scope === "all") {
      return;
    }
    this.switchLanguageScope(scope, true);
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

    this.scrollToTop();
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
    this.clearSnackbar();
    this.setData({ newOnly: false, hideRead: false });
    this.applyFilter();
  },

  onToggleNewOnly() {
    this.setData({ newOnly: !this.data.newOnly });
    this.applyFilter();
  },

  onToggleHideRead() {
    const nextHideRead = !this.data.hideRead;
    if (!nextHideRead && this.data.snackbarMode === "readHide") {
      this.clearSnackbar();
    }
    this.setData({ hideRead: nextHideRead });
    this.applyFilter();
  },

  applyDateSelection(nextSelectedDate) {
    const today = toUtc8DateKey(new Date());
    const normalized: DateKey | "" =
      nextSelectedDate && nextSelectedDate < today ? nextSelectedDate : "";
    this.clearSnackbar();
    this.scrollToTop();
    const adjacent = resolveAdjacentArchiveDates(
      this.data.availableArchiveDates,
      normalized,
    );
    this.setData({
      todayDateKey: today,
      selectedDate: normalized,
      archiveSheetVisible: false,
      previousArchiveDate: adjacent.previousDate ?? "",
      nextArchiveDate: adjacent.nextDate ?? "",
    });
    void this.loadBoard(false);
    if (normalized && this.data.archiveDatesStatus !== "ready") {
      void this.loadAvailableArchiveDates(false);
    }
  },

  onOpenArchiveSheet() {
    this.setData({ archiveSheetVisible: true });
    void this.loadAvailableArchiveDates(false);
  },

  onCloseArchiveSheet() {
    if (!this.data.archiveSheetVisible) {
      return;
    }
    this.setData({ archiveSheetVisible: false });
  },

  onRetryArchiveDates() {
    void this.loadAvailableArchiveDates(true);
  },

  onPickArchiveDate(event) {
    const date = event.currentTarget.dataset.date;
    if (!date) {
      return;
    }
    if (date === this.data.selectedDate) {
      this.onCloseArchiveSheet();
      return;
    }
    this.applyDateSelection(date);
  },

  onStepPreviousArchive() {
    if (!this.data.previousArchiveDate) {
      return;
    }
    this.applyDateSelection(this.data.previousArchiveDate);
  },

  onStepNextArchive() {
    if (!this.data.nextArchiveDate) {
      return;
    }
    this.applyDateSelection(this.data.nextArchiveDate);
  },

  onReturnToToday() {
    if (!this.data.selectedDate) {
      this.onCloseArchiveSheet();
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
    const displayEntry = this.data.entries.find((item) => item.slug === slug);
    this.lastVisitedUnreadSlug =
      displayEntry && !displayEntry.isRead ? slug : "";
    wx.navigateTo({
      url: `/pages/repository-detail/index?slug=${encodeURIComponent(slug)}&period=${this.data.activePeriod}`,
    });
  },

  async onToggleBookmark(event) {
    const slug = event.currentTarget.dataset.slug;
    if (!slug || this.inFlightBookmarkSlugs.has(slug)) {
      return;
    }

    const entry = this.allEntries.find((item) => item.slug === slug);
    if (!entry) {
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
            "Failed to hydrate bookmarks before toggling:",
            slug,
            hydrationError,
          );
          wx.showToast({
            title: "收藏状态同步中，请稍后重试",
            icon: "none",
          });
          return;
        }
      }

      wasBookmarked = isSlugBookmarkedInCache(slug);
      const syncPromise = wasBookmarked
        ? removeBookmark(slug)
        : addBookmarkFromRankEntry(entry);
      this.applyFilter();

      await syncPromise;
      this.applyFilter();
      if (!wasBookmarked) {
        const bookmark = getBookmarkInCache(slug);
        this.showBookmarkShelfSnackbar(
          slug,
          normalizeBookmarkShelf(bookmark?.shelf),
        );
      } else if (
        this.data.snackbarMode === "bookmarkShelf" &&
        this.data.snackbarSlug === slug
      ) {
        this.clearSnackbar();
      }
    } catch (error) {
      console.error("Failed to toggle bookmark on board:", slug, error);
      this.applyFilter();
      wx.showToast({
        title: wasBookmarked ? "取消收藏失败，请重试" : "收藏失败，请重试",
        icon: "none",
      });
    } finally {
      this.inFlightBookmarkSlugs.delete(slug);
    }
  },

  async onToggleReadMarker(event) {
    const slug = event.currentTarget.dataset.slug;
    if (!slug) {
      return;
    }

    const displayEntry = this.data.entries.find((item) => item.slug === slug);
    const rawEntry = this.allEntries.find((item) => item.slug === slug);
    if (!displayEntry || !rawEntry) {
      return;
    }

    const wasRead = displayEntry.isRead;
    const actionSeq = ++this.readMarkerActionSequence;
    this.readMarkerActionSeqBySlug.set(slug, actionSeq);

    const fallbackSummary =
      rawEntry.briefOneLine?.trim() || rawEntry.description?.trim() || null;

    const syncPromise = wasRead
      ? unmarkRepositoryAsRead(slug)
      : markRepositoryAsRead(slug, {
          primaryLanguage: rawEntry.primaryLanguage,
          summary: fallbackSummary,
        });

    this.applyFilter();

    if (!wasRead && this.data.hideRead) {
      this.showReadHideUndo(slug, false);
    } else if (
      this.data.snackbarMode === "readHide" &&
      this.data.snackbarSlug === slug
    ) {
      this.clearSnackbar();
    }

    try {
      await syncPromise;
      if (this.readMarkerActionSeqBySlug.get(slug) === actionSeq) {
        this.applyFilter();
      }
    } catch (error) {
      console.error("Failed to toggle read marker:", slug, error);
      if (this.readMarkerActionSeqBySlug.get(slug) === actionSeq) {
        if (
          this.data.snackbarMode === "readHide" &&
          this.data.snackbarSlug === slug
        ) {
          this.clearSnackbar();
        }
        this.applyFilter();
        wx.showToast({
          title: wasRead ? "恢复未读失败，请重试" : "已读状态同步失败，请重试",
          icon: "none",
        });
      }
    }
  },

  async onTapSnackbarAction() {
    const mode = this.data.snackbarMode;
    const slug = this.data.snackbarSlug;
    this.clearSnackbar();
    if (!slug) {
      return;
    }

    if (mode === "readHide") {
      await this.onUndoHideRead(slug);
      return;
    }

    if (mode === "bookmarkShelf") {
      const bookmark = getBookmarkInCache(slug);
      if (!bookmark) {
        return;
      }
      this.setData({
        shelfSheetVisible: true,
        shelfSheetSlug: slug,
        shelfSheetCurrent: normalizeBookmarkShelf(bookmark.shelf),
      });
    }
  },

  async onUndoHideRead(slug) {
    const actionSeq = ++this.readMarkerActionSequence;
    this.readMarkerActionSeqBySlug.set(slug, actionSeq);
    const syncPromise = unmarkRepositoryAsRead(slug);
    this.applyFilter();

    try {
      await syncPromise;
      if (this.readMarkerActionSeqBySlug.get(slug) === actionSeq) {
        this.applyFilter();
      }
    } catch (error) {
      console.error("Failed to undo read-hide:", slug, error);
      if (this.readMarkerActionSeqBySlug.get(slug) === actionSeq) {
        this.applyFilter();
        wx.showToast({
          title: "撤销失败，请重试",
          icon: "none",
        });
      }
    }
  },

  buildBoardSharePayload() {
    const query = serializeBoardShareQuery({
      period: this.data.activePeriod,
      languageScope: this.data.activeLanguageScope,
      sortMode: this.data.activeSortMode,
      selectedDate: this.data.selectedDate,
    });
    const titleParts = [
      "星标雷达",
      this.data.selectedDate
        ? `${this.data.selectedDate} ${this.data.activePeriodLabel}`
        : this.data.activePeriodLabel,
      this.data.activeLanguageLabel,
    ];
    if (this.data.activeSortMode !== "official") {
      titleParts.push(this.data.activeSortLabel);
    }
    return {
      title: titleParts.join(" · "),
      query,
    };
  },

  onShareAppMessage() {
    const { title, query } = this.buildBoardSharePayload();
    return {
      title,
      path: `/pages/board/index?${query}`,
    };
  },

  onShareTimeline() {
    return this.buildBoardSharePayload();
  },

  onRetry() {
    void this.loadBoard(false);
    if (this.data.selectedDate) {
      void this.loadAvailableArchiveDates(false);
    }
    this.ensureReaderStoresSynced();
  },

  syncLanguageOptions() {
    const pinned = getCachedPinnedLanguageScopes();
    const ordered = orderLanguageScopes(pinned);
    const current = this.data.languageOptions;
    const isSameOrder =
      current.length === ordered.length &&
      current.every(
        (definition, index) => definition.scope === ordered[index]?.scope,
      );
    if (!isSameOrder) {
      this.setData({
        languageOptions: toDisplayLanguageOptions(ordered),
        pinnedLanguageScopes: pinned,
      });
    }
  },

  ensurePreferencesSynced() {
    void ensurePreferencesHydrated()
      .then(() => {
        this.syncLanguageOptions();
      })
      .catch(() => undefined);
  },

  ensureBookmarksSynced() {
    void ensureBookmarksHydrated()
      .then(() => {
        if (this.allEntries.length > 0 && this.data.status === "ready") {
          this.applyFilter();
        }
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

    const snapshotReferenceTime = !Number.isNaN(parsedCaptureMs)
      ? new Date(parsedCaptureMs)
      : referenceTime;

    let maxBoardStarsGained = 0;
    for (const entry of this.allEntries) {
      if (
        typeof entry.starsGained === "number" &&
        Number.isFinite(entry.starsGained) &&
        entry.starsGained > maxBoardStarsGained
      ) {
        maxBoardStarsGained = entry.starsGained;
      }
    }

    const entries = toDisplayEntries(projected, {
      sortMode,
      isColdStart,
      snapshotReferenceTime,
      theme: getCurrentTheme(),
      maxBoardStarsGained,
    });

    return {
      totalEntryCount,
      newEntryCount,
      entries,
      filteredEmptyMessage: describeFilteredEmpty(
        activeNewOnly,
        activeHideRead,
        isColdStart,
      ),
    };
  },

  applyFilter() {
    this.setData(this.buildFilteredView(), () => {
      this.measureScrollBounds();
    });
  },

  async loadBoard(isRefresh = false) {
    const requestId = ++this.requestSequence;
    const wasReadyBeforeRefresh = isRefresh && this.data.status === "ready";
    const previousCapturedAt = wasReadyBeforeRefresh
      ? this.loadedCapturedAt
      : "";
    const today = toUtc8DateKey(new Date());
    const board = {
      period: this.data.activePeriod,
      languageScope: this.data.activeLanguageScope,
    };
    const historicalDate = this.data.selectedDate;

    if (!isRefresh) {
      this.allEntries = [];
      this.loadedCapturedAt = "";
      this.setData({
        status: "loading",
        todayDateKey: today,
        observatoryPulse: null,
        totalEntryCount: 0,
        newEntryCount: 0,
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
        this.allEntries = [];
        this.loadedCapturedAt = boardCapture?.capturedAt ?? "";
        this.setData({
          status: "empty",
          todayDateKey: today,
          isColdStart: false,
          observatoryPulse: null,
          totalEntryCount: 0,
          newEntryCount: 0,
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

      const isUnchangedLiveSnapshot =
        wasReadyBeforeRefresh &&
        !historicalDate &&
        Boolean(previousCapturedAt) &&
        boardCapture.capturedAt === previousCapturedAt;
      const isColdStart = Boolean(boardCapture.isColdStart);
      // Never hide & replay 700ms card reveal animation when pull-to-refresh returns identical batch
      const shouldSweep =
        !isUnchangedLiveSnapshot && (isRefresh || !this.hasPlayedInitialSweep);
      this.hasPlayedInitialSweep = true;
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
          isColdStart,
          observatoryPulse,
          ...filteredView,
          updatedLabel: formatUtc8DateTime(boardCapture.capturedAt),
        },
        () => {
          this.measureScrollBounds();
          if (shouldSweep) {
            this.triggerRadarSweep();
          }
          if (isUnchangedLiveSnapshot) {
            wx.showToast({
              title: "当前已是最新批次（每日 08:00 / 20:00 更新）",
              icon: "none",
              duration: 2400,
            });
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

      this.allEntries = [];
      this.loadedCapturedAt = "";
      this.setData({
        status: "error",
        todayDateKey: today,
        observatoryPulse: null,
        totalEntryCount: 0,
        newEntryCount: 0,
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
