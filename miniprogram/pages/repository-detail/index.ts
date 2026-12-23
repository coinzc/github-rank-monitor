import {
  DEFAULT_BOOKMARK_SHELF,
  PERIODS,
  getBookmarkShelfDefinition,
  getPeriodDefinition,
  isBookmarkShelf,
  normalizeBookmarkShelf,
  projectTrajectorySeries,
  sanitizeHomepageUrl,
  toUtc8DateKey,
  type Bookmark,
  type BookmarkShelf,
  type BookmarkShelfIconName,
  type Brief,
  type Period,
  type Repository,
  type RepositorySlug,
  type TrajectoryChartSeries,
} from "@github-rank-monitor/shared";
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
  drawTrajectoryChart,
  type TrajectoryChartMetric,
} from "../../utils/trajectory-canvas";

type DetailStatus = "loading" | "ready" | "empty" | "error";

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
  languageColor: string;
  license: string;
  createdAgeLabel: string;
  isNewborn: boolean;
  pushedFreshnessLabel: string;
  description: string;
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
  latestRankedLabel: string;
  chartMetric: TrajectoryChartMetric;
  trajectoryPointCount: number;
  trajectorySummary: string;
  errorMessage: string;
}

interface DetailPageCustom {
  activePeriod: Period;
  targetSlug: RepositorySlug | "";
  loadedRepository: Repository | null;
  bookmarkMutationCount: number;
  shelfMutationSequence: number;
  bookmarkSyncInFlight: boolean;
  shelfSyncInFlight: boolean;
  trajectorySeries: TrajectoryChartSeries | null;
  loadRepository(): Promise<void>;
  renderTrajectoryCanvas(): void;
  onNavigateBack(): void;
  onSelectChartMetric(
    event: WechatMiniprogram.TouchEvent<{ metric?: TrajectoryChartMetric }>,
  ): void;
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
  if (raw && (PERIODS as readonly string[]).includes(raw)) {
    return raw as Period;
  }
  return "daily";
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
        titleLabel: `${unit}增量`,
        hasGain: true,
      };
    }
  }

  return {
    valueLabel: "—",
    titleLabel: `${getPeriodDefinition(preferredPeriod).gainUnitLabel}增量`,
    hasGain: false,
  };
}

function copyToClipboard(data: string, toastTitle: string): void {
  if (!data) {
    return;
  }
  wx.setClipboardData({
    data,
    success: () => {
      wx.showToast({
        title: toastTitle,
        icon: "success",
      });
    },
  });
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
  bookmarkMutationCount: 0,
  shelfMutationSequence: 0,
  bookmarkSyncInFlight: false,
  shelfSyncInFlight: false,
  trajectorySeries: null,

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
    languageColor: getLanguageColor(null),
    license: "",
    createdAgeLabel: "",
    isNewborn: false,
    pushedFreshnessLabel: "",
    description: "",
    brief: null,
    isBookmarked: false,
    ...buildShelfViewState(DEFAULT_BOOKMARK_SHELF),
    shelfSheetVisible: false,
    markedAsRead: false,
    totalStarsLabel: "",
    forksLabel: "",
    periodGainValueLabel: "—",
    hasPeriodGain: false,
    periodGainTitleLabel: "今日增量",
    latestRankedLabel: "",
    chartMetric: "stars",
    trajectoryPointCount: 0,
    trajectorySummary: "",
    errorMessage: "",
  },

  onLoad(options) {
    const canNavigateBack = getCurrentPages().length > 1;
    const decodedSlug = safeDecodeParam(options.slug);
    this.activePeriod = parsePeriod(options.period);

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
    syncPageNavMetrics(this);
    if (
      this.targetSlug &&
      !this.bookmarkSyncInFlight &&
      !this.shelfSyncInFlight
    ) {
      this.setData(buildBookmarkState(getBookmarkInCache(this.targetSlug)));
    }
  },

  onHide() {
    this.onCloseShelfSheet();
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

  onCopyUrl() {
    copyToClipboard(this.data.url, "已复制仓库链接");
  },

  onCopyHomepage() {
    copyToClipboard(this.data.homepage, "已复制官网链接");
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
        wx.showToast({ title: "已锁定星标", icon: "success" });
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
    if (!series || series.points.length === 0) {
      return;
    }

    const query = wx.createSelectorQuery().in(this);
    query
      .select("#trajectory-canvas")
      .fields({ node: true, size: true })
      .exec((res) => {
        const result = res?.[0] as
          | { node?: unknown; width?: number; height?: number }
          | undefined;
        if (!result?.node || !result.width || !result.height) {
          return;
        }
        const dpr = wx.getWindowInfo().pixelRatio || 2;
        drawTrajectoryChart(
          result.node as Parameters<typeof drawTrajectoryChart>[0],
          result.width,
          result.height,
          dpr,
          series,
          this.data.chartMetric,
        );
      });
  },

  async loadRepository() {
    if (!this.targetSlug) {
      this.setData({ status: "empty" });
      return;
    }

    this.setData({ status: "loading", errorMessage: "" });

    try {
      const mutationSnapshot = this.bookmarkMutationCount;
      const bookmarkPromise = getRepositoryBookmark(this.targetSlug).catch(
        () => getBookmarkInCache(this.targetSlug as RepositorySlug),
      );
      const repository = await fetchRepositoryBySlug(this.targetSlug);
      if (!repository) {
        this.loadedRepository = null;
        this.trajectorySeries = null;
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

      const { valueLabel, titleLabel, hasGain } = resolvePeriodGain(
        repository,
        this.activePeriod,
      );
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
          languageColor: getLanguageColor(repository.primaryLanguage),
          license: repository.license ?? "",
          createdAgeLabel: agePill.label,
          isNewborn: agePill.isNewborn,
          pushedFreshnessLabel,
          description: repository.description ?? "",
          brief: repository.brief ?? null,
          markedAsRead: true,
          totalStarsLabel: formatCompactNumber(repository.totalStars),
          forksLabel: formatCompactNumber(repository.forks),
          periodGainValueLabel: valueLabel,
          hasPeriodGain: hasGain,
          periodGainTitleLabel: titleLabel,
          latestRankedLabel: formatUtc8DateTime(rankedTimestamp),
          trajectoryPointCount: series.points.length,
          trajectorySummary,
        },
        () => {
          this.renderTrajectoryCanvas();
        },
      );

      void bookmarkPromise.then((bookmark) => {
        if (mutationSnapshot === this.bookmarkMutationCount) {
          this.setData(buildBookmarkState(bookmark));
        }
      });
    } catch (error) {
      console.error("Failed to load repository detail:", this.targetSlug, error);
      this.setData({
        status: "error",
        errorMessage: "仓库详情加载失败，请点击重试",
      });
    }
  },
});
