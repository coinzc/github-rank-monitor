import {
  DEFAULT_BOOKMARK_SHELF,
  PERIODS,
  formatActivePlacementLabel,
  getBookmarkShelfDefinition,
  getFreshActivePlacements,
  getPeriodDefinition,
  isBookmarkShelf,
  isLanguageScope,
  isNonNegativeFiniteNumber,
  isPeriod,
  normalizeBookmarkShelf,
  projectTrajectorySeries,
  resolveTrackedLanguageScope,
  sanitizeHomepageUrl,
  toUtc8DateKey,
  type BoardKey,
  type Bookmark,
  type BookmarkShelf,
  type BookmarkShelfIconName,
  type Brief,
  type LanguageScope,
  type Period,
  type ProjectedTrajectoryPoint,
  type Repository,
  type RepositorySlug,
  type TrajectoryChartSeries,
} from "@github-rank-monitor/shared";
import { fetchLatestCycleCapturedAt } from "../../services/board-service";
import {
  addBookmark,
  getBookmarkInCache,
  getRepositoryBookmark,
  removeBookmark,
  updateBookmarkShelf,
} from "../../services/bookmark-service";
import { markRepositoryAsRead } from "../../services/read-marker-service";
import { fetchRepositoryBySlug } from "../../services/repository-service";
import {
  formatCompactNumber,
  formatGainCount,
  formatHomepageDisplay,
  formatPushFreshness,
  formatRepositoryAgePill,
  formatUtc8DateTime,
} from "../../utils/format";
import { getLanguageColor } from "../../utils/language-colors";
import {
  DEFAULT_NAV_METRICS_DATA,
  getNavMetricsData,
  syncPageNavMetrics,
} from "../../utils/nav-metrics";
import {
  clearBoardTabTarget,
  requestBoardTabTarget,
} from "../../utils/tab-focus";
import {
  getCurrentTheme,
  subscribeThemeChange,
  syncThemeFromSystem,
} from "../../utils/theme";
import {
  drawTrajectoryChart,
  resolveTrajectoryTouchPointIndex,
  type Canvas2DNode,
  type TrajectoryChartMetric,
} from "../../utils/trajectory-canvas";

type DetailStatus = "loading" | "ready" | "empty" | "error";

const COPY_BANNER_DURATION_MS = 3000;
const COPY_BANNER_TEXT = "链接已复制，请粘贴至系统浏览器打开";

interface DisplayActivePlacement {
  readonly boardKey: BoardKey;
  readonly period: Period;
  readonly languageScope: LanguageScope;
  readonly label: string;
}

interface TrajectoryReadout {
  readonly dateKey: string;
  readonly totalStarsLabel: string;
  readonly bestRankLabel: string;
  readonly unrankedGapLabel: string;
}

interface CachedCanvasState {
  readonly node: Canvas2DNode;
  readonly width: number;
  readonly height: number;
  readonly left: number;
}

interface PendingScrubTouch {
  readonly x?: number;
  readonly clientX?: number;
}

interface DetailPageData {
  navTopPx: number;
  navHeightPx: number;
  capsuleRightPx: number;
  canNavigateBack: boolean;
  status: DetailStatus;
  slug: string;
  owner: string;
  name: string;
  url: string;
  homepage: string;
  homepageDisplay: string;
  primaryLanguage: string;
  primaryLanguageScope: LanguageScope | "";
  languageColor: string;
  license: string;
  createdAgeLabel: string;
  isNewborn: boolean;
  pushedFreshnessLabel: string;
  isArchived: boolean;
  description: string;
  showOriginalDescription: boolean;
  brief: Brief | null;
  isBookmarked: boolean;
  bookmarkShelf: BookmarkShelf;
  bookmarkShelfIconName: BookmarkShelfIconName;
  bookmarkShelfLabel: string;
  shelfSheetVisible: boolean;
  markedAsRead: boolean;
  totalStarsLabel: string;
  forksLabel: string;
  periodGainValueLabel: string;
  hasPeriodGain: boolean;
  periodGainTitleLabel: string;
  hasOpenIssues: boolean;
  openIssuesLabel: string;
  activePlacements: readonly DisplayActivePlacement[];
  latestRankedLabel: string;
  chartMetric: TrajectoryChartMetric;
  trajectoryPointCount: number;
  trajectorySummary: string;
  trajectoryReadout: TrajectoryReadout | null;
  singleDayPoint: TrajectoryReadout | null;
  copyBannerVisible: boolean;
  copyBannerText: string;
  errorMessage: string;
}

