export type AppTheme = "light" | "dark";
export type ThemePreference = "dark" | "light" | "system";

export type ThemeChangeListener = (theme: AppTheme) => void;

const THEME_PREFERENCE_STORAGE_KEY = "github_rank_monitor_theme_preference_v1";
export const DEFAULT_THEME_PREFERENCE: ThemePreference = "dark";

let currentPreference: ThemePreference | null = null;
let currentSystemTheme: AppTheme | null = null;
let currentTheme: AppTheme | null = null;
let listenerRegistered = false;
const themeListeners = new Set<ThemeChangeListener>();

export function normalizeAppTheme(value: unknown): AppTheme {
  return value === "light" ? "light" : "dark";
}

export function isThemePreference(value: unknown): value is ThemePreference {
  return value === "dark" || value === "light" || value === "system";
}

export function normalizeThemePreference(value: unknown): ThemePreference {
  return isThemePreference(value) ? value : DEFAULT_THEME_PREFERENCE;
}

function readStoredThemePreference(): ThemePreference {
  if (typeof wx === "undefined" || typeof wx.getStorageSync !== "function") {
    return DEFAULT_THEME_PREFERENCE;
  }

  try {
    const raw = wx.getStorageSync(THEME_PREFERENCE_STORAGE_KEY);
    if (isThemePreference(raw)) {
      return raw;
    }
  } catch (error) {
    console.warn("Failed to read theme preference from storage:", error);
  }

  return DEFAULT_THEME_PREFERENCE;
}

function persistThemePreference(preference: ThemePreference): void {
  if (typeof wx === "undefined" || typeof wx.setStorageSync !== "function") {
    return;
  }

  try {
    wx.setStorageSync(THEME_PREFERENCE_STORAGE_KEY, preference);
  } catch (error) {
    console.warn("Failed to persist theme preference:", error);
  }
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

function resolveEffectiveTheme(
  preference: ThemePreference,
  systemTheme: AppTheme,
): AppTheme {
  if (preference === "system") {
    return systemTheme;
  }
  return preference;
}

export function applyNativeThemeChrome(theme: AppTheme): void {
  if (typeof wx === "undefined") {
    return;
  }

  const isLight = theme === "light";

  if (typeof wx.setNavigationBarColor === "function") {
    wx.setNavigationBarColor({
      frontColor: isLight ? "#000000" : "#ffffff",
      backgroundColor: isLight ? "#F9F9F8" : "#04070E",
      fail: () => {
        // Ignore on transitional or custom pages where native nav bar is not mounted yet.
      },
    });
  }

  if (typeof wx.setBackgroundColor === "function") {
    wx.setBackgroundColor({
      backgroundColor: isLight ? "#F2F1EF" : "#04070E",
      backgroundColorTop: isLight ? "#F9F9F8" : "#04070E",
      backgroundColorBottom: isLight ? "#F2F1EF" : "#04070E",
      fail: () => {
        // Safe to ignore when current page is initializing.
      },
    });
  }

  if (typeof wx.setBackgroundTextStyle === "function") {
    wx.setBackgroundTextStyle({
      textStyle: isLight ? "dark" : "light",
      fail: () => {
        // Safe to ignore when current page is initializing.
      },
    });
  }

  if (typeof wx.setTabBarStyle === "function") {
    wx.setTabBarStyle({
      color: isLight ? "#5C6678" : "#8CA2C4",
      selectedColor: isLight ? "#1D5BD6" : "#FFC145",
      backgroundColor: isLight ? "#F9F9F8" : "#060A14",
      borderStyle: isLight ? "black" : "white",
      fail: () => {
        // Fails harmlessly on non-tabBar pages (e.g. detail/search).
      },
    });
  }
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

function ensureThemeInitialized(): AppTheme {
  if (currentPreference === null) {
    currentPreference = readStoredThemePreference();
  }
  if (currentSystemTheme === null) {
    currentSystemTheme = readSystemTheme();
  }
  if (currentTheme === null) {
    currentTheme = resolveEffectiveTheme(currentPreference, currentSystemTheme);
  }
  return currentTheme;
}

export function initThemeListener(): AppTheme {
  const theme = ensureThemeInitialized();
  applyNativeThemeChrome(theme);

  if (
    !listenerRegistered &&
    typeof wx !== "undefined" &&
    typeof wx.onThemeChange === "function"
  ) {
    listenerRegistered = true;
    wx.onThemeChange((result) => {
      currentSystemTheme = normalizeAppTheme(result?.theme);
      const preference = currentPreference ?? readStoredThemePreference();
      const nextTheme = resolveEffectiveTheme(preference, currentSystemTheme);
      if (nextTheme === currentTheme) {
        return;
      }
      currentTheme = nextTheme;
      applyNativeThemeChrome(nextTheme);
      notifyThemeListeners(nextTheme);
    });
  }

  return theme;
}

export function syncThemeFromSystem(): AppTheme {
  const preference =
    currentPreference ?? (currentPreference = readStoredThemePreference());
  currentSystemTheme = readSystemTheme();
  const nextTheme = resolveEffectiveTheme(preference, currentSystemTheme);
  const previousTheme = currentTheme;
  currentTheme = nextTheme;
  applyNativeThemeChrome(nextTheme);
  if (previousTheme !== null && previousTheme !== nextTheme) {
    notifyThemeListeners(nextTheme);
  }
  return nextTheme;
}

export function getThemePreference(): ThemePreference {
  if (currentPreference === null) {
    currentPreference = readStoredThemePreference();
  }
  return currentPreference;
}

export function setThemePreference(preference: ThemePreference): AppTheme {
  const normalized = normalizeThemePreference(preference);
  currentPreference = normalized;
  persistThemePreference(normalized);
  if (currentSystemTheme === null) {
    currentSystemTheme = readSystemTheme();
  }
  const nextTheme = resolveEffectiveTheme(normalized, currentSystemTheme);
  const changed = currentTheme !== nextTheme;
  currentTheme = nextTheme;
  applyNativeThemeChrome(nextTheme);
  if (changed) {
    notifyThemeListeners(nextTheme);
  }
  return nextTheme;
}

export function getCurrentTheme(): AppTheme {
  return ensureThemeInitialized();
}

export function getThemeRootClass(theme?: AppTheme): string {
  const resolved = theme ?? getCurrentTheme();
  return resolved === "light" ? "theme-light" : "theme-dark";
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
