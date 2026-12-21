export interface NavMetrics {
  readonly statusBarHeightPx: number;
  readonly navTopPx: number;
  readonly navHeightPx: number;
  readonly capsuleRightPx: number;
}

const DEFAULT_NAV_METRICS: NavMetrics = {
  statusBarHeightPx: 24,
  navTopPx: 30,
  navHeightPx: 32,
  capsuleRightPx: 104,
};

let cachedMetrics: NavMetrics | null = null;

export function getNavMetrics(): NavMetrics {
  if (cachedMetrics) {
    return cachedMetrics;
  }

  try {
    const windowInfo = wx.getWindowInfo();
    const statusBarHeightPx =
      typeof windowInfo.statusBarHeight === "number" &&
      windowInfo.statusBarHeight > 0
        ? windowInfo.statusBarHeight
        : DEFAULT_NAV_METRICS.statusBarHeightPx;
    const windowWidth =
      typeof windowInfo.windowWidth === "number" && windowInfo.windowWidth > 0
        ? windowInfo.windowWidth
        : 375;

    let navTopPx = statusBarHeightPx + 6;
    let navHeightPx = DEFAULT_NAV_METRICS.navHeightPx;
    let capsuleRightPx = DEFAULT_NAV_METRICS.capsuleRightPx;

    if (typeof wx.getMenuButtonBoundingClientRect === "function") {
      const rect = wx.getMenuButtonBoundingClientRect();
      if (rect && rect.height > 0 && rect.top >= 0) {
        navTopPx = rect.top;
        navHeightPx = rect.height;
      }
      if (rect && rect.left > 0 && rect.left < windowWidth) {
        capsuleRightPx = Math.max(Math.ceil(windowWidth - rect.left + 12), 96);
      }
    }

    cachedMetrics = {
      statusBarHeightPx,
      navTopPx,
      navHeightPx,
      capsuleRightPx,
    };
    return cachedMetrics;
  } catch {
    return DEFAULT_NAV_METRICS;
  }
}
