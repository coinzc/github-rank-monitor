export interface NavMetrics {
  readonly statusBarHeightPx: number;
  readonly navTopPx: number;
  readonly navHeightPx: number;
  readonly capsuleRightPx: number;
  readonly navBarBottomPx: number;
}

export type NavMetricsData = Pick<
  NavMetrics,
  "navTopPx" | "navHeightPx" | "capsuleRightPx" | "navBarBottomPx"
>;

interface NavWindowInfoLike {
  readonly statusBarHeight?: number;
  readonly windowWidth?: number;
}

interface MenuButtonRectLike {
  readonly top: number;
  readonly height: number;
  readonly left: number;
}

interface NavMetricsPageLike {
  readonly data: Pick<
    NavMetricsData,
    "navTopPx" | "navHeightPx" | "capsuleRightPx"
  > &
    Partial<Pick<NavMetricsData, "navBarBottomPx">>;
  setData(patch: Partial<NavMetricsData>): void;
}

const NAV_BAR_BOTTOM_PAD_PX = 8;

const DEFAULT_NAV_METRICS: NavMetrics = {
  statusBarHeightPx: 24,
  navTopPx: 30,
  navHeightPx: 32,
  capsuleRightPx: 104,
  navBarBottomPx: 30 + 32 + NAV_BAR_BOTTOM_PAD_PX,
};

export const DEFAULT_NAV_METRICS_DATA: NavMetricsData = {
  navTopPx: DEFAULT_NAV_METRICS.navTopPx,
  navHeightPx: DEFAULT_NAV_METRICS.navHeightPx,
  capsuleRightPx: DEFAULT_NAV_METRICS.capsuleRightPx,
  navBarBottomPx: DEFAULT_NAV_METRICS.navBarBottomPx,
};

const DEFAULT_WINDOW_WIDTH_PX = 375;
const STATUS_BAR_CLEARANCE_PX = 4;

function resolveNavMetrics(
  windowInfo: NavWindowInfoLike | null | undefined,
  rect: MenuButtonRectLike | null | undefined,
): NavMetrics {
  const statusBarHeightPx =
    typeof windowInfo?.statusBarHeight === "number" &&
    windowInfo.statusBarHeight > 0
      ? windowInfo.statusBarHeight
      : DEFAULT_NAV_METRICS.statusBarHeightPx;
  const windowWidth =
    typeof windowInfo?.windowWidth === "number" && windowInfo.windowWidth > 0
      ? windowInfo.windowWidth
      : DEFAULT_WINDOW_WIDTH_PX;

  let navTopPx = statusBarHeightPx + 6;
  let navHeightPx = DEFAULT_NAV_METRICS.navHeightPx;
  let capsuleRightPx = DEFAULT_NAV_METRICS.capsuleRightPx;

  if (rect && rect.height > 0) {
    navHeightPx = rect.height;
    if (rect.top > 0) {
      navTopPx =
        rect.top < statusBarHeightPx
          ? Math.max(rect.top, statusBarHeightPx + STATUS_BAR_CLEARANCE_PX)
          : rect.top;
    }
  }
  if (rect && rect.left > 0 && rect.left < windowWidth) {
    capsuleRightPx = Math.max(Math.ceil(windowWidth - rect.left + 12), 96);
  }

  const roundedNavTopPx = Math.ceil(navTopPx);
  const roundedNavHeightPx = Math.ceil(navHeightPx);

  return {
    statusBarHeightPx,
    navTopPx: roundedNavTopPx,
    navHeightPx: roundedNavHeightPx,
    capsuleRightPx,
    navBarBottomPx: roundedNavTopPx + roundedNavHeightPx + NAV_BAR_BOTTOM_PAD_PX,
  };
}

export function getNavMetrics(): NavMetrics {
  try {
    const windowInfo = wx.getWindowInfo();
    let rect: MenuButtonRectLike | null = null;
    if (typeof wx.getMenuButtonBoundingClientRect === "function") {
      try {
        rect = wx.getMenuButtonBoundingClientRect();
      } catch {
        rect = null;
      }
    }
    return resolveNavMetrics(windowInfo, rect);
  } catch {
    return DEFAULT_NAV_METRICS;
  }
}

export function getNavMetricsData(): NavMetricsData {
  const metrics = getNavMetrics();
  return {
    navTopPx: metrics.navTopPx,
    navHeightPx: metrics.navHeightPx,
    capsuleRightPx: metrics.capsuleRightPx,
    navBarBottomPx: metrics.navBarBottomPx,
  };
}

export function syncPageNavMetrics(page: NavMetricsPageLike): void {
  const next = getNavMetricsData();
  if (
    page.data.navTopPx === next.navTopPx &&
    page.data.navHeightPx === next.navHeightPx &&
    page.data.capsuleRightPx === next.capsuleRightPx &&
    page.data.navBarBottomPx === next.navBarBottomPx
  ) {
    return;
  }
  page.setData(next);
}