interface DetailPageCustom {
  activePeriod: Period;
  targetSlug: RepositorySlug | "";
  loadedRepository: Repository | null;
  loadRequestSequence: number;
  bookmarkMutationCount: number;
  shelfMutationSequence: number;
  bookmarkSyncInFlight: boolean;
  shelfSyncInFlight: boolean;
  trajectorySeries: TrajectoryChartSeries | null;
  activeTrajectoryIndex: number;
  cachedCanvas: CachedCanvasState | null;
  canvasQueryInFlight: boolean;
  pendingScrubTouch: PendingScrubTouch | null;
  isPageActive: boolean;
  copyBannerTimer: ReturnType<typeof setTimeout> | null;
  unsubscribeTheme: (() => void) | null;
  loadRepository(): Promise<void>;
  renderTrajectoryCanvas(): void;
  applyScrubTouch(touch: PendingScrubTouch, canvas: CachedCanvasState): void;
  scrubTrajectoryFromEvent(event: WechatMiniprogram.TouchEvent): void;
  showCopyBanner(): void;
  clearCopyBanner(): void;
  copyLink(data: string): void;
  navigateToBoardTab(period: Period, languageScope: LanguageScope): void;
  onNavigateBack(): void;
  onTapPrimaryLanguage(): void;
  onTapActivePlacement(
    event: WechatMiniprogram.TouchEvent<{
      period?: Period;
      scope?: LanguageScope;
    }>,
  ): void;
  onTapTechTag(event: WechatMiniprogram.TouchEvent<{ tag?: string }>): void;
  onSelectChartMetric(
    event: WechatMiniprogram.TouchEvent<{ metric?: TrajectoryChartMetric }>,
  ): void;
  onTrajectoryTouchStart(event: WechatMiniprogram.TouchEvent): void;
  onTrajectoryTouchMove(event: WechatMiniprogram.TouchEvent): void;
  onToggleBookmark(): Promise<void>;
  onOpenShelfSheet(): void;
  onCloseShelfSheet(): void;
  onSelectBookmarkShelf(
    event: WechatMiniprogram.CustomEvent<{ shelf?: BookmarkShelf }>,
  ): Promise<void>;
  onCopyUrl(): void;
  onCopyHomepage(): void;
  onRetry(): void;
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

function parsePeriod(raw: string | undefined): Period {
  return isPeriod(raw) ? raw : "daily";
}

function isValidSlug(value: string): value is RepositorySlug {
  const parts = value.split("/");
  return (
    parts.length === 2 &&
    Boolean(parts[0]?.trim()) &&
    Boolean(parts[1]?.trim())
  );
}

function resolvePeriodGain(
  repository: Repository,
  preferredPeriod: Period,
): { valueLabel: string; titleLabel: string; hasGain: boolean } {
  const gains = repository.latestPeriodGains;
  const candidatePeriods: Period[] = [
    preferredPeriod,
    ...PERIODS.filter((period) => period !== preferredPeriod),
  ];

  for (const period of candidatePeriods) {
    const value = gains?.[period];
    if (typeof value === "number") {
      const unit = getPeriodDefinition(period).gainUnitLabel;
      return {
        valueLabel: `+${formatGainCount(value)}`,
        titleLabel: `${unit}涨星`,
        hasGain: true,
      };
    }
  }

  return {
    valueLabel: "—",
    titleLabel: `${getPeriodDefinition(preferredPeriod).gainUnitLabel}涨星`,
    hasGain: false,
  };
}

function buildTrajectoryReadout(
  point: ProjectedTrajectoryPoint | undefined,
): TrajectoryReadout | null {
  if (!point) {
    return null;
  }
  const unrankedDays =
    point.gapDaysFromPrevious > 1 ? point.gapDaysFromPrevious - 1 : 0;
  return {
    dateKey: point.dateKey,
    totalStarsLabel: formatGainCount(point.totalStars),
    bestRankLabel: `#${point.bestRank}`,
    unrankedGapLabel:
      unrankedDays > 0 ? `前段间隔 ${unrankedDays} 天未上榜` : "",
  };
}

function buildShelfViewState(shelf: BookmarkShelf): Pick<
  DetailPageData,
  "bookmarkShelf" | "bookmarkShelfIconName" | "bookmarkShelfLabel"
> {
  const normalized = normalizeBookmarkShelf(shelf);
  const definition = getBookmarkShelfDefinition(normalized);
  return {
    bookmarkShelf: normalized,
    bookmarkShelfIconName: definition.iconName,
    bookmarkShelfLabel: definition.label,
  };
}

function buildBookmarkState(bookmark: Bookmark | null): Pick<
  DetailPageData,
  | "isBookmarked"
  | "bookmarkShelf"
  | "bookmarkShelfIconName"
  | "bookmarkShelfLabel"
> {
  return {
    isBookmarked: bookmark !== null,
    ...buildShelfViewState(normalizeBookmarkShelf(bookmark?.shelf)),
  };
}

Page<DetailPageData, DetailPageCustom>({
  activePeriod: "daily",
  targetSlug: "",
  loadedRepository: null,
  loadRequestSequence: 0,
  bookmarkMutationCount: 0,
  shelfMutationSequence: 0,
  bookmarkSyncInFlight: false,
  shelfSyncInFlight: false,
  trajectorySeries: null,
  activeTrajectoryIndex: -1,
  cachedCanvas: null,
  canvasQueryInFlight: false,
  pendingScrubTouch: null,
  isPageActive: false,
  copyBannerTimer: null,
  unsubscribeTheme: null,

  data: {
    ...DEFAULT_NAV_METRICS_DATA,
    canNavigateBack: true,
    status: "loading",
    slug: "",
    owner: "",
    name: "",
    url: "",
    homepage: "",
    homepageDisplay: "",
    primaryLanguage: "",
    primaryLanguageScope: "",
    languageColor: getLanguageColor(null),
    license: "",
    createdAgeLabel: "",
    isNewborn: false,
    pushedFreshnessLabel: "",
    isArchived: false,
    description: "",
    showOriginalDescription: false,
    brief: null,
    isBookmarked: false,
    ...buildShelfViewState(DEFAULT_BOOKMARK_SHELF),
    shelfSheetVisible: false,
    markedAsRead: false,
    totalStarsLabel: "",
    forksLabel: "",
    periodGainValueLabel: "—",
    hasPeriodGain: false,
    periodGainTitleLabel: "今日涨星",
    hasOpenIssues: false,
    openIssuesLabel: "",
    activePlacements: [],
    latestRankedLabel: "",
    chartMetric: "stars",
    trajectoryPointCount: 0,
    trajectorySummary: "",
    trajectoryReadout: null,
    singleDayPoint: null,
    copyBannerVisible: false,
    copyBannerText: COPY_BANNER_TEXT,
    errorMessage: "",
  },

  onLoad(options) {
    const canNavigateBack = getCurrentPages().length > 1;
    const decodedSlug = safeDecodeParam(options.slug);
    this.activePeriod = parsePeriod(options.period);
    this.cachedCanvas = null;
    this.canvasQueryInFlight = false;
    this.pendingScrubTouch = null;
    this.isPageActive = true;
    this.copyBannerTimer = null;
    this.unsubscribeTheme = subscribeThemeChange(() => {
      if (this.isPageActive) {
        this.renderTrajectoryCanvas();
      }
    });

    this.setData({
      ...getNavMetricsData(),
      canNavigateBack,
    });

    if (!isValidSlug(decodedSlug)) {
      this.setData({ status: "empty" });
      return;
    }

    this.targetSlug = decodedSlug;
    this.setData(buildBookmarkState(getBookmarkInCache(decodedSlug)));
    void this.loadRepository();
  },

  onShow() {
    this.isPageActive = true;
    syncPageNavMetrics(this);
    syncThemeFromSystem();
    if (
      this.targetSlug &&
      !this.bookmarkSyncInFlight &&
      !this.shelfSyncInFlight
    ) {
      this.setData(buildBookmarkState(getBookmarkInCache(this.targetSlug)));
    }
    if (
      this.data.status === "ready" &&
      this.trajectorySeries &&
      this.trajectorySeries.points.length >= 2
    ) {
      this.renderTrajectoryCanvas();
    }
  },

  onResize() {
    this.cachedCanvas = null;
    if (
      this.isPageActive &&
      this.data.status === "ready" &&
      this.trajectorySeries &&
      this.trajectorySeries.points.length >= 2
    ) {
      this.renderTrajectoryCanvas();
    }
  },

  onHide() {
    this.isPageActive = false;
    this.pendingScrubTouch = null;
    this.cachedCanvas = null;
    this.onCloseShelfSheet();
    this.clearCopyBanner();
  },

  onUnload() {
    this.isPageActive = false;
    this.loadRequestSequence += 1;
    this.clearCopyBanner();
    this.trajectorySeries = null;
    this.cachedCanvas = null;
    this.canvasQueryInFlight = false;
    this.pendingScrubTouch = null;
    if (this.unsubscribeTheme) {
      this.unsubscribeTheme();
      this.unsubscribeTheme = null;
    }
  },

  clearCopyBanner() {
    if (this.copyBannerTimer !== null) {
      clearTimeout(this.copyBannerTimer);
      this.copyBannerTimer = null;
    }
    if (this.data.copyBannerVisible) {
      this.setData({ copyBannerVisible: false });
    }
  },

  showCopyBanner() {
    if (this.copyBannerTimer !== null) {
      clearTimeout(this.copyBannerTimer);
      this.copyBannerTimer = null;
    }
    this.setData({
      copyBannerVisible: true,
      copyBannerText: COPY_BANNER_TEXT,
    });
    this.copyBannerTimer = setTimeout(() => {
      this.copyBannerTimer = null;
      this.setData({ copyBannerVisible: false });
    }, COPY_BANNER_DURATION_MS);
  },

  copyLink(data) {
    if (!data) {
      return;
    }
    wx.setClipboardData({
      data,
      success: () => {
        wx.hideToast({
          fail: () => {
            // Native toast may already be dismissed on some clients.
          },
        });
        if (this.isPageActive) {
          this.showCopyBanner();
        }
      },
      fail: () => {
        if (this.isPageActive) {
          wx.showToast({
            title: "复制失败，请重试",
            icon: "none",
          });
        }
      },
    });
  },

  navigateToBoardTab(period, languageScope) {
    requestBoardTabTarget({ period, languageScope });
    wx.switchTab({
      url: "/pages/board/index",
      fail: () => {
        clearBoardTabTarget();
      },
    });
  },

  onNavigateBack() {
    if (getCurrentPages().length > 1) {
      wx.navigateBack();
      return;
    }
    wx.switchTab({
      url: "/pages/board/index",
    });
  },

  onTapPrimaryLanguage() {
    const scope = this.data.primaryLanguageScope;
    if (!isLanguageScope(scope) || scope === "all") {
      return;
    }
    this.navigateToBoardTab(this.activePeriod, scope);
  },

  onTapActivePlacement(event) {
    const { period, scope } = event.currentTarget.dataset;
    if (!isPeriod(period) || !isLanguageScope(scope)) {
      return;
    }
    this.navigateToBoardTab(period, scope);
  },

  onTapTechTag(event) {
    const rawTag = event.currentTarget.dataset.tag;
    const tag = typeof rawTag === "string" ? rawTag.trim() : "";
    if (!tag) {
      return;
    }
    const url = `/pages/search/index?q=${encodeURIComponent(tag)}`;
    wx.navigateTo({
      url,
      fail: () => {
        wx.redirectTo({ url });
      },
    });
  },

  onRetry() {
    if (!this.targetSlug) {
      return;
    }
    void this.loadRepository();
  },

  onSelectChartMetric(event) {
    const metric = event.currentTarget.dataset.metric;
    if (!metric || metric === this.data.chartMetric) {
      return;
    }
    this.setData({ chartMetric: metric }, () => {
      this.renderTrajectoryCanvas();
    });
  },

  applyScrubTouch(touch, canvas) {
    const series = this.trajectorySeries;
    if (!series || series.points.length < 2) {
      return;
    }

    const localX =
      typeof touch.x === "number"
        ? touch.x
        : typeof touch.clientX === "number"
          ? touch.clientX - canvas.left
          : Number.NaN;
    if (!Number.isFinite(localX)) {
      return;
    }

    const nextIndex = resolveTrajectoryTouchPointIndex(
      series,
      localX,
      canvas.width,
    );
    if (nextIndex < 0 || nextIndex === this.activeTrajectoryIndex) {
      return;
    }

    this.activeTrajectoryIndex = nextIndex;
    this.setData({
      trajectoryReadout: buildTrajectoryReadout(series.points[nextIndex]),
    });
    this.renderTrajectoryCanvas();
  },

  scrubTrajectoryFromEvent(event) {
    const series = this.trajectorySeries;
    if (!series || series.points.length < 2) {
      return;
    }

    const touch = (event.touches?.[0] ?? event.changedTouches?.[0]) as
      | PendingScrubTouch
      | undefined;
    if (!touch) {
      return;
    }

    const canvas = this.cachedCanvas;
    if (!canvas) {
      this.pendingScrubTouch = { x: touch.x, clientX: touch.clientX };
      this.renderTrajectoryCanvas();
      return;
    }

    this.applyScrubTouch(touch, canvas);
  },

  onTrajectoryTouchStart(event) {
    this.scrubTrajectoryFromEvent(event);
  },

  onTrajectoryTouchMove(event) {
    this.scrubTrajectoryFromEvent(event);
  },

  onCopyUrl() {
    this.copyLink(this.data.url);
  },

  onCopyHomepage() {
    this.copyLink(this.data.homepage);
  },

  async onToggleBookmark() {
    if (
      !this.loadedRepository ||
      this.bookmarkSyncInFlight ||
      this.shelfSyncInFlight
    ) {
      return;
    }

    const previousBookmarked = this.data.isBookmarked;
    const previousShelf = this.data.bookmarkShelf;
    const next = !previousBookmarked;
    this.bookmarkMutationCount += 1;
    this.bookmarkSyncInFlight = true;
    this.setData({
      isBookmarked: next,
      shelfSheetVisible: false,
      ...buildShelfViewState(DEFAULT_BOOKMARK_SHELF),
    });

    try {
      if (next) {
        await addBookmark(this.loadedRepository);
        wx.showToast({ title: "已加入收藏", icon: "success" });
      } else {
        await removeBookmark(this.loadedRepository.slug);
        wx.showToast({ title: "已取消收藏", icon: "none" });
      }
    } catch (error) {
      console.error("Failed to toggle bookmark:", error);
      this.setData({
        isBookmarked: previousBookmarked,
        ...buildShelfViewState(previousShelf),
      });
      wx.showToast({
        title: next ? "收藏失败，请重试" : "取消收藏失败，请重试",
        icon: "none",
      });
    } finally {
      this.bookmarkSyncInFlight = false;
    }
  },

  onOpenShelfSheet() {
    if (
      !this.data.isBookmarked ||
      !this.loadedRepository ||
      this.bookmarkSyncInFlight ||
      this.shelfSyncInFlight
    ) {
      return;
    }
    this.setData({ shelfSheetVisible: true });
  },

  onCloseShelfSheet() {
    if (!this.data.shelfSheetVisible) {
      return;
    }
    this.setData({ shelfSheetVisible: false });
  },

  async onSelectBookmarkShelf(event) {
    const nextShelf = event.detail?.shelf;
    this.setData({ shelfSheetVisible: false });

    if (
      !this.loadedRepository ||
      !this.data.isBookmarked ||
      this.bookmarkSyncInFlight ||
      this.shelfSyncInFlight ||
      !isBookmarkShelf(nextShelf)
    ) {
      return;
    }

    const previousShelf = this.data.bookmarkShelf;
    if (previousShelf === nextShelf) {
      return;
    }

    const token = ++this.shelfMutationSequence;
    this.bookmarkMutationCount += 1;
    this.shelfSyncInFlight = true;
    this.setData(buildShelfViewState(nextShelf));

    try {
      await updateBookmarkShelf(this.loadedRepository.slug, nextShelf);
      if (this.shelfMutationSequence === token) {
        const definition = getBookmarkShelfDefinition(nextShelf);
        wx.showToast({
          title: `已移至 ${definition.label}`,
          icon: "none",
        });
      }
    } catch (error) {
      console.error(
        "Failed to update bookmark shelf on detail page:",
        this.loadedRepository.slug,
        error,
      );
      if (this.data.isBookmarked && this.shelfMutationSequence === token) {
        this.setData(buildShelfViewState(previousShelf));
        wx.showToast({ title: "分组更新失败，请重试", icon: "none" });
      }
    } finally {
      if (this.shelfMutationSequence === token) {
        this.shelfSyncInFlight = false;
      }
    }
  },

  onShareAppMessage() {
    const slug = this.data.slug || this.targetSlug;
    if (!slug) {
      return {
        title: "星标雷达 · 发现热门开源仓库",
        path: "/pages/board/index",
      };
    }

    const shareTagline =
      this.data.brief?.oneLinePositioning ||
      this.data.description ||
      "GitHub 热门开源仓库";
    return {
      title: `${slug} · ${shareTagline}`,
      path: `/pages/repository-detail/index?slug=${encodeURIComponent(slug)}&period=${this.activePeriod}`,
    };
  },

  onShareTimeline() {
    const slug = this.data.slug || this.targetSlug;
    if (!slug) {
      return {
        title: "星标雷达 · 发现热门开源仓库",
        query: "",
      };
    }

    const shareTagline =
      this.data.brief?.oneLinePositioning ||
      this.data.description ||
      "GitHub 热门开源仓库";
    return {
      title: `${slug} · ${shareTagline}`,
      query: `slug=${encodeURIComponent(slug)}&period=${this.activePeriod}`,
    };
  },

  renderTrajectoryCanvas() {
    const series = this.trajectorySeries;
    if (!this.isPageActive || !series || series.points.length < 2) {
      return;
    }

    const drawWithCached = (canvas: CachedCanvasState): void => {
      const dpr = wx.getWindowInfo().pixelRatio || 2;
      drawTrajectoryChart(
        canvas.node,
        canvas.width,
        canvas.height,
        dpr,
        series,
        this.data.chartMetric,
        {
          theme: getCurrentTheme(),
          activeIndex: this.activeTrajectoryIndex,
        },
      );
    };

    if (this.cachedCanvas) {
      drawWithCached(this.cachedCanvas);
      return;
    }

    if (this.canvasQueryInFlight) {
      return;
    }

    this.canvasQueryInFlight = true;
    const query = wx.createSelectorQuery().in(this);
    query
      .select("#trajectory-canvas")
      .fields({ node: true, size: true, rect: true })
      .exec((res) => {
        this.canvasQueryInFlight = false;
        if (!this.isPageActive || this.trajectorySeries !== series) {
          return;
        }
        const result = res?.[0] as
          | {
              node?: Canvas2DNode;
              width?: number;
              height?: number;
              left?: number;
            }
          | undefined;
        if (!result?.node || !result.width || !result.height) {
          return;
        }
        const cached: CachedCanvasState = {
          node: result.node,
          width: result.width,
          height: result.height,
          left: typeof result.left === "number" ? result.left : 0,
        };
        this.cachedCanvas = cached;
        const pendingTouch = this.pendingScrubTouch;
        this.pendingScrubTouch = null;
        const indexBeforeTouch = this.activeTrajectoryIndex;
        if (pendingTouch) {
          this.applyScrubTouch(pendingTouch, cached);
        }
        if (this.activeTrajectoryIndex === indexBeforeTouch) {
          drawWithCached(cached);
        }
      });
  },

  async loadRepository() {
    if (!this.targetSlug) {
      this.setData({ status: "empty" });
      return;
    }

    const requestId = ++this.loadRequestSequence;
    this.cachedCanvas = null;
    this.setData({ status: "loading", errorMessage: "" });

    try {
      const mutationSnapshot = this.bookmarkMutationCount;
      const bookmarkPromise = getRepositoryBookmark(this.targetSlug).catch(
        () => getBookmarkInCache(this.targetSlug as RepositorySlug),
      );
      const latestCycleCapturedAtPromise = fetchLatestCycleCapturedAt().catch(
        () => null,
      );
      const [repository, latestCycleCapturedAt] = await Promise.all([
        fetchRepositoryBySlug(this.targetSlug),
        latestCycleCapturedAtPromise,
      ]);

      if (requestId !== this.loadRequestSequence) {
        return;
      }

      if (!repository) {
        this.loadedRepository = null;
        this.trajectorySeries = null;
        this.activeTrajectoryIndex = -1;
        this.setData({ status: "empty" });
        return;
      }

      this.loadedRepository = repository;
      void markRepositoryAsRead(repository.slug, {
        primaryLanguage: repository.primaryLanguage,
        summary: repository.brief?.oneLinePositioning ?? null,
      }).catch((error) => {
        console.warn("Silent read-marker update failed:", error);
      });

      const now = new Date();
      const today = toUtc8DateKey(now);
      const series = projectTrajectorySeries(repository.trajectory, today);
      this.trajectorySeries = series;
      this.activeTrajectoryIndex =
        series.points.length >= 2 ? series.points.length - 1 : -1;

      const { valueLabel, titleLabel, hasGain } = resolvePeriodGain(
        repository,
        this.activePeriod,
      );
      const hasOpenIssues = isNonNegativeFiniteNumber(repository.openIssues);
      const openIssuesLabel = hasOpenIssues
        ? formatCompactNumber(repository.openIssues)
        : "";
      const freshPlacements = getFreshActivePlacements(
        repository,
        latestCycleCapturedAt,
      );
      const activePlacements: DisplayActivePlacement[] = freshPlacements.map(
        (placement) => ({
          boardKey: placement.boardKey,
          period: placement.period,
          languageScope: placement.languageScope,
          label: formatActivePlacementLabel(placement),
        }),
      );

      const primaryLanguageScope =
        resolveTrackedLanguageScope(repository.primaryLanguage) ?? "";
      const description =
        typeof repository.description === "string"
          ? repository.description.trim()
          : "";
      const brief = repository.brief ?? null;
      const showOriginalDescription = Boolean(brief && description);

      const rankedTimestamp = repository.latestRankedAt ?? repository.updatedAt;
      const agePill = formatRepositoryAgePill(repository.createdAt, now);
      const pushedFreshnessLabel = formatPushFreshness(
        repository.pushedAt,
        now,
      );
      const homepage = sanitizeHomepageUrl(repository.homepage) ?? "";
      const homepageDisplay = homepage ? formatHomepageDisplay(homepage) : "";
      const trajectorySummary =
        series.points.length > 0
          ? `近 30 天共 ${series.points.length} 天在榜 · 最高 #${series.bestRank}`
          : "";
      const trajectoryReadout =
        series.points.length >= 2
          ? buildTrajectoryReadout(series.points[this.activeTrajectoryIndex])
          : null;
      const singleDayPoint =
        series.points.length === 1
          ? buildTrajectoryReadout(series.points[0])
          : null;

      this.setData(
        {
          status: "ready",
          slug: repository.slug,
          owner: repository.owner,
          name: repository.name,
          url: repository.url,
          homepage,
          homepageDisplay,
          primaryLanguage: repository.primaryLanguage ?? "",
          primaryLanguageScope,
          languageColor: getLanguageColor(repository.primaryLanguage),
          license: repository.license ?? "",
          createdAgeLabel: agePill.label,
          isNewborn: agePill.isNewborn,
          pushedFreshnessLabel,
          isArchived: repository.isArchived === true,
          description,
          showOriginalDescription,
          brief,
          markedAsRead: true,
          totalStarsLabel: formatCompactNumber(repository.totalStars),
          forksLabel: formatCompactNumber(repository.forks),
          periodGainValueLabel: valueLabel,
          hasPeriodGain: hasGain,
          periodGainTitleLabel: titleLabel,
          hasOpenIssues,
          openIssuesLabel,
          activePlacements,
          latestRankedLabel: formatUtc8DateTime(rankedTimestamp),
          trajectoryPointCount: series.points.length,
          trajectorySummary,
          trajectoryReadout,
          singleDayPoint,
        },
        () => {
          if (
            requestId === this.loadRequestSequence &&
            this.isPageActive &&
            series.points.length >= 2
          ) {
            this.renderTrajectoryCanvas();
          }
        },
      );

      void bookmarkPromise.then((bookmark) => {
        if (
          requestId === this.loadRequestSequence &&
          mutationSnapshot === this.bookmarkMutationCount
        ) {
          this.setData(buildBookmarkState(bookmark));
        }
      });
    } catch (error) {
      if (requestId !== this.loadRequestSequence) {
        return;
      }
      console.error("Failed to load repository detail:", this.targetSlug, error);
      this.setData({
        status: "error",
        errorMessage: "仓库详情加载失败，请点击重试",
      });
    }
  },
});
