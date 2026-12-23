import { CLOUDBASE_ENV_ID } from "./config";
import { hydrateBookmarksSilently } from "./services/bookmark-service";
import { hydratePreferencesSilently } from "./services/preferences-service";
import { hydrateReadMarkersSilently } from "./services/read-marker-service";
import { initThemeListener, syncThemeFromSystem } from "./utils/theme";

App({
  onLaunch() {
    initThemeListener();

    if (!wx.cloud) {
      console.error("请使用 2.2.3 或以上的基础库以使用云能力");
      return;
    }

    wx.cloud.init({
      ...(CLOUDBASE_ENV_ID ? { env: CLOUDBASE_ENV_ID } : {}),
      traceUser: true,
    });

    hydratePreferencesSilently();
    hydrateBookmarksSilently();
    hydrateReadMarkersSilently();
  },

  onShow() {
    syncThemeFromSystem();
  },
});
