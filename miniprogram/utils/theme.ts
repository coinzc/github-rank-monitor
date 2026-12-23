export type AppTheme = "light" | "dark";

export type ThemeChangeListener = (theme: AppTheme) => void;

let currentTheme: AppTheme | null = null;
let listenerRegistered = false;
const themeListeners = new Set<ThemeChangeListener>();

export function normalizeAppTheme(value: unknown): AppTheme {
  return value === "light" ? "light" : "dark";
}

function readSystemTheme(): AppTheme {
  if (typeof wx === "undefined") {
    return "dark";
  }

  try {
    if (typeof wx.getAppBaseInfo === "function") {
      const baseInfo = wx.getAppBaseInfo();
      if (baseInfo?.theme) {
        return normalizeAppTheme(baseInfo.theme);
      }
    }
  } catch (error) {
    console.warn("Failed to read theme from wx.getAppBaseInfo:", error);
  }

  try {
    if (typeof wx.getSystemInfoSync === "function") {
      const systemInfo = wx.getSystemInfoSync();
      if (systemInfo?.theme) {
        return normalizeAppTheme(systemInfo.theme);
      }
    }
  } catch (error) {
    console.warn("Failed to read theme from wx.getSystemInfoSync:", error);
  }

  return "dark";
}

function notifyThemeListeners(nextTheme: AppTheme): void {
  for (const listener of [...themeListeners]) {
    try {
      listener(nextTheme);
    } catch (error) {
      console.error("Theme change listener failed:", error);
    }
  }
}

export function initThemeListener(): AppTheme {
  if (currentTheme === null) {
    currentTheme = readSystemTheme();
  }

  if (
    !listenerRegistered &&
    typeof wx !== "undefined" &&
    typeof wx.onThemeChange === "function"
  ) {
    listenerRegistered = true;
    wx.onThemeChange((result) => {
      const nextTheme = normalizeAppTheme(result?.theme);
      if (nextTheme === currentTheme) {
        return;
      }
      currentTheme = nextTheme;
      notifyThemeListeners(nextTheme);
    });
  }

  return currentTheme;
}

export function syncThemeFromSystem(): AppTheme {
  const nextTheme = readSystemTheme();
  const previousTheme = currentTheme;
  currentTheme = nextTheme;
  if (previousTheme !== null && previousTheme !== nextTheme) {
    notifyThemeListeners(nextTheme);
  }
  return nextTheme;
}

export function getCurrentTheme(): AppTheme {
  if (currentTheme === null) {
    currentTheme = readSystemTheme();
  }
  return currentTheme;
}

export function subscribeThemeChange(
  listener: ThemeChangeListener,
): () => void {
  initThemeListener();
  themeListeners.add(listener);
  return () => {
    themeListeners.delete(listener);
  };
}
