export interface NavMetrics {
  readonly statusBarHeightPx: number;
  readonly navTopPx: number;
  readonly navHeightPx: number;
  readonly capsuleRightPx: number;
}

export type NavMetricsData = Pick<
  NavMetrics,
  "navTopPx" | "navHeightPx" | "capsuleRightPx"
>;

export interface NavWindowInfoLike {
  readonly statusBarHeight?: number;
  readonly windowWidth?: number;
}

export interface MenuButtonRectLike {
  readonly top: number;
  readonly height: number;
  readonly left: number;
}

export const DEFAULT_NAV_METRICS: NavMetrics = {
  statusBarHeightPx: 24,
  navTopPx: 30,
  navHeightPx: 32,
  capsuleRightPx: 104,
};

const DEFAULT_WINDOW_WIDTH_PX = 375;
const STATUS_BAR_CLEARANCE_PX = 4;

export function resolveNavMetrics(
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
      navTopPx = Math.max(rect.top, statusBarHeightPx + STATUS_BAR_CLEARANCE_PX);
    }
  }
  if (rect && rect.left > 0 && rect.left < windowWidth) {
    capsuleRightPx = Math.max(Math.ceil(windowWidth - rect.left + 12), 96);
  }

  return {
    statusBarHeightPx,
    navTopPx,
    navHeightPx,
    capsuleRightPx,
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

export function pickNavMetricsPatch(
  current: NavMetricsData,
  next: NavMetrics = getNavMetrics(),
): NavMetricsData | null {
  if (
    current.navTopPx === next.navTopPx &&
    current.navHeightPx === next.navHeightPx &&
    current.capsuleRightPx === next.capsuleRightPx
  ) {
    return null;
  }
  return {
    navTopPx: next.navTopPx,
    navHeightPx: next.navHeightPx,
    capsuleRightPx: next.capsuleRightPx,
  };
}
