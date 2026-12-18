import {
  PERIODS,
  getPeriodDefinition,
  projectTrajectorySeries,
  toUtc8DateKey,
  type Brief,
  type Period,
  type Repository,
  type RepositorySlug,
  type TrajectoryChartSeries,
} from "@github-rank-monitor/shared";
import { fetchRepositoryBySlug } from "../../services/repository-service";
import {
  formatCompactNumber,
  formatGainCount,
  formatUtc8DateTime,
} from "../../utils/format";
import {
  drawTrajectoryChart,
  type TrajectoryChartMetric,
} from "../../utils/trajectory-canvas";

type DetailStatus = "loading" | "ready" | "empty" | "error";

interface DetailPageData {
  status: DetailStatus;
  slug: string;
  owner: string;
  name: string;
  url: string;
  primaryLanguage: string;
  license: string;
  description: string;
  brief: Brief | null;
  totalStarsLabel: string;
  forksLabel: string;
  periodGainValueLabel: string;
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
  trajectorySeries: TrajectoryChartSeries | null;
  loadRepository(): Promise<void>;
  renderTrajectoryCanvas(): void;
  onSelectChartMetric(
    event: WechatMiniprogram.TouchEvent<{ metric?: TrajectoryChartMetric }>,
  ): void;
  onCopyUrl(): void;
  onRetry(): void;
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
): { valueLabel: string; titleLabel: string } {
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
        titleLabel: `${unit}新增 Star`,
      };
    }
  }

  return {
    valueLabel: "—",
    titleLabel: `${getPeriodDefinition(preferredPeriod).gainUnitLabel}新增 Star`,
  };
}

Page<DetailPageData, DetailPageCustom>({
  activePeriod: "daily",
  targetSlug: "",
  trajectorySeries: null,

  data: {
    status: "loading",
    slug: "",
    owner: "",
    name: "",
    url: "",
    primaryLanguage: "",
    license: "",
    description: "",
    brief: null,
    totalStarsLabel: "",
    forksLabel: "",
    periodGainValueLabel: "—",
    periodGainTitleLabel: "今日新增 Star",
    latestRankedLabel: "",
    chartMetric: "stars",
    trajectoryPointCount: 0,
    trajectorySummary: "",
    errorMessage: "",
  },

  onLoad(options) {
    const decodedSlug = options.slug ? decodeURIComponent(options.slug) : "";
    this.activePeriod = parsePeriod(options.period);

    if (!isValidSlug(decodedSlug)) {
      this.setData({ status: "empty" });
      return;
    }

    this.targetSlug = decodedSlug;
    void this.loadRepository();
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
    if (!this.data.url) {
      return;
    }
    wx.setClipboardData({
      data: this.data.url,
      success: () => {
        wx.showToast({
          title: "已复制仓库链接",
          icon: "success",
        });
      },
    });
  },

  onShareAppMessage() {
    const slug = this.data.slug || this.targetSlug;
    if (!slug) {
      return {
        title: "GitHub 榜单 · 发现热门开源仓库",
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
      const repository = await fetchRepositoryBySlug(this.targetSlug);
      if (!repository) {
        this.trajectorySeries = null;
        this.setData({ status: "empty" });
        return;
      }

      const today = toUtc8DateKey(new Date());
      const series = projectTrajectorySeries(repository.trajectory, today);
      this.trajectorySeries = series;

      const { valueLabel, titleLabel } = resolvePeriodGain(
        repository,
        this.activePeriod,
      );
      const rankedTimestamp = repository.latestRankedAt ?? repository.updatedAt;
      const trajectorySummary =
        series.points.length > 0
          ? `仅展示有上榜记录的 ${series.points.length} 天 · 最高第 ${series.bestRank} 名`
          : "";

      wx.setNavigationBarTitle({ title: repository.name });

      this.setData(
        {
          status: "ready",
          slug: repository.slug,
          owner: repository.owner,
          name: repository.name,
          url: repository.url,
          primaryLanguage: repository.primaryLanguage ?? "",
          license: repository.license ?? "",
          description: repository.description ?? "",
          brief: repository.brief ?? null,
          totalStarsLabel: formatCompactNumber(repository.totalStars),
          forksLabel: formatCompactNumber(repository.forks),
          periodGainValueLabel: valueLabel,
          periodGainTitleLabel: titleLabel,
          latestRankedLabel: formatUtc8DateTime(rankedTimestamp),
          trajectoryPointCount: series.points.length,
          trajectorySummary,
        },
        () => {
          this.renderTrajectoryCanvas();
        },
      );
    } catch (error) {
      console.error("Failed to load repository detail:", this.targetSlug, error);
      this.setData({
        status: "error",
        errorMessage: "仓库详情加载失败，请点击重试",
      });
    }
  },
});
